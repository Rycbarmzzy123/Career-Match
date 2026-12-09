/* Invite-only user-test server: checks settings, then runs the web server and the daily job worker.
   Refuses to start unless every required setting is present. Never prints the password. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..');process.chdir(root);
const required=['CAREERMATCH_SITE_URL','CAREERMATCH_INVITE_PASSWORD','CAREERMATCH_OPERATOR_NAME','CAREERMATCH_OPERATOR_ADDRESS','CAREERMATCH_OPERATOR_EMAIL','CAREERMATCH_HOST_DISCLOSURE','CAREERMATCH_PUBLIC_RELEASE_CONFIRMED','CAREERMATCH_PRIVACY_VERIFIED'];
const missing=required.filter(k=>!(process.env[k]??'').trim());
const problems=[...missing.map(k=>`${k} is empty`)];
if((process.env.CAREERMATCH_INVITE_PASSWORD??'').length<12)problems.push('CAREERMATCH_INVITE_PASSWORD needs at least 12 characters');
if(!/^https:\/\/[^/]+\/?$/.test(process.env.CAREERMATCH_SITE_URL??''))problems.push('CAREERMATCH_SITE_URL must look like https://example.org (no path)');
for(const k of ['CAREERMATCH_PUBLIC_RELEASE_CONFIRMED','CAREERMATCH_PRIVACY_VERIFIED'])if(process.env[k]&&process.env[k]!=='1')problems.push(`${k} must be 1 (after finishing TEST_RELEASE.md)`);
if(problems.length){console.error('CareerMatch user test NOT started:\n - '+[...new Set(problems)].join('\n - ')+'\nSee TEST_RELEASE.md.');process.exit(1);}
if(!fs.existsSync(path.join(root,'public/models/Xenova/multilingual-e5-small/onnx/model_quantized.onnx')))console.warn('AI model files missing: matching will run with rules only.');

const store=process.env.CAREERMATCH_PUBLIC_FEED_STORE||'/data/jobs';fs.mkdirSync(store,{recursive:true});
// One container per data volume: a lock left by a stopped container cannot belong to a live worker.
const lock=path.join(store,'worker.lock');if(fs.existsSync(lock)){fs.unlinkSync(lock);console.log('Removed the job worker lock left by the previous run.');}
const env={...process.env,NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',CAREERMATCH_ACCESS:'invite',CAREERMATCH_SERVING_MODE:'public_noncommercial',CAREERMATCH_FEED_MODE:'licensed_public',CAREERMATCH_STORAGE_DRIVER:'filesystem',CAREERMATCH_PUBLIC_FEED_STORE:store,CAREERMATCH_BUILD_DIR:'.next'};
const port=String(process.env.PORT||3003);
const children=[
 spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'start','--hostname','0.0.0.0','--port',port],{cwd:root,env,stdio:'inherit'}),
 spawn(process.execPath,['--import','tsx',path.join(root,'scripts/licensed-worker.ts')],{cwd:root,env,stdio:'inherit'}),
];
let stopping=false;const stop=()=>{if(stopping)return;stopping=true;for(const c of children)c.kill('SIGTERM');};
process.once('SIGINT',stop);process.once('SIGTERM',stop);
for(const c of children)c.once('exit',code=>{if(!stopping){stop();process.exitCode=code??1;}});
console.log(`CareerMatch user test on port ${port} (invite-only). Public address: ${process.env.CAREERMATCH_SITE_URL}`);
