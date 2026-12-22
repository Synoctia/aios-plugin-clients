'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {check}=require('./registre');
const root=path.resolve(__dirname,'../..');
let origin;
const link=id=>origin+'/plugins/clients/?client='+encodeURIComponent(id);
async function api(url,data){
  const res=await fetch(origin+url,{redirect:'error',signal:AbortSignal.timeout(10000),
    ...(data?{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(data)}:{})});
  const result=await res.json();
  if(!res.ok||result.error)throw Error(result.error||'Registre indisponible.');
  return result;
}
async function main(run){
  check(fs.realpathSync(process.cwd())===root,'Lance cette commande à la racine de ton AIOS.');
  origin='http://127.0.0.1:'+require('./config')(root).port;
  check((await api('/api/health')).kit===path.join(root,'plugins/interface'),'Autre AIOS détecté.');
  let input;
  try{input=JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,''));}catch{throw Error('JSON invalide.');}
  return run(process.argv[2],process.argv[3],input);
}
function execute(run){
  main(run).then(data=>console.log(JSON.stringify(data,null,2))).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={api,link,execute};
