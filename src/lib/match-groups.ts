import type { Match } from "./baseline";

/** Another posting of the same job (same employer and title) at a different location. */
export type OtherPosting = { job_id: string; location: string | null; source_url: string };
export type GroupedMatch = Match & { also: OtherPosting[] };

const norm = (s: string | null | undefined) => (s ?? "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Shows each job once: postings with the same employer and title collapse into the
 * best-ranked one (input order), keeping the other locations as links.
 * Exact repeats (same location too) are dropped. Order of the input is preserved.
 */
export function groupMatches(matches: readonly Match[]): GroupedMatch[] {
  const groups = new Map<string, { head: GroupedMatch; places: Set<string> }>();
  const out: GroupedMatch[] = [];
  for (const m of matches) {
    const key = norm(m.job.company) + "|" + norm(m.job.title);
    const group = groups.get(key);
    if (!group) {
      const head: GroupedMatch = { ...m, also: [] };
      groups.set(key, { head, places: new Set([norm(m.job.location)]) });
      out.push(head);
      continue;
    }
    const place = norm(m.job.location);
    if (group.places.has(place)) continue;
    group.places.add(place);
    group.head.also.push({ job_id: m.job.job_id, location: m.job.location, source_url: m.job.source_url });
  }
  return out;
}
