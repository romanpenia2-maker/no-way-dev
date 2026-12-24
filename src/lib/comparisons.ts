import type { Model } from "@data/schemas/model.schema";
import { getModel } from "@/lib/data/models";

/**
 * Curated "A vs B" pages (/compare/[pair]).
 *
 * Deliberately a hand-picked list, not every combination: only pairs someone
 * would really choose between (same tier, or old → new version). Add a pair
 * here and the page, sitemap entry and internal links appear automatically.
 */
const PAIRS: readonly (readonly [string, string])[] = [
  // Flagships
  ["claude-opus-5-6", "gpt-6-3-astra"],
  ["claude-opus-5-6", "gemini-4-carbon"],
  ["gpt-6-3-astra", "gemini-4-carbon"],
  ["claude-fable-5-2", "gpt-6-3-astra"],
  ["claude-fable-5-2", "claude-opus-5-6"],
  ["claude-opus-5-6", "kimi-k3-1-pro"],
  ["claude-opus-5-6", "muse-wonder"],
  ["gpt-6-3-astra", "grok-4-7"],
  ["gemini-4-carbon", "gemini-4-neon"],
  // Workhorses
  ["claude-sonnet-5-6", "gpt-6-2-sol"],
  ["claude-sonnet-5-6", "gemini-4-neon"],
  ["claude-sonnet-5-6", "claude-opus-5-6"],
  ["claude-sonnet-5-6", "grok-4-7"],
  ["claude-sonnet-5-6", "kimi-k3-1-pro"],
  ["claude-sonnet-5-6", "glm-5-4"],
  ["gpt-6-2-sol", "gpt-6-3-astra"],
  ["gpt-6-2-sol", "gemini-helium"],
  ["gpt-6-2-sol", "grok-4-7"],
  ["gpt-6-2-sol", "deepseek-v4-pro"],
  ["grok-4-7", "muse-spark-1-3"],
  // Open weights
  ["kimi-k3-1-pro", "glm-5-4"],
  ["glm-5-4", "deepseek-v4-pro"],
  ["kimi-k3-1-pro", "deepseek-v4-pro"],
  ["mistral-large-4", "deepseek-v4-pro"],
  ["qwen4-max", "glm-5-4"],
  ["qwen4-max", "kimi-k3-1-pro"],
  // Cheap and fast
  ["claude-haiku-5-5", "gpt-6-luna"],
  ["claude-haiku-5-5", "gemini-helium"],
  ["claude-haiku-5-5", "deepseek-v4-1-flash"],
  ["gpt-6-luna", "deepseek-v4-1-flash"],
  ["mistral-5-flash", "deepseek-v4-1-flash"],
  ["gpt-6-1-terra", "gemini-helium"],
  // Upgrades
  ["claude-opus-5", "claude-opus-5-6"],
  ["claude-sonnet-5", "claude-sonnet-5-6"],
  ["gpt-5-6-sol", "gpt-6-2-sol"],
  ["gemini-3-8-flash", "gemini-helium"],
  ["gemini-3-1-pro", "gemini-4-carbon"],
  ["deepseek-v4-1-flash", "deepseek-v4-pro"],
];

export interface Comparison {
  slug: string;
  a: Model;
  b: Model;
}

export function pairSlug(a: string, b: string): string {
  return `${a}-vs-${b}`;
}

export function getAllComparisons(): Comparison[] {
  return PAIRS.map(([x, y]) => {
    const a = getModel(x);
    const b = getModel(y);
    // Fails the build, so a renamed or removed model cannot leave a dead page behind.
    if (!a || !b) throw new Error(`comparisons.ts: unknown model in pair ${x} / ${y}`);
    return { slug: pairSlug(x, y), a, b };
  });
}

export function getComparison(slug: string): Comparison | undefined {
  return getAllComparisons().find((c) => c.slug === slug);
}

export function getComparisonsFor(modelSlug: string): Comparison[] {
  return getAllComparisons().filter((c) => c.a.slug === modelSlug || c.b.slug === modelSlug);
}
