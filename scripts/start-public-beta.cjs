/* Single-host Node.js deployment. Validate actual release facts before opening a public listener. */
'use strict';
const path=require('node:path'),fs=require('node:fs'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..');process.chdir(root);
const required=['CAREERMATCH_SITE_URL','CAREERMATCH_OPERATOR_NAME','CAREERMATCH_OPERATOR_ADDRESS','CAREERMATCH_OPERATOR_EMAIL','CAREERMATCH_HOST_DISCLOSURE'];
if(required.some(k=>!process.env[k])||process.env.CAREERMATCH_PUBLIC_RELEASE_CONFIRMED!=='1'||process.env.CAREERMATCH_PRIVACY_VERIFIED!=='1')throw Error('Actual operator, hosting and hosted privacy verification are required; no public listener started');
if(!/^https:\/\/[^/]+\/?$/.test(process.env.CAREERMATCH_SITE_URL))throw Error('Use the actual HTTPS production origin');
process.env.CAREERMATCH_SERVING_MODE='public_noncommercial';process.env.CAREERMATCH_FEED_MODE='licensed_public';process.env.NEXT_TELEMETRY_DISABLED='1';
const build=process.env.CAREERMATCH_BUILD_DIR||'.next-public-beta';if(!fs.existsSync(path.join(build,'BUILD_ID')))throw Error('Build the public candidate first');
process.env.CAREERMATCH_BUILD_DIR=build;
const worker=spawn(process.execPath,['--import','tsx',path.join(__dirname,'licensed-worker.ts')],{cwd:root,env:process.env,windowsHide:true,stdio:'inherit'});
const server=spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'start','--hostname','0.0.0.0','--port',process.env.PORT||'3000'],{cwd:root,env:process.env,windowsHide:true,stdio:'inherit'});
const stop=()=>{server.kill();worker.kill();};process.once('SIGTERM',stop);process.once('SIGINT',stop);
server.once('exit',code=>{worker.kill();process.exitCode=code??1;});worker.once('exit',code=>{if(code){server.kill();process.exitCode=code;}});
