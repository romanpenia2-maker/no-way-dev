/**
 * Weekly price-update bot.
 *
 * Runs from .github/workflows/update-prices.yml. For every model it re-reads the
 * provider's OFFICIAL pricing page, compares input / output / cached rates with
 * data/models/*.json and rewrites the file; the workflow then opens a PR that a
 * human reviews.
 *
 * Safety rules:
 *   - A price that cannot be found on the page is NEVER guessed: the entry keeps
 *     its old numbers and old `updatedAt`, and is reported as "not verified".
 *   - `updatedAt` / `lastVerifiedAt` move only when the numbers were read today.
 *   - Notes (tiers, promos) are human-written; a changed price prints a reminder.
 *
 * Usage: npm run update-prices [-- --check]   (--check reports, writes nothing)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { modelSchema, type Model } from "../../data/schemas/model.schema";

interface Rates {
  input: number;
  output: number;
  cached?: number;
}

interface Adapter {
  url: string;
  parse: (page: string, id: string) => Rates | null;
}

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const modelsDir = path.join(root, "data", "models");
const checkOnly = process.argv.includes("--check");
const today = new Date().toISOString().slice(0, 10);

/** A promo ending this soon is already treated as over, so the site never undersells a price. */
const PROMO_GRACE_DAYS = 14;

const NUM = "\\\\?\\$\\s?([\\d.]+)";

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toText(page: string): string {
  return page
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?[a-zA-Z][^>]*>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/\s+/g, " ");
}

/** Dollar amounts of the first markdown table row whose first cell is `id` (optionally "id (…)"). */
function markdownRow(page: string, id: string): number[] | null {
  const re = new RegExp(`^\\|\\s*${escapeRe(id)}\\s*(?:\\([^|]*)?\\|(.*)$`, "m");
  const row = re.exec(page)?.[1];
  if (!row) return null;
  return [...row.matchAll(new RegExp(NUM, "g"))].map((m) => Number(m[1]));
}

function pick(nums: number[] | null, input: number, output: number, cached: number): Rates | null {
  if (!nums || nums.length <= Math.max(input, output, cached)) return null;
  return { input: nums[input], output: nums[output], cached: nums[cached] };
}

/** "$0.75 through December 31, 2026. $1.50 starting January 1, 2027." -> the rate that applies. */
function currentRate(segment: string): number | undefined {
  const promo = /\$([\d.]+) through (\w+ \d+, \d{4})\. \$([\d.]+) starting/.exec(segment);
  if (promo) {
    const daysLeft = (Date.parse(`${promo[2]} UTC`) - Date.now()) / 86_400_000;
    return Number(daysLeft > PROMO_GRACE_DAYS ? promo[1] : promo[3]);
  }
  const plain = /\$([\d.]+)/.exec(segment);
  return plain ? Number(plain[1]) : undefined;
}

