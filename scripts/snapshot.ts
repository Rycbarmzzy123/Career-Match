/** Full connected-source check. Writes minimal provenance, not a cropped JD archive. */
import { writeFile } from "node:fs/promises";
import { jobsService } from "../src/lib/server/greenhouse";

async function main() {
  const feed=await jobsService().get(true);
  const manifest={snapshot_id:feed.snapshot_id,refresh_id:feed.refresh_id,checked_at:feed.checked_at,scope:feed.scope,status:feed.status,
    current_posts:feed.jobs.length,stale_posts:feed.stale_jobs.length,boards:feed.boards,
    source_ids:feed.jobs.map(j=>j.job_id),coverage_notice:feed.coverage_notice,cache_policy:feed.cache_policy};
  await writeFile(new URL("../data/connected_jobs_manifest.json",import.meta.url),JSON.stringify(manifest,null,2)+"\n");
  console.log(JSON.stringify({snapshot_id:feed.snapshot_id,current:feed.jobs.length,stale:feed.stale_jobs.length,status:feed.status,boards:feed.boards.map(b=>({token:b.token,input:b.input,valid:b.valid,unique:b.unique,duplicates:b.duplicates,invalid:b.invalid,status:b.status}))}));
  if(feed.status!=="complete")process.exitCode=1;
}
main().catch(()=>{console.error("Public source check failed. No candidate data or credentials were read.");process.exitCode=1;});
