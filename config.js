'use strict';
const fs=require('node:fs');
const path=require('node:path');
module.exports=root=>{
  function read(rel){
    const file=path.join(root,rel);
    if(fs.realpathSync(file)!==file||!fs.lstatSync(file).isFile())throw Error('Chemin inattendu pour '+rel);
    return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  }
  const {domain,version}=read('.git/clients/activation.json');
  const port=read('systeme/interface/os-config.json').port??50000;
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(domain)||typeof domain!=='string'||
    !Number.isInteger(port)||port<1024||port>65535||
    version!==fs.readFileSync(path.join(__dirname,'VERSION'),'utf8').trim())
    throw Error('Vérifie l’activation de Clients.');
  return {domain,port,version};
};
