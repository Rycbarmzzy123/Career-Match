/* Foreground local/production launcher; the browser never sends a CV to this process. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),{spawn,spawnSync,execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');process.chdir(root);
const production=process.argv.includes('--production'),port=Number(process.env.PORT||3003),host=production?(process.env.HOST||'0.0.0.0'):'127.0.0.1';
if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT must be a valid TCP port');
const run=(cmd,args,env=process.env)=>{const r=spawnSync(cmd,args,{cwd:root,env,stdio:'inherit',windowsHide:true,shell:process.platform==='win32'&&cmd!=='node'&&cmd!==process.execPath});if(r.status!==0)throw Error('Command failed: '+cmd+' '+args.join(' '));};
async function main(){
 if(Number(process.versions.node.split('.')[0])<22||Number(process.versions.node.split('.')[0])===22&&Number(process.versions.node.split('.')[1])<13)throw Error('Node.js22.13+ is required');
 const busy=await new Promise((resolve,reject)=>{const socket=net.createConnection({host:host==='0.0.0.0'?'127.0.0.1':host,port});socket.setTimeout(500);socket.once('connect',()=>{socket.destroy();resolve(true);});socket.once('error',e=>{if(e.code==='ECONNREFUSED')resolve(false);else reject(Error('Could not verify the local port: '+e.code));});socket.once('timeout',()=>{socket.destroy();reject(Error('Local port check timed out; no process started'));});});if(busy){console.log(`Port ${port} is already in use. No process was changed. Close the existing service before starting this folder.`);return;}
 if(!fs.existsSync('node_modules/next/dist/bin/next'))run('pnpm',['install','--frozen-lockfile'],{...process.env,NODE_ENV:'development'});
 if(!fs.existsSync('.next/BUILD_ID'))run(process.execPath,['scripts/portable-build.cjs']);
 const store=require('./portable-seed.cjs').seed(root);
 // Remove only this folder's dead/reused worker lock; never stop another process.
 const lock=path.join(store,'worker.lock');if(fs.existsSync(lock)){
  const r=JSON.parse(fs.readFileSync(lock,'utf8'));let active=false;
  if(process.platform==='win32'){
   const c=`[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $p=Get-CimInstance Win32_Process -Filter "ProcessId=${Number(r.pid)}"; if($p){[pscustomobject]@{command_line=$p.CommandLine;created_at=$p.CreationDate.ToUniversalTime().ToString('o')}|ConvertTo-Json -Compress}`;
   const raw=execFileSync('powershell.exe',['-NoProfile','-Command',c],{encoding:'utf8',windowsHide:true}).trim();if(raw){const p=JSON.parse(raw);active=r.root===root&&p.command_line.toLowerCase().includes(path.join(root,'scripts/licensed-worker.ts').toLowerCase())&&Math.abs(Date.parse(p.created_at)-Date.parse(r.started_at))<3000;}
  }else{try{active=fs.readFileSync(`/proc/${r.pid}/cmdline`,'utf8').includes(path.join(root,'scripts/licensed-worker.ts'));}catch{}}
  if(active)throw Error('This folder already has an active job worker; use its existing server');fs.unlinkSync(lock);
 }
 const env={...process.env,NODE_ENV:'production',CAREERMATCH_FEED_MODE:'licensed_public',CAREERMATCH_STORAGE_DRIVER:'filesystem',CAREERMATCH_PUBLIC_FEED_STORE:store,CAREERMATCH_BUILD_DIR:'.next',NEXT_TELEMETRY_DISABLED:'1',CAREERMATCH_SERVING_MODE:production?'standalone':'local_preview',CAREERMATCH_STANDALONE_RUN:production?'1':'0',CAREERMATCH_LOCAL_LAUNCH:production?'':'loopback-v1'};
 const children=[spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'start','--hostname',host,'--port',String(port)],{cwd:root,env,stdio:'inherit',windowsHide:true,detached:false}),spawn(process.execPath,['--import','tsx',path.join(root,'scripts/licensed-worker.ts')],{cwd:root,env,stdio:'inherit',windowsHide:true,detached:false})];
 let stopping=false;const stop=()=>{if(stopping)return;stopping=true;for(const c of children)c.kill();};process.once('SIGINT',stop);process.once('SIGTERM',stop);process.once('exit',stop);for(const c of children)c.once('exit',code=>{if(!stopping){stop();process.exitCode=code??1;}});
 console.log(`CareerMatch: http://${host==='0.0.0.0'?'127.0.0.1':host}:${port}/en/upload`);console.log('Keep this window open. CV/profile stay in browser memory. Source refresh runs separately.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
