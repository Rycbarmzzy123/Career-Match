/* Start/reuse this project's verified loopback build and guarded worker. No HTTP probes or automatic restart. */
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');
const {sameEpoch,startupLockState}=require('./preview-process-identity.cjs');

const root = path.resolve(__dirname, '..');
const buildOption = process.argv.indexOf('--build-directory');
const successfulPath = path.join(root, '.local-preview', 'last-successful-build.json');
const successful = (() => { try { return JSON.parse(fs.readFileSync(successfulPath, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } })();
const buildDirectory = buildOption >= 0 ? process.argv[buildOption + 1] : successful?.build_directory;
const nextBin = path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
const runtimeDirectory = path.join(root, '.local-preview');
const recordPath = path.join(runtimeDirectory, 'runtime.json');
const lockPath = path.join(runtimeDirectory, 'starting.json');
const address = '127.0.0.1';
const port = 3003;
const url = `http://${address}:${port}/en/heatmap`;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const alive = pid => {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
};
const readJSON = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
const identities=new Map();
function inspectProcess(pid){
  if(!alive(pid))return null;
  if(identities.has(pid))return identities.get(pid);
  try{
    const command='[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); '+
      `$item=Get-CimInstance Win32_Process -Filter "ProcessId=${pid}"; if($item){[pscustomobject]@{command_line=$item.CommandLine;created_at=$item.CreationDate.ToUniversalTime().ToString('o')} | ConvertTo-Json -Compress}`;
    const output=execFileSync('powershell.exe',['-NoProfile','-Command',command],{windowsHide:true,timeout:5000,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
    const result=output?JSON.parse(output):null;identities.set(pid,result);return result;
  }catch{return undefined;}
}
function report(value) {
  if (process.argv.includes('--json')) console.log(JSON.stringify(value));
  else console.log((value.status === 'started' ? 'CareerMatch local page service is ready.' : 'CareerMatch local page service is already running.') + (value.worker_launch_requested===false ? ' Job updates could not start; page error states remain available.' : ' Job data is subject to permission and freshness checks.'));
}
function sameServer(record, buildID) {
  if (!record || record.root !== root || record.build_id !== buildID || !alive(record.pid)) return false;
  try {
    // A live PID alone is insufficient: Windows can reuse a stopped process's PID.
    const info=inspectProcess(record.pid),identity=info?.command_line??'';
    return sameEpoch(record,info)&&identity.toLowerCase().includes(nextBin.toLowerCase()) && /\bstart\b/.test(identity) && /--hostname\s+127\.0\.0\.1\b/.test(identity) && /--port\s+3003\b/.test(identity);
  } catch { return false; }
}
function reachable() {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: address, port });
    let finished = false;
    const finish = value => { if (!finished) { finished = true; socket.destroy(); resolve(value); } };
    socket.setTimeout(1000);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function main() {
  if(successful?.permission_profile==='LICENSED-local'){await require('./start-licensed-local.cjs').startLicensedLocal();return;}
  if (!buildDirectory || !/^\.next(?:-[a-zA-Z0-9-]+)?$/.test(buildDirectory)) throw new Error('No verified current private-preview build is registered. Complete the production build and type checks before starting; no permissive fallback is selected.');
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw new Error('Use Node.js 22.13 or newer (the bundled Node.js 24 is recommended).');
  const buildFile = path.join(root, buildDirectory, 'BUILD_ID');
  if (!fs.existsSync(nextBin) || !fs.existsSync(buildFile)) throw new Error('The saved CareerMatch build is missing. Do not run a development server as a substitute; rebuild this project first.');
  const buildID = fs.readFileSync(buildFile, 'utf8').trim();
  if (!successful || successful.permission_profile !== 'LEG009-private' || successful.build_directory !== buildDirectory || successful.build_id !== buildID) throw new Error('This build is not the verified current LEG009 private preview. No fallback was started.');
  function ensureWorker() { try { execFileSync(process.execPath,[path.join(__dirname,'start-public-worker.cjs')],{cwd:root,windowsHide:true,timeout:10000,stdio:['ignore','pipe','pipe']}); return true; } catch { return false; } }
  fs.mkdirSync(runtimeDirectory, { recursive: true });
  let lock;
  try { lock = fs.openSync(lockPath, 'wx'); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const previous = readJSON(lockPath);
    const lockAge = Date.now() - fs.statSync(lockPath).mtimeMs;
    const state=previous?startupLockState(previous,inspectProcess(previous.pid),__filename):null;
    if ((!previous && lockAge < 60000) || state==='active'||state==='unknown') throw new Error('Another launcher may be starting CareerMatch, or its identity could not be checked. Wait a few seconds and try again; no process was stopped.');
    fs.unlinkSync(lockPath);
    lock = fs.openSync(lockPath, 'wx');
  }
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, root, script:__filename, started_at: new Date().toISOString() }));
  fs.closeSync(lock);
  try {
    if (await reachable()) {
      const previous = readJSON(recordPath);
      if (!sameServer(previous, buildID)) {
        throw new Error('Port 3003 is already in use but cannot be tied to this launcher/build. No process was replaced.');
      }
      const workerLaunch=ensureWorker(); report({ status: 'already_listening', pid: previous.pid, url, build_id: buildID, worker_launch_requested:workerLaunch, http_verified: false });
      return;
    }
    const run = new Date().toISOString().replace(/[:.]/g, '-') + '-' + process.pid;
    const outputPath = path.join(runtimeDirectory, run + '.stdout.log');
    const errorPath = path.join(runtimeDirectory, run + '.stderr.log');
    const output = fs.openSync(outputPath, 'a');
    const errors = fs.openSync(errorPath, 'a');
    let child;
    try {
      child = spawn(process.execPath, [nextBin, 'start', '--hostname', address, '--port', String(port)], {
        cwd: root,
        env: { ...process.env, CAREERMATCH_BUILD_DIR: buildDirectory, NODE_ENV: 'production', CAREERMATCH_SERVING_MODE:'local_preview', CAREERMATCH_LOCAL_LAUNCH:'loopback-v1', CAREERMATCH_FEED_MODE:'legacy_private' },
        detached: true,
        windowsHide: true,
        stdio: ['ignore', output, errors],
        shell: false,
      });
      await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      child.unref();
    } finally { fs.closeSync(output); fs.closeSync(errors); }
    const started = Date.now();
    while (Date.now() - started < 20000) {
      const startup = fs.readFileSync(outputPath, 'utf8');
      if (!alive(child.pid)) throw new Error(`CareerMatch stopped during startup. See ${errorPath}`);
      if (/Ready in\s/.test(startup) && await reachable()) {
        const record = { root, pid: child.pid, node: process.execPath, node_version: process.version, build_directory: buildDirectory,
          build_id: buildID, address, port, url, started_at: new Date(started).toISOString(), stdout: outputPath, stderr: errorPath,
          lifecycle: 'detached local process; no login task, schedule or automatic restart', http_verified: false };
        fs.writeFileSync(recordPath, JSON.stringify(record, null, 2) + '\n');
        const workerLaunch=ensureWorker(); report({ status: 'started', ...record, worker_launch_requested:workerLaunch });
        return;
      }
      await delay(200);
    }
    throw new Error(`Startup was not confirmed within 20 seconds. No other process was stopped. Check ${outputPath} and ${errorPath} before retrying.`);
  } finally { fs.unlinkSync(lockPath); }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
