/* Identity decisions are separate from PID liveness: Windows can reuse PIDs. */
function sameEpoch(record,processInfo,toleranceMs=3000){
 const started=Date.parse(record?.started_at),created=Date.parse(processInfo?.created_at);
 return Number.isFinite(started)&&Number.isFinite(created)&&Math.abs(started-created)<=toleranceMs;
}
function startupLockState(record,processInfo,expectedScript){
 if(processInfo===undefined)return 'unknown'; // Inspection failed: preserve the lock.
 if(processInfo===null)return 'stale';
 const command=String(processInfo.command_line??'').toLowerCase();
 if(!command.includes(expectedScript.toLowerCase())||!sameEpoch(record,processInfo,60000))return 'stale';
 return 'active';
}
module.exports={sameEpoch,startupLockState};
