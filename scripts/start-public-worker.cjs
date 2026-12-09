'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn,execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),directory=path.resolve(root,process.env.CAREERMATCH_PUBLIC_STORE||'.local-jobs'),record=path.join(directory,'worker.lock');
fs.mkdirSync(directory,{recursive:true});
try{const previous=JSON.parse(fs.readFileSync(record,'utf8'));if(!Number.isSafeInteger(previous.pid)||previous.pid<=0)throw new Error('Invalid lock');process.kill(previous.pid,0);const command=execFileSync('powershell.exe',['-NoProfile','-Command',`[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); (Get-CimInstance Win32_Process -Filter "ProcessId=${previous.pid}").CommandLine`],{windowsHide:true,timeout:5000,encoding:'utf8'});if(command.toLowerCase().includes(path.join(__dirname,'public-worker.ts').toLowerCase())){console.log('Metadata worker already active');process.exit(0);}fs.unlinkSync(record);}catch{}
const out=fs.openSync(path.join(directory,'worker.stdout.log'),'a'),err=fs.openSync(path.join(directory,'worker.stderr.log'),'a');
const child=spawn(process.execPath,['--import','tsx',path.join(__dirname,'public-worker.ts')],{cwd:root,env:{...process.env,CAREERMATCH_SERVING_MODE:"local_preview",CAREERMATCH_LOCAL_WORKER:"local-preview-worker-v1"},detached:true,windowsHide:true,shell:false,stdio:['ignore',out,err]});
child.once('error',()=>{console.error('Metadata worker launch failed');process.exitCode=1;});
child.once('spawn',()=>{child.unref();console.log(JSON.stringify({worker_pid:child.pid,scope:'registered public metadata only'}));});
fs.closeSync(out);fs.closeSync(err);