const adapters: Record<string, Adapter> = {
  anthropic: {
    url: "https://platform.claude.com/docs/en/about-claude/pricing.md",
    // input | 5m cache write | 1h cache write | cache hit | output
    parse: (page, id) => pick(markdownRow(page, id), 0, 4, 3),
  },
  openai: {
    url: "https://developers.openai.com/api/docs/pricing.md",
    // input | output | cached input | …
    parse: (page, id) => pick(markdownRow(page, id), 0, 1, 2),
  },
  xai: {
    url: "https://docs.x.ai/docs/models.md",
    // context | input | cached | output
    parse: (page, id) => pick(markdownRow(page, id), 0, 2, 1),
  },
  zai: {
    url: "https://docs.z.ai/guides/overview/pricing.md",
    // input | cached | storage (free) | output
    parse: (page, id) => pick(markdownRow(page, id), 0, 2, 1),
  },
  google: {
    url: "https://ai.google.dev/gemini-api/docs/pricing.md.txt",
    parse: (page, id) => {
      const section = page.split(`{#${id}}`)[1]?.split("\n## ")[0];
      if (!section) return null;
      const text = toText(section);
      const m = /Input price(.*?)Output price(.*?)Context caching price(.*?)(?:Grounding|storage price)/.exec(text);
      if (!m) return null;
      const input = currentRate(m[1]);
      const output = currentRate(m[2]);
      if (input === undefined || output === undefined) return null;
      return { input, output, cached: currentRate(m[3]) };
    },
  },
  deepseek: {
    url: "https://api-docs.deepseek.com/quick_start/pricing",
    // Two columns: deepseek-flash, deepseek-v4-pro. Off-peak rates.
    parse: (page, id) => {
      const text = toText(page);
      const column = ["deepseek-flash", "deepseek-v4-pro"].indexOf(id);
      if (column < 0 || !/MODEL deepseek-flash (?:\(1\) )?deepseek-v4-pro BASE URL/.test(text)) return null;
      const read = (label: string): number | undefined => {
        const m = new RegExp(`${escapeRe(label)} OFF-PEAK \\$([\\d.]+) \\$([\\d.]+)`).exec(text);
        return m ? Number(m[column + 1]) : undefined;
      };
      const input = read("1M INPUT TOKENS (CACHE MISS)");
      const output = read("1M OUTPUT TOKENS");
      if (input === undefined || output === undefined) return null;
      return { input, output, cached: read("1M INPUT TOKENS (CACHE HIT)") };
    },
  },
  mistral: {
    url: "https://mistral.ai/pricing/api",
    parse: (page, id) => {
      const m = new RegExp(`${escapeRe(id)} ${NUM} (?:${NUM}|-) ${NUM}`).exec(toText(page));
      if (!m) return null;
      return { input: Number(m[1]), output: Number(m[3]), cached: m[2] ? Number(m[2]) : undefined };
    },
  },
  moonshot: {
    url: "https://platform.kimi.ai/docs/pricing/chat",
    // The table ships inside the page script: `id`}),`$in / MTok`,`$out / MTok`,`$cached / MTok`
    parse: (page, id) => {
      const cell = "`\\$([\\d.]+) / MTok`";
      const m = new RegExp(`${escapeRe(id)}\`\\}\\),${cell},${cell},${cell}`).exec(page);
      return m ? { input: Number(m[1]), output: Number(m[2]), cached: Number(m[3]) } : null;
    },
  },
  meta: {
    url: "https://dev.meta.ai/docs/pricing",
    parse: (page, id) => {
      const table = toText(page).split("Model pricing").at(-1) ?? "";
      const start = table.search(new RegExp(`${escapeRe(id)}(?![\\w.-]*\\w)`));
      if (start < 0) return null;
      const m = /^(.{0,300}?)Cached input \$([\d.]+) Input \$([\d.]+) Output \$([\d.]+)/.exec(table.slice(start));
      return m ? { input: Number(m[3]), output: Number(m[4]), cached: Number(m[2]) } : null;
    },
  },
  alibaba: {
    url: "https://www.alibabacloud.com/help/en/model-studio/model-pricing",
    parse: (page, id) => {
      const re = new RegExp(`${escapeRe(id)} [^$]{0,120}?International [^$]{0,120}?\\$([\\d.]+) \\$([\\d.]+)`);
      const m = re.exec(toText(page));
      return m ? { input: Number(m[1]), output: Number(m[2]) } : null;
    },
  },
};

