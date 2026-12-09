/* [SYNTHETIC] startup-lock fixture; no HTTP/browser/source requests. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),lock=path.join(root,'.local-preview','starting.json');
const marker=`synthetic-unrelated-process-${process.pid}`;
let owned=false;
try{
 const fd=fs.openSync(lock,'wx');owned=true;
 fs.writeFileSync(fd,JSON.stringify({pid:process.pid,started_at:new Date().toISOString(),fixture:marker}));fs.closeSync(fd);
 // This live process is the test runner, not the real preview launcher.
 const result=spawnSync(process.execPath,[path.join(__dirname,'start-local-preview.cjs'),'--json'],{cwd:root,windowsHide:true,encoding:'utf8',timeout:30000});
 console.log(JSON.stringify({fixture:'[SYNTHETIC] residual lock points at unrelated live process',status:result.status,stdout:result.stdout.trim(),stderr:result.stderr.trim()}));
 assert.equal(result.status,0,'An unrelated live process must not block a fresh launch forever');
 assert.equal(JSON.parse(result.stdout).status,'already_listening');
}finally{
 if(owned&&fs.existsSync(lock)){const current=JSON.parse(fs.readFileSync(lock,'utf8'));if(current.fixture===marker)fs.unlinkSync(lock);}
}
