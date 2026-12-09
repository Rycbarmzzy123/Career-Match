import type { OnlineJob, SourceStatus } from "./job-feed";

export type CityJob = Pick<OnlineJob, "job_id"|"board_token"|"company"|"title"|"location"|"source_url"|"availability">&{source_credit_url?:string;source_credit_name?:string;work_mode?:string};
export type LocationKind = "city" | "multi" | "remote" | "unknown";
export type LocationGroup = { kind: LocationKind; city: string | null; reason: string };
type DensityInput = { jobs: readonly CityJob[]; stale_jobs: readonly CityJob[]; boards: readonly Pick<SourceStatus,"token"|"status">[] };

// Reviewed source labels observed in the five connected boards on 18 October 2026.
// Exact labels only: no guessed coordinates, substring geocoding or country inference.
const cityLabels: Record<string, string[]> = {
  Amsterdam: ["Amsterdam", "Amsterdam, Netherlands", "Amsterdam, North Holland, Netherlands"],
  Annecy: ["Annecy"], Bangalore: ["Bangalore, India"], Bangkok: ["Bangkok"],
  Barcelona: ["Barcelona"], Berlin: ["Berlin", "Berlin, Berlin, Germany"],
  Chicago: ["Chicago", "Chicago, US, Illinois", "Chicago, Illinois, United States"],
  Cologne: ["Köln"], Copenhagen: ["Copenhagen, Denmark"], Dublin: ["Dublin"],
  Ferrara: ["Ferrara, Ferrara, Italy"], Hamburg: ["Hamburg"], Hannover: ["Hannover"],
  Helsinki: ["Helsinki, Uusimaa, Finland"], "Hong Kong": ["Hong Kong"], Lille: ["Lille"],
  London: ["London", "London, United Kingdom", "London, England, United Kingdom"],
  Madrid: ["Madrid", "Madrid, Spain"], Manila: ["Manila"], Metz: ["Metz"],
  "Mexico City": ["Mexico City"], Milan: ["Milano, Milan, Italy", "Milan, Italy"],
  Munich: ["München", "Munich, Germany"], Nantes: ["Nantes"],
  "New York": ["New York", "New York, US, New York", "New York, New York, United States"],
  Niort: ["Niort"], Paris: ["Paris", "Paris, France", "Paris, Paris, France"],
  Pau: ["Pau, Pyrénées-Atlantiques, France"], Raleigh: ["Raleigh, US, North Carolina"],
  "Redwood City": ["Redwood City, US, California"], "San Francisco": ["San Francisco"],
  "São Paulo": ["Sao Paulo", "São Paulo, São Paulo, Brazil"],
  Singapore: ["Singapore, Central, Singapore"], Stockholm: ["Stockholm, Sweden"],
  Strasbourg: ["Strasbourg"], Tokyo: ["Tokyo", "Tokyo, Japan"],
  Verona: ["Verona, Verona, Italy"], Wuppertal: ["Wuppertal, North Rhine-Westphalia, Germany"],
  Zurich: ["Zurich", "Zürich, Switzerland"],
};
const normalise = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g," ").toLocaleLowerCase("en");
const lookup = new Map(Object.entries(cityLabels).flatMap(([city,labels]) => labels.map(label => [normalise(label),city] as const)));
const remote = /\bremote\b|\bremotely\b|远程/i;
const multiple = /;|\||\s\/\s|\bor\b|\band\b/i;

export function classifyLocation(raw: string | null): LocationGroup {
  const value = raw?.trim() ?? "";
  if (!value) return {kind:"unknown",city:null,reason:"Missing source location"};
  const parts = value.split(/;|\|/).map(s=>s.trim()).filter(Boolean);
  // Repeated copies of one location do not create multiple city memberships.
  const partCities = parts.map(part => lookup.get(normalise(part.replace(/(?:,?\s*\(hybrid\)|,\s*hybrid)$/i,""))));
  if (partCities.length && partCities.every(Boolean) && new Set(partCities).size===1) {
    return {kind:"city",city:partCities[0]!,reason:"Exact reviewed city label"};
  }
  if (multiple.test(value)) return {kind:"multi",city:null,reason:"Multiple or alternative locations; excluded from city counts"};
  if (remote.test(value)) return {kind:"remote",city:null,reason:"Remote location; regional restrictions retained in source text"};
  return {kind:"unknown",city:null,reason:"Country, region or unreviewed/ambiguous location label"};
}

export function intensityBand(count: number): 0 | 1 | 2 | 3 {
  return count >= 40 ? 3 : count >= 15 ? 2 : count >= 5 ? 1 : 0;
}

export function aggregateCityDensity(feed: DensityInput) {
  const allowed = new Set(feed.boards.filter(board=>board.status==="current"||board.status==="partial").map(board=>board.token));
  const unique = new Map<string,CityJob>();
  const staleIds = new Set(feed.stale_jobs.map(job=>job.job_id));
  let duplicates=0, sourceExcluded=0;
  for (const job of feed.jobs) {
    if (job.availability!=="current") { staleIds.add(job.job_id); continue; }
    if (!allowed.has(job.board_token)) { sourceExcluded++; continue; }
    if (unique.has(job.job_id)) { duplicates++; continue; }
    unique.set(job.job_id,job);
  }
  const buckets: Record<Exclude<LocationKind,"city">,CityJob[]> = {multi:[],remote:[],unknown:[]};
  const cities = new Map<string,CityJob[]>();
  for (const job of unique.values()) {
    const group = classifyLocation(job.location);
    if (group.kind==="city") cities.set(group.city!,[...(cities.get(group.city!)??[]),job]);
    else buckets[group.kind].push(job);
  }
  const sortJobs = (jobs: CityJob[])=>jobs.sort((a,b)=>a.company.localeCompare(b.company,"en")||a.title.localeCompare(b.title,"en")||a.job_id.localeCompare(b.job_id,"en"));
  const cityGroups = [...cities].map(([name,jobs])=>({name,count:jobs.length,jobs:sortJobs(jobs)}))
    .sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,"en"));
  for (const jobs of Object.values(buckets)) sortJobs(jobs);
  return {cities:cityGroups,buckets,totals:{current:unique.size,city:cityGroups.reduce((sum,city)=>sum+city.count,0),
    multi:buckets.multi.length,remote:buckets.remote.length,unknown:buckets.unknown.length,
    staleExcluded:staleIds.size,sourceExcluded,duplicates}};
}
