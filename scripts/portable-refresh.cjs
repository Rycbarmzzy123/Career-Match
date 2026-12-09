'use strict';
const path=require('node:path'),{spawnSync}=require('node:child_process');const root=path.resolve(__dirname,'..');process.chdir(root);const store=require('./portable-seed.cjs').seed(root);
const r=spawnSync(process.execPath,['--import','tsx','scripts/ingest-public-feeds.ts','--max=200','--respect-schedule','--evidence-dir=.runtime/source-checks'],{cwd:root,env:{...process.env,CAREERMATCH_STORAGE_DRIVER:'filesystem',CAREERMATCH_PUBLIC_FEED_STORE:store},stdio:'inherit',windowsHide:true});process.exitCode=r.status??1;
