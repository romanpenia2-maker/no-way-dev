import { GRIP_ENTRIES_RAW_URL } from "@/lib/grip";
import fs from "node:fs";
import path from "node:path";
import { gripEntriesSchema, type GripEntry } from "@data/schemas/grip.schema";

const entriesPath = path.join(process.cwd(), "data", "grip", "entries.json");

/**
 * Build-time snapshot of the grip leaderboard. The /grip page fetches the live
 * file from raw.githubusercontent.com (revalidate 60s) so new entries appear
 * without a rebuild; this bundled copy is only the offline/error fallback.
 */
export function getBundledGripEntries(): GripEntry[] {
  try {
    return gripEntriesSchema.parse(JSON.parse(fs.readFileSync(entriesPath, "utf8")));
  } catch {
    return [];
  }
}

/**
 * Live entries come from raw.githubusercontent.com (revalidated every 60s) so
 * submissions land without a redeploy; the bundled copy is the fallback.
 */
export async function getGripEntries(): Promise<GripEntry[]> {
  try {
    // 5s cap: a slow raw.githubusercontent.com must not stall prerender/ISR —
    // the bundled snapshot is a perfectly good fallback.
    const res = await fetch(GRIP_ENTRIES_RAW_URL, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return gripEntriesSchema.parse(await res.json());
  } catch {
    return getBundledGripEntries();
  }
}
