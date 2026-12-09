/** Managed foreground supervisor. Children are loopback-only and never detached. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),{spawn,execFileSync}=require('node:child_process');
const {sameEpoch}=require('./preview-process-identity.cjs');
async function startLicensedLocal(){
 const root=path.resolve(__dirname,'..'),dir=path.join(root,'.local-preview'),recordPath=path.join(dir,'runtime.json'),pointer=JSON.parse(fs.readFileSync(path.join(dir,'last-successful-build.json'),'utf8'));
 if(pointer.permission_profile!=='LICENSED-local'||!/^\.next-[a-zA-Z0-9-]+$/.test(pointer.build_directory)||fs.readFileSync(path.join(root,pointer.build_directory,'BUILD_ID'),'utf8').trim()!==pointer.build_id)throw Error('Verified local licensed build is required');
 const inspect=pid=>{if(!Number.isSafeInteger(pid)||pid<=0)throw Error('Invalid recorded process');const command=`[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $p=Get-CimInstance Win32_Process -Filter "ProcessId=${pid}"; if($p){[pscustomobject]@{command_line=$p.CommandLine;created_at=$p.CreationDate.ToUniversalTime().ToString('o')}|ConvertTo-Json -Compress}`,raw=execFileSync('powershell.exe',['-NoProfile','-Command',command],{windowsHide:true,encoding:'utf8',timeout:10000}).trim();return raw?JSON.parse(raw):null;};
 const reachable=()=>new Promise((resolve,reject)=>{const s=net.createConnection({host:'127.0.0.1',port:3003});s.setTimeout(1000);s.once('connect',()=>{s.destroy();resolve(true);});s.once('error',e=>e.code==='ECONNREFUSED'?resolve(false):reject(Error('Could not verify local port: '+e.code)));s.once('timeout',()=>{s.destroy();reject(Error('Local port check timed out; no process started'));});});
 if(await reachable()){
  const r=JSON.parse(fs.readFileSync(recordPath,'utf8')),command=`[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $p=Get-CimInstance Win32_Process -Filter "ProcessId=${r.pid}"; if($p){[pscustomobject]@{command_line=$p.CommandLine;created_at=$p.CreationDate.ToUniversalTime().ToString('o')}|ConvertTo-Json -Compress}`,info=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command',command],{windowsHide:true,encoding:'utf8'}));
  if(r.root!==root||r.build_id!==pointer.build_id||r.data_mode!=='LOCAL_LICENSED'||!sameEpoch(r,info)||!info.command_line.toLowerCase().includes(path.join(root,'node_modules/next/dist/bin/next').toLowerCase()))throw Error('Port3003 belongs to another or older process; verify before replacing');
  console.log(JSON.stringify({status:'already_running',url:r.url,build_id:r.build_id,pid:r.pid}));return;
 }
 // A stopped worker can leave its lock behind. Inspect its identity before
 // removing only this project's stale record; never terminate another process.
 const workerLock=path.join(root,'.public-jobs/worker.lock');
 if(fs.existsSync(workerLock)){
  const r=JSON.parse(fs.readFileSync(workerLock,'utf8'));if(r.root!==root)throw Error('Worker lock belongs to another folder');
  const info=inspect(r.pid);
  if(info&&sameEpoch(r,info)&&info.command_line.toLowerCase().includes(path.join(root,'scripts/licensed-worker.ts').toLowerCase()))throw Error('A job worker is still active; wait for its server to stop before restarting');
  fs.unlinkSync(workerLock);
 }
 const env={...process.env,CAREERMATCH_SERVING_MODE:'local_preview',CAREERMATCH_LOCAL_LAUNCH:'loopback-v1',CAREERMATCH_FEED_MODE:'licensed_public',CAREERMATCH_STORAGE_DRIVER:'filesystem',CAREERMATCH_BUILD_DIR:pointer.build_directory,NEXT_TELEMETRY_DISABLED:'1',CAREERMATCH_PUBLIC_FEED_STORE:path.join(root,'.public-jobs')};
 fs.mkdirSync(dir,{recursive:true});const stamp=new Date().toISOString().replace(/[:.]/g,'-'),stdout=path.join(dir,stamp+'.licensed.stdout.log'),stderr=path.join(dir,stamp+'.licensed.stderr.log');
 const server=spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'start','--hostname','127.0.0.1','--port','3003'],{cwd:root,env,windowsHide:true,detached:false,stdio:['ignore','pipe','pipe']});
 const worker=spawn(process.execPath,['--import','tsx',path.join(root,'scripts/licensed-worker.ts')],{cwd:root,env,windowsHide:true,detached:false,stdio:['ignore','pipe','pipe']});
 for(const child of [server,worker]){child.stdout.on('data',data=>{fs.appendFileSync(stdout,data);process.stdout.write(data);});child.stderr.on('data',data=>{fs.appendFileSync(stderr,data);process.stderr.write(data);});}
 const record={root,pid:server.pid,worker_pid:worker.pid,supervisor_pid:process.pid,node:process.execPath,node_version:process.version,build_directory:pointer.build_directory,build_id:pointer.build_id,address:'127.0.0.1',port:3003,url:'http://127.0.0.1:3003/en/upload',started_at:new Date().toISOString(),stdout,stderr,data_mode:'LOCAL_LICENSED',managed_foreground:true,http_verified:false};fs.writeFileSync(recordPath,JSON.stringify(record,null,2)+'\n');
 const stop=()=>{server.kill();worker.kill();};process.once('SIGINT',stop);process.once('SIGTERM',stop);process.once('exit',stop);
 server.once('exit',code=>{worker.kill();process.exitCode=code??1;});worker.once('exit',code=>{if(code){server.kill();process.exitCode=code;}});
 for(let i=0;i<80;i++){if(await reachable()){console.log(JSON.stringify({status:'ready',...record}));return;}await new Promise(r=>setTimeout(r,250));}stop();throw Error('Local service did not start within the readiness window');
}
module.exports={startLicensedLocal};if(require.main===module)startLicensedLocal().catch(e=>{console.error(e.message);process.exitCode=1;});
