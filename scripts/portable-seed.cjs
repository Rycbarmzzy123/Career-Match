'use strict';
const fs=require('node:fs'),path=require('node:path');
function seed(root){const source=path.join(root,'data/seed-public-jobs'),target=path.resolve(root,process.env.CAREERMATCH_PUBLIC_FEED_STORE||'.runtime/public-jobs');fs.mkdirSync(target,{recursive:true});if(fs.existsSync(source))for(const name of fs.readdirSync(source)){if(!/^[a-f0-9]{64}\.json$/.test(name))continue;const file=path.join(target,name);if(!fs.existsSync(file))fs.copyFileSync(path.join(source,name),file);}return target;}
module.exports={seed};
