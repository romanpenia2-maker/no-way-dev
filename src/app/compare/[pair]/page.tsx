import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { Model } from "@data/schemas/model.schema";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getAllComparisons, getComparison, getComparisonsFor } from "@/lib/comparisons";
import { ARENA_CATEGORY_ORDER, getBenchmarksMeta } from "@/lib/data/benchmarks";
import { getCheapestEntry } from "@/lib/data/models";
import { getProviderName } from "@/lib/data/providers";
import { breadcrumbJsonLd, JsonLd } from "@/lib/seo/jsonld";
import { site } from "@/lib/site";
import { formatDate, formatPricePer1M, formatTokens, formatUsd } from "@/lib/utils";
import { blendedPrice, monthlyCost } from "@/lib/value";

interface Props {
  params: Promise<{ pair: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return getAllComparisons().map((c) => ({ pair: c.slug }));
}

const SCENARIOS = [
  { name: "Support chatbot", detail: "10,000 requests/day, 1K in, 500 out, no cache", rpd: 10_000, input: 1_000, output: 500, cache: 0 },
  { name: "Document search (RAG)", detail: "5,000 requests/day, 8K in, 600 out, half cached", rpd: 5_000, input: 8_000, output: 600, cache: 0.5 },
  { name: "Coding agent", detail: "2,000 requests/day, 40K in, 2K out, 80% cached", rpd: 2_000, input: 40_000, output: 2_000, cache: 0.8 },
] as const;

function price(m: Model) {
  return getCheapestEntry(m);
}

function scenarioCost(m: Model, s: (typeof SCENARIOS)[number]): number {
  const p = price(m);
  return monthlyCost(s.rpd, s.input, s.output, s.cache, p.inputPer1M, p.outputPer1M, p.cachedInputPer1M);
}

/** "2×", "1.4×" — how many times `high` exceeds `low`. */
function times(high: number, low: number): string {
  const r = high / low;
  return `${r >= 10 ? Math.round(r) : +r.toFixed(1)}×`;
}

function sameNumber(x: number, y: number): boolean {
  return Math.abs(x - y) < 1e-9;
}

/** One plain sentence about price; every number comes from the data files. */
function priceVerdict(a: Model, b: Model): string {
  const pa = price(a);
  const pb = price(b);
  if (sameNumber(pa.inputPer1M, pb.inputPer1M) && sameNumber(pa.outputPer1M, pb.outputPer1M)) {
    return `${a.name} and ${b.name} have the same base price: ${formatPricePer1M(pa.inputPer1M)} per 1M input tokens and ${formatPricePer1M(pa.outputPer1M)} per 1M output tokens.`;
  }
  const ba = blendedPrice(pa.inputPer1M, pa.outputPer1M);
  const bb = blendedPrice(pb.inputPer1M, pb.outputPer1M);
  const [low, high] = ba <= bb ? [a, b] : [b, a];
  const pl = price(low);
  const ph = price(high);
  const ratio = Math.max(ba, bb) / Math.min(ba, bb);
  const lead =
    ratio < 1.05
      ? `${a.name} and ${b.name} cost almost the same on a 3:1 input/output mix`
      : `${low.name} is cheaper: ${high.name} costs ${times(Math.max(ba, bb), Math.min(ba, bb))} as much on a 3:1 input/output mix`;
  return `${lead}. ${low.name} is ${formatPricePer1M(pl.inputPer1M)} input / ${formatPricePer1M(pl.outputPer1M)} output per 1M tokens, ${high.name} is ${formatPricePer1M(ph.inputPer1M)} / ${formatPricePer1M(ph.outputPer1M)}.`;
}

function contextVerdict(a: Model, b: Model): string {
  const [ta, tb] = [a.context.tokens, b.context.tokens];
  if (formatTokens(ta) === formatTokens(tb) || Math.max(ta, tb) / Math.min(ta, tb) < 1.1) {
    return `Both take about ${formatTokens(Math.min(ta, tb))} tokens of context, so window size will not decide it.`;
  }
  const [big, small] = ta > tb ? [a, b] : [b, a];
  return `${big.name} takes ${formatTokens(big.context.tokens)} tokens of context, ${small.name} takes ${formatTokens(small.context.tokens)}.`;
}

function weightsVerdict(a: Model, b: Model): string {
  if (a.openWeights && b.openWeights) return "Both have published weights, so either can be self-hosted — check each license.";
  if (!a.openWeights && !b.openWeights) return "Both are closed models: API access only.";
  const [open, closed] = a.openWeights ? [a, b] : [b, a];
  return `${open.name} has published weights and can be self-hosted; ${closed.name} is API-only.`;
}

function capabilityVerdict(a: Model, b: Model): string {
  const onlyA = a.capabilities.filter((c) => !b.capabilities.includes(c));
  const onlyB = b.capabilities.filter((c) => !a.capabilities.includes(c));
  if (onlyA.length === 0 && onlyB.length === 0) return `Both support the same tracked capabilities: ${a.capabilities.join(", ")}.`;
  const parts: string[] = [];
  if (onlyA.length) parts.push(`Only ${a.name} supports ${onlyA.join(", ")}`);
  if (onlyB.length) parts.push(`${parts.length ? "only" : "Only"} ${b.name} supports ${onlyB.join(", ")}`);
  return `${parts.join("; ")}.`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { pair } = await params;
  const c = getComparison(pair);
  if (!c) return {};
  const pa = price(c.a);
  const pb = price(c.b);
  return {
    title: `${c.a.name} vs ${c.b.name}: API price comparison`,
    description: `${c.a.name} ${formatPricePer1M(pa.inputPer1M)}/${formatPricePer1M(pa.outputPer1M)} vs ${c.b.name} ${formatPricePer1M(pb.inputPer1M)}/${formatPricePer1M(pb.outputPer1M)} per 1M tokens. Monthly cost for 3 workloads, context, cache rates, official sources.`,
    alternates: { canonical: `/compare/${c.slug}` },
  };
}

export default async function ComparePairPage({ params }: Props) {
  const { pair } = await params;
  const c = getComparison(pair);
  if (!c) notFound();
  const { a, b } = c;
  const both = [a, b];
  const [pa, pb] = [price(a), price(b)];
  const arenaMeta = getBenchmarksMeta();
  const sharedArena = ARENA_CATEGORY_ORDER.flatMap((cat) => {
    const [x, y] = [a.arena?.[cat], b.arena?.[cat]];
    return x && y ? [{ cat, x, y, meta: arenaMeta.categories[cat] }] : [];
  });

  const costs = SCENARIOS.map((s) => ({ s, ca: scenarioCost(a, s), cb: scenarioCost(b, s) }));
  const agent = costs[costs.length - 1];
  const agentAnswer = sameNumber(agent.ca, agent.cb)
    ? `They cost the same: ${formatUsd(agent.ca)} a month`
    : `${agent.ca < agent.cb ? a.name : b.name}: ${formatUsd(Math.min(agent.ca, agent.cb))} a month against ${formatUsd(Math.max(agent.ca, agent.cb))}`;

  const faq = [
    { q: `Which is cheaper, ${a.name} or ${b.name}?`, text: priceVerdict(a, b) },
    { q: "Which costs less for a coding agent?", text: `${agentAnswer} (${agent.s.detail}, base-tier rates).` },
    { q: "Which has the larger context window?", text: contextVerdict(a, b) },
    { q: "Can I self-host either of them?", text: weightsVerdict(a, b) },
  ];

  const related = [...getComparisonsFor(a.slug), ...getComparisonsFor(b.slug)].filter(
    (r, i, all) => r.slug !== c.slug && all.findIndex((x) => x.slug === r.slug) === i,
  );

  const rows: { label: string; cells: string[]; strong?: boolean }[] = [
    { label: "Provider", cells: both.map((m) => getProviderName(m.provider)) },
    { label: "Input $/1M", cells: [pa, pb].map((p) => formatPricePer1M(p.inputPer1M)), strong: true },
    { label: "Output $/1M", cells: [pa, pb].map((p) => formatPricePer1M(p.outputPer1M)), strong: true },
    {
      label: "Cached input $/1M",
      cells: [pa, pb].map((p) => (p.cachedInputPer1M !== undefined ? formatPricePer1M(p.cachedInputPer1M) : "—")),
      strong: true,
    },
    { label: "Context window", cells: both.map((m) => formatTokens(m.context.tokens)) },
    { label: "Max output", cells: both.map((m) => (m.context.maxOutput ? formatTokens(m.context.maxOutput) : "—")) },
    { label: "Weights", cells: both.map((m) => (m.openWeights ? "Open" : "Closed")) },
    { label: "Status", cells: both.map((m) => m.status) },
    { label: "Released", cells: both.map((m) => formatDate(m.releasedAt)) },
    { label: "Price checked", cells: [pa, pb].map((p) => formatDate(p.updatedAt)) },
  ];

  const h2 = "mb-4 font-display text-2xl font-bold uppercase leading-[0.94] tracking-[-0.02em]";

  return (
    <div className="w-full px-4 py-12 sm:px-6 lg:px-12">
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faq.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.text },
            })),
          },
          breadcrumbJsonLd([
            { name: "Home", url: site.url },
            { name: "Compare", url: `${site.url}/compare` },
            { name: `${a.name} vs ${b.name}`, url: `${site.url}/compare/${c.slug}` },
          ]),
        ]}
      />

      <div className="mb-10 max-w-3xl space-y-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink2">
          <Link href="/compare" className="hover:underline hover:underline-offset-4">
            Compare
          </Link>{" "}
          / API pricing
        </p>
        <h1 className="font-display text-4xl font-extrabold uppercase leading-[0.94] tracking-[-0.03em] sm:text-5xl">
          {a.name} vs {b.name}
        </h1>
        <p className="text-[17px] leading-7">{priceVerdict(a, b)}</p>
        <p className="text-[15px] leading-7 text-ink2">
          {contextVerdict(a, b)} {capabilityVerdict(a, b)} {weightsVerdict(a, b)}
        </p>
      </div>

      <section className="mb-10">
        <h2 className={h2}>Prices and specs</h2>
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Per 1M tokens, USD</TableHead>
                {both.map((m) => (
                  <TableHead key={m.slug} className="text-right">
                    {m.name}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.label}>
                  <TableCell className="text-ink2">{r.label}</TableCell>
                  {r.cells.map((cell, i) => (
                    <TableCell
                      key={both[i].slug}
                      className={`text-right font-mono nums ${r.strong ? "font-bold" : "text-xs"}`}
                    >
                      {cell}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        {pa.note || pb.note ? (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-6 text-ink2">
            {both.map((m) => {
              const note = price(m).note;
              return note ? (
                <li key={m.slug}>
                  <span className="font-semibold text-ink">{m.name}:</span> {note}
                </li>
              ) : null;
            })}
          </ul>
        ) : null}
      </section>

      <section className="mb-10">
        <h2 className={h2}>Monthly bill for three workloads</h2>
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Workload</TableHead>
                {both.map((m) => (
                  <TableHead key={m.slug} className="text-right">
                    {m.name}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {costs.map(({ s, ca, cb }) => (
                <TableRow key={s.name}>
                  <TableCell>
                    <span className="font-semibold">{s.name}</span>
                    <p className="mt-0.5 text-[13px] leading-5 text-ink2">{s.detail}</p>
                  </TableCell>
                  <TableCell className="text-right font-mono font-bold nums">{formatUsd(ca)}</TableCell>
                  <TableCell className="text-right font-mono font-bold nums">{formatUsd(cb)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-ink2">
          30 days at base-tier rates, the same token counts for both models. Cache-write and storage fees are not
          included, and tokenizers differ, so the same text can bill as a different number of tokens.{" "}
          <Link href={`/compare?models=${a.slug},${b.slug}`} className="text-ink underline underline-offset-4">
            Set your own traffic
          </Link>
          .
        </p>
      </section>

      {sharedArena.length > 0 ? (
        <section className="mb-10">
          <h2 className={h2}>Arena ratings</h2>
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Board</TableHead>
                  {both.map((m) => (
                    <TableHead key={m.slug} className="text-right">
                      {m.name}
                    </TableHead>
                  ))}
                  <TableHead className="hidden sm:table-cell">Snapshot</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sharedArena.map(({ cat, x, y, meta }) => (
                  <TableRow key={cat}>
                    <TableCell className="font-semibold">{meta.label}</TableCell>
                    <TableCell className="text-right font-mono font-bold nums">{x.elo}</TableCell>
                    <TableCell className="text-right font-mono font-bold nums">{y.elo}</TableCell>
                    <TableCell className="hidden font-mono text-xs text-ink2 nums sm:table-cell">
                      {formatDate(meta.snapshotAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </section>
      ) : null}

      <section className="mb-10 max-w-3xl">
        <h2 className={h2}>Questions</h2>
        <dl className="space-y-5">
          {faq.map((f) => (
            <div key={f.q} className="border-t border-line pt-4">
              <dt className="font-semibold">{f.q}</dt>
              <dd className="mt-1 text-[15px] leading-7 text-ink2">{f.text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mb-10 border border-line p-4 text-sm leading-6 text-ink2">
        <p>
          This page compares price and published specs, not answer quality. Sources:{" "}
          {both.map((m, i) => (
            <span key={m.slug}>
              {i > 0 ? ", " : ""}
              <a href={price(m).sourceUrl} rel="noopener nofollow" className="text-ink underline underline-offset-4">
                {getProviderName(m.provider)} pricing for {m.name}
              </a>{" "}
              (checked {formatDate(price(m).updatedAt)})
            </span>
          ))}
          .
        </p>
        <p className="mt-2 flex flex-wrap gap-x-4">
          {both.map((m) => (
            <Link key={m.slug} href={`/models/${m.slug}`} className="text-ink underline underline-offset-4">
              {m.name} details
            </Link>
          ))}
        </p>
      </section>

      {related.length > 0 ? (
        <section>
          <h2 className={h2}>Related comparisons</h2>
          <ul className="grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((r) => (
              <li key={r.slug}>
                <Link href={`/compare/${r.slug}`} className="block py-1.5 text-sm underline-offset-4 hover:underline">
                  {r.a.name} vs {r.b.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
