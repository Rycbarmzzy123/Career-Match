/**
 * Writes config/ats-boards.json from the LEVER-ASHBY-METRO-DISCOVERY ledgers: boards with ≥1 Greater Manchester post.
 * Labels come from the seed directory's company_name. Slugs listed in --exclude=a,b are left out (manual false-positive review).
 */
import {readFileSync, writeFileSync} from "node:fs";
import {join, resolve} from "node:path";

const ROOT = resolve(__dirname, "..", "..");
const D = join(ROOT, "evidence/data/LEVER-ASHBY-METRO-DISCOVERY_2026-11-06");
const SEED = join(ROOT, "evidence/data/COVERAGE-005_2026-10-22/seed/publisher.csv");
const exclude = new Set((process.argv.find(a => a.startsWith("--exclude="))?.split("=")[1] ?? "").split(",").filter(Boolean).map(s => s.toLowerCase()));

const names = new Map<string, string>();
for (const line of readFileSync(SEED, "utf8").split(/\r?\n/).slice(1)) {
  const m = /^(lever|ashby),"((?:[^"]|"")*)",([^,]+),/.exec(line) ?? /^(lever|ashby),([^,]*),([^,]+),/.exec(line);
  if (m) names.set(`${m[1]}:${m[3].trim().toLowerCase()}`, m[2].replace(/""/g, '"').trim());
}
const boards: Record<string, unknown>[] = [];
for (const provider of ["lever", "ashby"]) {
  const rows = readFileSync(join(D, provider, "ledger.jsonl"), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
  for (const r of rows.filter(r => r.status === "complete" && r.manchester > 0).sort((a, b) => b.manchester - a.manchester)) {
    if (exclude.has(r.slug.toLowerCase())) continue;
    boards.push({provider, slug: r.slug, origin: `https://${r.host}`, label: (names.get(`${provider}:${r.slug.toLowerCase()}`) || r.slug).slice(0, 160), enabled: true, discovery: "LEVER-ASHBY-METRO-DISCOVERY_2026-11-06", manchester_at_discovery: r.manchester, city_at_discovery: r.manchester_city});
  }
}
const out = {version: 1, use: "local_private_project", review_id: "LEVER-ASHBY-METRO-DISCOVERY_2026-11-06/owner-release-2026-11-06", note: "Local private course prototype only. One list read per board per day; titles, places, links and short labels kept; descriptions discarded.", excluded: [...exclude], boards};
writeFileSync(resolve(__dirname, "..", "config/ats-boards.json"), JSON.stringify(out, null, 1) + "\n");
console.log(JSON.stringify({boards: boards.length, lever: boards.filter(b => b.provider === "lever").length, ashby: boards.filter(b => b.provider === "ashby").length, manchester: boards.reduce((n, b) => n + (b.manchester_at_discovery as number), 0), city: boards.reduce((n, b) => n + (b.city_at_discovery as number), 0)}));
