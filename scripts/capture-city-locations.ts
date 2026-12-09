/** Bounded public-source check. Never reads or stores CV/profile data or job descriptions. */
import { mkdirSync, writeFileSync } from "node:fs";
import { jobsService } from "../src/lib/server/greenhouse";

async function main() {
  const feed = await jobsService().get(true);
  const records = feed.jobs.map(({job_id,board_token,company,title,location,source_url,availability,fetched_at,validated_at}) =>
    ({job_id,board_token,company,title,location,source_url,availability,fetched_at,validated_at}));
  const result = { checked_at: feed.checked_at, status: feed.status, snapshot_id: feed.snapshot_id, boards: feed.boards, records };
  mkdirSync("../evidence/engineering/ENG-006_2026-10-18", {recursive:true});
  writeFileSync("../evidence/engineering/ENG-006_2026-10-18/source-location-check.json", JSON.stringify(result,null,2));
  const counts = new Map<string,number>();
  for (const job of records) counts.set(job.location ?? "[unknown]", (counts.get(job.location ?? "[unknown]") ?? 0)+1);
  console.log(JSON.stringify({ checked_at:feed.checked_at, status:feed.status, current:records.length,
    boards:feed.boards.map(({token,status,current,stale})=>({token,status,current,stale})),
    locations:[...counts].sort((a,b)=>b[1]-a[1]) },null,2));
  if (feed.status==="unavailable") process.exitCode=1;
}
main().catch(error => { console.error(error); process.exitCode=1; });
