import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getGripEntries } from "@/lib/data/grip";
import { byKgDesc, formatGripDate, formatKg, gripPhotoUrl } from "@/lib/grip";

interface Props {
  params: Promise<{ id: string }>;
}

/** Rows are submitted at runtime, so pages render on demand and refresh every minute. */
export const revalidate = 60;

export function generateStaticParams(): { id: string }[] {
  return [];
}

async function load(id: string) {
  const entries = [...(await getGripEntries())].sort(byKgDesc);
  const index = entries.findIndex((e) => e.id === id);
  return index < 0 ? null : { entries, index, entry: entries[index] };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await load((await params).id);
  if (!found) return {};
  return {
    title: `${found.entry.name} — ${formatKg(found.entry.kg)} grip`,
    // Personal photos: reachable from the leaderboard, kept out of search results.
    robots: { index: false, follow: true },
    alternates: { canonical: `/grip/${found.entry.id}` },
  };
}

export default async function GripPersonPage({ params }: Props) {
  const found = await load((await params).id);
  if (!found) notFound();
  const { entries, index, entry } = found;
  const leader = entries[0];
  const above = entries[index - 1];
  const below = entries[index + 1];
  const facts = [
    { label: "Grip", value: formatKg(entry.kg) },
    { label: "Rank", value: `${index + 1} of ${entries.length}` },
    {
      label: index === 0 ? "Lead over #2" : "Behind the leader",
      value: index === 0 ? (below ? formatKg(+(entry.kg - below.kg).toFixed(1)) : "—") : formatKg(+(leader.kg - entry.kg).toFixed(1)),
    },
    { label: "Date", value: formatGripDate(entry.createdAt) },
  ];

  return (
    <div className="w-full px-4 py-12 sm:px-6 lg:px-12">
      <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.08em] text-ink2">
        <Link href="/grip" className="inline-block py-2 text-ink underline underline-offset-4">
          ← All results
        </Link>
      </p>
      <h1 className="mb-8 break-words font-display text-4xl font-extrabold uppercase leading-[0.94] tracking-[-0.03em] sm:text-5xl">
        {entry.name}
      </h1>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
        {entry.photoPath ? (
          <a href={gripPhotoUrl(entry.photoPath)} target="_blank" rel="noopener noreferrer" title="Open the original photo">
            {/* eslint-disable-next-line @next/next/no-img-element -- remote raw.githubusercontent URL, plain img is fine */}
            <img
              src={gripPhotoUrl(entry.photoPath)}
              alt={`Dynamometer photo by ${entry.name}: ${formatKg(entry.kg)}`}
              className="max-h-[80vh] w-full border border-line object-contain"
            />
          </a>
        ) : (
          <div className="flex h-64 items-center justify-center border border-dashed border-line font-mono text-xs text-ink2">
            no photo
          </div>
        )}

        <div>
          <dl className="grid grid-cols-2 gap-px border border-line bg-line">
            {facts.map((f) => (
              <div key={f.label} className="bg-paper p-4">
                <dt className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink2">{f.label}</dt>
                <dd className="mt-2 font-mono text-xl font-bold leading-tight nums sm:text-2xl">{f.value}</dd>
              </div>
            ))}
          </dl>
          {entry.source === "photo-ai" ? (
            <p className="mt-3 text-sm text-ink2">Kilograms were read off the photo by AI.</p>
          ) : null}
          <nav className="mt-6 grid gap-2 sm:grid-cols-2" aria-label="Neighbours on the leaderboard">
            {[above, below].map((n, i) =>
              n ? (
                <Link key={n.id} href={`/grip/${n.id}`} className="border border-line p-4 hover:bg-ink hover:text-paper">
                  <span className="block font-mono text-[10px] uppercase tracking-[0.08em]">
                    {i === 0 ? "↑ Stronger" : "↓ Next"}
                  </span>
                  <span className="mt-1 block break-words font-semibold">
                    {n.name} · {formatKg(n.kg)}
                  </span>
                </Link>
              ) : null,
            )}
          </nav>
        </div>
      </div>
    </div>
  );
}