/** How the model is spelled on the provider's own pricing page. */
const SOURCE_IDS: Record<string, string> = {
  "claude-fable-5": "Claude Fable 5",
  "claude-fable-5-2": "Claude Fable 5.2",
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-opus-5": "Claude Opus 5",
  "claude-opus-5-6": "Claude Opus 5.6",
  "claude-sonnet-5": "Claude Sonnet 5",
  "claude-sonnet-5-6": "Claude Sonnet 5.6",
  "deepseek-v4-1-flash": "deepseek-flash",
  "deepseek-v4-pro": "deepseek-v4-pro",
  "gemini-3-1-pro": "gemini-3.1-pro-preview",
  "gemini-3-6-flash": "gemini-3.6-flash",
  "gemini-3-8-flash": "gemini-3.8-flash",
  "gemini-4-carbon": "gemini-4-carbon",
  "gemini-4-neon": "gemini-4-neon",
  "gemini-helium": "gemini-helium",
  "glm-5-3": "GLM-5.3",
  "glm-5-4": "GLM-5.4",
  "gpt-5-6-sol": "gpt-5.6-sol",
  "gpt-6-1-terra": "gpt-6.1-terra",
  "gpt-6-2-sol": "gpt-6.2-sol",
  "gpt-6-3-astra": "gpt-6.3-astra",
  "gpt-6-luna": "gpt-6-luna",
  "grok-4-6": "grok-4.6",
  "grok-4-7": "grok-4.7",
  "kimi-k3": "kimi-k3",
  "kimi-k3-1-pro": "kimi-k3.1-pro",
  "mistral-5-flash": "Mistral 5 Flash",
  "mistral-large-4": "Mistral Large 4",
  "mistral-medium-3-5": "Mistral Medium 3.5",
  "muse-spark-1-2": "muse-spark-1.2",
  "muse-spark-1-3": "muse-spark-1.3",
  "muse-wonder": "muse-wonder-1.0",
  "qwen3-8-max": "qwen3.8-max",
  "qwen4-max": "qwen4-max",
};

async function fetchPage(url: string): Promise<string | null> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(30_000),
        headers: { "user-agent": "Mozilla/5.0 (compatible; no-way-dev-price-bot/1.0)" },
      });
      if (res.ok) return await res.text();
      console.warn(`! ${url} — HTTP ${res.status}`);
    } catch (e) {
      console.warn(`! ${url} — ${(e as Error).message}`);
    }
  }
  return null;
}

async function main() {
  const models: { file: string; model: Model }[] = fs
    .readdirSync(modelsDir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => {
      const file = path.join(modelsDir, f);
      return { file, model: modelSchema.parse(JSON.parse(fs.readFileSync(file, "utf8"))) };
    });

  const pages = new Map<string, string | null>(
    await Promise.all(
      Object.entries(adapters).map(async ([name, a]) => [name, await fetchPage(a.url)] as [string, string | null]),
    ),
  );

  const changed: string[] = [];
  const unverified: string[] = [];
  let verified = 0;

  for (const { file, model } of models) {
    for (const entry of model.pricing) {
      const label = `${model.slug} @ ${entry.provider}`;
      const page = pages.get(entry.provider);
      const id = SOURCE_IDS[model.slug];
      const rates = page && id ? adapters[entry.provider].parse(page, id) : null;
      if (!rates || !(rates.input > 0) || !(rates.output > 0)) {
        unverified.push(label);
        continue;
      }
      verified += 1;
      const before = `$${entry.inputPer1M}/$${entry.outputPer1M} cached ${entry.cachedInputPer1M ?? "—"}`;
      entry.inputPer1M = rates.input;
      entry.outputPer1M = rates.output;
      if (rates.cached !== undefined) entry.cachedInputPer1M = rates.cached;
      const after = `$${entry.inputPer1M}/$${entry.outputPer1M} cached ${entry.cachedInputPer1M ?? "—"}`;
      if (before !== after) changed.push(`${label}: ${before} → ${after}${entry.note ? " (re-read the note!)" : ""}`);
      entry.updatedAt = today;
      model.lastVerifiedAt = today;
    }
    if (!checkOnly) fs.writeFileSync(file, `${JSON.stringify(model, null, 2)}\n`);
  }

  console.log(`update-prices: ${verified} price entries read from official pages, ${changed.length} changed.`);
  for (const line of changed) console.log(`  ~ ${line}`);
  for (const line of unverified) console.log(`  ? ${line} — not found on the official page, left untouched`);

  // One retired model is normal; a wave of misses means a page was redesigned.
  if (unverified.length > models.length / 4) {
    console.error("Too many prices could not be read — a pricing page probably changed its layout.");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
