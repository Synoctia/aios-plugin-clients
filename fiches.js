'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {isDeepStrictEqual:same}=require('node:util');
const {render,parse}=require('./markdown');
const digest=s=>createHash('sha256').update(s).digest('hex');
const exists=f=>fs.lstatSync(f,{throwIfNoEntry:false});
function repository(root,check,validate,normal,domain='clients'){
  const dir=path.join(root,'domaines',domain),meta=path.join(root,'.git','clients');
  const undo=path.join(meta,'avant-restauration.json'),marker=path.join(meta,'version-md');
  const pending=path.join(meta,'ecriture-en-cours.json');
  function folder(d){
    if(!exists(d))fs.mkdirSync(d,{mode:0o700});
    check(exists(d).isDirectory()&&fs.realpathSync(d)===d,'Dossier de stockage invalide.',503);
  }
  function guard(){
    for(const d of [path.dirname(meta),meta,path.dirname(dir),dir])folder(d);
    check(!exists(pending),'Écriture interrompue. Vérifie la sauvegarde ecriture-en-cours.json avant de reprendre.',503);
  }
  function read(file){
    const st=exists(file);
    check(st?.isFile()&&st.nlink===1&&st.size<8000000&&fs.realpathSync(file)===file,'Fichier invalide · '+path.basename(file),503);
    return fs.readFileSync(file,'utf8');
  }
  function put(file,raw){
    const temp=path.join(path.dirname(file),'.'+randomUUID()+'.tmp');
    fs.writeFileSync(temp,raw,{flag:'wx',mode:0o600,flush:true});
    fs.renameSync(temp,file);
  }
  function load(){
    guard();
    const rows=[],files=new Map();
    const token=exists(marker)?read(marker):'initial';
    for(const name of fs.readdirSync(dir).sort()){
      if(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name))continue;
      const d=path.join(dir,name),target=path.join(d,name+'.md');
      check(!exists(d)?.isSymbolicLink(),'Lien de dossier invalide · '+name,503);
      if(!exists(d)?.isDirectory()||!exists(target))continue;
      const raw=read(target);
      if(!/^type: client\s*$/m.test(raw.split(/\r?\n---\r?\n/)[0])&&!/^client_id:/m.test(raw))continue;
      try{
        const c=parse(raw,domain);
        c.folder=name;
        rows.push(c);
        files.set(c.id,{target,raw});
      }catch{check(false,'Fiche à vérifier · '+name+'.md. Conserve les champs et tableaux du modèle. Utilise « Notes libres » pour le texte libre.',409);}
    }
    validate(rows);
    const epoch=digest(JSON.stringify([token,...[...files.values()].map(f=>[f.target,digest(f.raw)])]));
    return {base:epoch,epoch,rows,files};
  }
  function index(){
    if(!exists(path.join(root,'systeme/scripts/index.py')))return;
    execFileSync(process.platform==='win32'?'python.exe':'python3',['-E','-s','-X','utf8','-B','systeme/scripts/index.py'],{cwd:root,windowsHide:true,timeout:10000,stdio:'pipe'});
  }
  function save(before,rows,replace=false,initial=false){
    validate(rows);
    const actual=load();
    check(actual.base===before.base,'Le registre a changé. Relis les fiches avant de continuer.',409);
    const targets=new Map(), reserved=new Set();
    for(const c of rows){
      const old=actual.files.get(c.id);
      let base=normal(c.name).replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,68).replace(/-$/,'')||'contact';
      if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base))base='client-'+base;
      let name=old?path.basename(path.dirname(old.target)):c.folder||base;
      // Un retour arrière retrouve le dossier d’origine, y compris les documents restés à côté.
      const reusable=replace&&c.folder&&exists(path.join(dir,name))?.isDirectory()&&!exists(path.join(dir,name,name+'.md'));
      if(!old&&!reusable)for(let n=2;exists(path.join(dir,name))||reserved.has(name);n++)name=base+'-'+n;
      check(!reserved.has(name),'Deux fiches visent le même dossier.',409);
      reserved.add(name);
      check(!/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name),'Nom de dossier réservé sous Windows. Précise le nom du client.');
      const file=path.join(dir,name,name+'.md');
      const raw=render(c,domain);
      const {folder:ignored,...expected}=c;
      check(same(parse(raw,domain),expected),'Le format de cette fiche ne permet pas une relecture fidèle.');
      if(!old||raw!==old.raw.replaceAll('\r\n','\n'))targets.set(file,{original:old?.raw??null,raw});
    }
    for(const [id,f] of actual.files)if(!rows.some(c=>c.id===id))targets.set(f.target,{original:f.raw,raw:null});
    const oldToken=exists(marker)?read(marker):null;
    const prevUndo=exists(undo)?read(undo):null;
    if(replace)targets.set(undo,{original:prevUndo,raw:JSON.stringify({rows:actual.rows})});
    if(replace||initial)targets.set(marker,{original:oldToken,raw:randomUUID()});
    const changed=[];
    fs.writeFileSync(pending,JSON.stringify([...targets]),{flag:'wx',mode:0o600,flush:true});
    try{
      for(const [file,{original,raw}] of targets){
        folder(path.dirname(file));
        check(original===null?!exists(file):read(file)===original,'Fiche modifiée pendant l’enregistrement.',409);
        if(raw===null)fs.renameSync(file,path.join(meta,'retrait-'+randomUUID()+'.md'));
        else put(file,raw);
        changed.push([file,original]);
      }
      index();
    }catch(e){
      for(const [file,original] of changed.reverse()){
        if(original!==null)put(file,original);
        else fs.renameSync(file,path.join(meta,'repli-'+randomUUID()+'.tmp'));
      }
      fs.unlinkSync(pending);
      index();
      throw e;
    }
    fs.unlinkSync(pending);
  }
  function init(seed){
    const state=load();
    if(exists(marker)||state.rows.length)return {ok:true};
    const legacy=path.join(meta,'registre.json');
    const rows=exists(legacy)?JSON.parse(read(legacy)).rows:seed();
    save(state,rows,false,true);
    return {ok:true};
  }
  return {load,save,init,previous:()=>JSON.parse(read(undo)).rows,canUndo:()=>!!exists(undo)};
}
module.exports=repository;
