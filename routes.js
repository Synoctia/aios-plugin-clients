'use strict';
const fs=require('node:fs');
const path=require('node:path');
// L’Interface recharge routes.js lors d’un changement du plugin.
for(const id of ['./registre','./fiches','./markdown'])delete require.cache[require.resolve(id)];
const {store,check,slug,validId,pdf}=require('./registre');
const config=require('./config');

function stamp(root,id){
  check(slug(id));
  const file=path.join(root,'projets',id+'.md');
  const st=fs.lstatSync(file,{bigint:true,throwIfNoEntry:false});
  if(!st?.isFile()||st.nlink!==1n||fs.realpathSync(file)!==file)return '';
  // Une fiche remplacée, même de nom identique, doit être reconnue par l’utilisateur.
  return [st.dev,st.ino,st.birthtimeNs].join(':');
}
function routes(ctx){
  const root=ctx.racine;
  check(ctx.dossier===__dirname&&path.join(root,'plugins','clients')===__dirname,'Instance incorrecte.');
  const {port,domain,version}=config(root);
  const db=store(root,undefined,domain);
  function handler(method,action){
    return async(q,{req})=>{
      const h=req.headers;
      check(req.method===method&&req.socket.localPort===port&&['127.0.0.1:'+port,'localhost:'+port].includes(h.host)&&
        (method==='GET'||h.origin==='http://'+h.host&&/^application\/json\b/i.test(h['content-type']||'')),
        'Requête locale requise.',403);
      try{return await action(q,req);}
      catch(e){
        if(e.client)throw e;
        throw Object.assign(Error('Opération impossible. Vérifie le registre local de Clients.'),{status:503});
      }
    };
  }
  async function project(id,req){
    check(slug(id));
    const dossier=path.join(root,'plugins','projet-plus');
    let p;
    try{
      const api=require(path.join(dossier,'routes.js'))({...ctx,dossier});
      p=await api.get.lire({slug:id},{req:{method:'GET',socket:req.socket,headers:req.headers}});
    }catch{check(false,'Projet indisponible. Vérifie Projets+ et rouvre la fiche.',409);}
    check(p.slug===id&&p.archive===false&&p.verrouille===false&&p.edition?.hash,
      'Seul un projet modifiable et non archivé peut être lié ou dissocié.',409);
    return p;
  }
  function verify(req){
    return async(old,links)=>{
      for(const id of new Set([...old,...links].map(p=>p.slug))){
        const before=old.find(p=>p.slug===id),after=links.find(p=>p.slug===id);
        if(before&&after&&before.title===after.title&&before.stamp===after.stamp)continue;
        if(!after&&!stamp(root,id))continue; // Retrait explicite d’une référence disparue.
        const current=await project(id,req);
        if(after)check(after.title===current.titre&&after.stamp&&after.stamp===stamp(root,id),
          'La fiche projet a changé. Vérifie le lien avant de le confirmer.',409);
      }
    };
  }
  function summary(){
    const state=db.list();
    return {domain,epoch:state.epoch,clients:state.rows.map(c=>({id:c.id,name:c.name,contact:c.person||c.email||c.phone,rev:c.rev,archived:c.archived,
      projects:c.projects.map(p=>({slug:p.slug,valid:!!p.stamp&&p.stamp===stamp(root,p.slug),title:p.title}))}))};
  }
  async function link(q,req){
    check(validId(q.id)&&slug(q.slug));
    const c=db.list().rows.find(row=>row.id===q.id);
    check(c&&!c.archived&&c.rev===q.rev,'Le client a changé. Associe le projet existant depuis Clients.',409);
    const p=await project(q.slug,req);
    check(q.hash===undefined||q.hash===p.edition.hash,
      'Projet modifié depuis sa création. Vérifie la fiche avant de la lier.',409);
    c.projects.push({slug:q.slug,title:p.titre,stamp:stamp(root,q.slug)});
    const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date());
    c.events.unshift({when:date,text:'Projet lié · '+p.titre});
    return db.commit({item:c,epoch:q.epoch},verify(req));
  }
  const get=Object.create(null),post=Object.create(null);
  get['']=handler('GET',()=>({...db.list(),version}));
  get.resume=handler('GET',summary);
  get.pdfs=handler('GET',()=>{
    const {files,error}=ctx.outils.fichiers();
    check(!error&&Array.isArray(files),'Liste des PDF indisponible.',503);
    return {paths:files.map(f=>f.p).filter(p=>p&&pdf(p)).sort()};
  });
  get.reperes=handler('GET',()=>{
    const ids=fs.readdirSync(path.join(root,'projets')).filter(f=>f.endsWith('.md')).map(f=>f.slice(0,-3)).filter(slug);
    return Object.fromEntries(ids.map(id=>[id,stamp(root,id)]));
  });
  post.enregistrer=handler('POST',(q,req)=>db.commit(q,verify(req)));
  post.lier=handler('POST',link);
  post.restaurer=handler('POST',q=>db.restore(q));
  return {get,post};
}
module.exports=routes;
