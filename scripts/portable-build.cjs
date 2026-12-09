/* Production build for the owner-run folder; no hosting account or private integrations. */
'use strict';
const path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const env={...process.env,CAREERMATCH_BUILD_DIR:'.next',CAREERMATCH_FEED_MODE:'licensed_public',NEXT_PUBLIC_CAREERMATCH_LOCAL_LICENSED:'1',NEXT_PUBLIC_CAREERMATCH_PUBLIC_BETA:'0',NEXT_TELEMETRY_DISABLED:'1'};
for(const args of [['scripts/prepare-parsers.mjs'],['node_modules/next/dist/bin/next','build','--webpack']]){const r=spawnSync(process.execPath,args,{cwd:root,env,stdio:'inherit',windowsHide:true});if(r.status!==0)process.exit(r.status??1);}
