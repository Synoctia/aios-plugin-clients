'use strict';
const repository=require('./fiches');
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date());
const steps=['Premier contact','Besoin identifié','Devis à préparer','Devis envoyé','Devis accepté','Sans suite'];
const closed=s=>['Devis accepté','Sans suite'].includes(s);
const cash=n=>Number.isSafeInteger(n)&&n>=0&&n<=99999999999;
const line=(v,len)=>text(v,len)&&v===v.trim()&&!/[\r\n]/.test(v);
const pdf=v=>line(v,512)&&(!v||/^(domaines|outbox|projets)\/.+\.pdf$/i.test(v)&&!v.includes('\\')&&!v.split('/').some(k=>!k||k.startsWith('.')));
const {isDeepStrictEqual:same}=require('node:util');
const check=(ok,message='Fiche ou sauvegarde invalide.',status=422)=>{
  if(!ok)throw Object.assign(Error(message),{status,client:true});
};
const normal=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/œ/g,'oe').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const text=(s,n)=>typeof s==='string'&&s.length<=n&&!s.includes('\0');
const iso=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const slug=s=>text(s,180)&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
const validId=s=>text(s,64)&&/^(demo-[0-4]|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.test(s);
const array=a=>Array.isArray(a);
const LIMIT=900000;
const own=(o,keys)=>o&&typeof o==='object'&&!array(o)&&Object.keys(o).every(k=>keys.includes(k));
function row(c){
  check(own(c,['id','rev','name','person','phone','email','stage','date','action','amount','archived','events','projects','created','updated','folder','notes','quote','subject','pdf','past','bills']));
  check(validId(c.id)&&Number.isSafeInteger(c.rev)&&c.rev>=0&&typeof c.archived==='boolean');
  for(const [k,n] of Object.entries({name:100,person:100,email:200,phone:40,action:250}))
    check(text(c[k],n)&&c[k]===c[k].trim()&&!/[\r\n]/.test(c[k]));
  check(c.name&&(!c.email||/^[^\s@]+@[^\s@]+$/.test(c.email)));
  if(c.stage==='Besoin précisé')c.stage='Besoin identifié';
  if(c.stage==='Accepté')c.stage='Devis accepté';
  check(steps.includes(c.stage),'Étape commerciale inconnue.');
  c.subject??='';c.quote??='';c.pdf??='';c.past??=[];c.bills??=[];c.notes??='';
  check(line(c.subject,160)&&line(c.quote,80)&&pdf(c.pdf)&&text(c.notes,100000));
  check(!c.folder||slug(c.folder));
  check(array(c.past)&&c.past.every(a=>own(a,['subject','quote','pdf','when','amount','stage'])&&
    line(a.subject,160)&&line(a.quote,80)&&pdf(a.pdf)&&iso(a.when)&&closed(a.stage)&&(a.amount===null||cash(a.amount))));
  check(array(c.bills));
  const refs=new Set();
  for(const b of c.bills){
    check(own(b,['ref','sent','total','paid','due','reminder','deal','pdf'])&&typeof b.sent==='boolean'&&
      line(b.deal,250)&&line(b.ref,80)&&cash(b.total)&&b.total>0&&cash(b.paid)&&b.paid<=b.total&&pdf(b.pdf),
      'Vérifie le montant et le paiement de chaque facture.');
    check(b.sent?!!b.ref:!b.paid&&!b.due&&!b.reminder,'Une facture envoyée doit avoir une référence.');
    check((!b.due||iso(b.due))&&(!b.reminder||iso(b.reminder)&&b.paid<b.total&&(!b.due||b.reminder>b.due)),
      'Le rappel doit suivre l’échéance et concerner une facture impayée.');
    check(!b.ref||!refs.has(b.ref.toLowerCase()),'Référence de facture déjà utilisée.');
    refs.add(b.ref.toLowerCase());
  }
  check(c.amount===null||Number.isSafeInteger(c.amount)&&c.amount>=0&&c.amount<=99999999999);
  check(c.date===''||iso(c.date)&&c.date>='1900-01-01'&&c.action);
  check(!closed(c.stage)||!c.action&&!c.date);
  check(array(c.events)&&c.events.length>0&&c.events.every(e=>own(e,['when','note','text'])&&
    iso(e.when)&&text(e.text,50000)&&e.text&&(e.note===undefined||text(e.note,1500))));
  for(const e of c.events){
    e.note??='';
    check(!e.note||e.text===e.note||e.text.startsWith(e.note+'\n'));
  }
  c.created??=c.events.at(-1).when;
  c.updated??=c.events[0].when;
  check(iso(c.created)&&iso(c.updated));
  if(c.projects===undefined)c.projects=[];
  check(array(c.projects)&&c.projects.every(p=>own(p,['slug','title','stamp'])&&slug(p.slug)&&
    text(p.title,500)&&p.title&&(p.stamp===undefined||text(p.stamp,150))));
  for(const p of c.projects)p.stamp??='';
  return c;
}
function similar(rows,c){
  return rows.find(r=>r.id!==c.id&&((normal(c.name)&&normal(c.name)===normal(r.name))||
    (c.email&&r.email.toLowerCase()===c.email.toLowerCase())));
}
function validate(rows){
  check(array(rows));
  const ids=new Set(),projects=new Set();
  for(const c of rows){
    row(c);
    check(c.rev>0&&!ids.has(c.id));
    ids.add(c.id);
    for(const p of c.projects){
      check(!projects.has(p.slug),'Ce projet est déjà associé à un client.',409);
      projects.add(p.slug);
    }
  }
  check(Buffer.byteLength(JSON.stringify(rows))<=LIMIT,'Limite de stockage de Clients atteinte. Sauvegarde le registre avant de continuer.',413);
}
function store(root,seed=()=>[],domain='clients'){
  const files=repository(root,check,validate,normal,domain);
  function list(){
    const {base,epoch,rows}=files.load();
    return {base,epoch,rows,undo:files.canUndo()};
  }
  function restore(q){
    const before=files.load();
    check(q.base===before.base,'Le registre a changé. Rouvre la sauvegarde.',409);
    const backup=q.previous===true?{format:'clients-v2',rows:files.previous()}:q.backup;
    check(['clients-v1','clients-v2'].includes(backup?.format)&&array(backup.rows)&&
      (backup.rows.length>0||q.previous===true),'Sélectionne une sauvegarde JSON de Clients.');
    validate(backup.rows);
    if(!q.confirm)return {count:backup.rows.length,archives:backup.rows.filter(c=>c.archived).length};
    check(q.confirm===true);
    files.save(before,backup.rows,true);
    return {ok:true};
  }
  async function commit(q,verify){
    const c=row(q.item),state=files.load(),old=state.rows.find(r=>r.id===c.id);
    check(q.epoch===state.epoch&&(old?.rev??0)===c.rev,'Cette fiche a été modifiée dans un autre onglet ou restaurée. Ferme-la et rouvre-la.',409);
    if(old){
      check(old.created===c.created&&old.folder===c.folder&&old.notes===c.notes,'Fiche modifiée hors du formulaire.',409);
      check(same(c.past.slice(0,old.past.length),old.past)&&c.past.length<=old.past.length+1,'Historique des affaires modifié.');
      if(c.past.length>old.past.length){
        const {subject,amount,stage,quote,pdf}=old;
        check(closed(stage)&&same(c.past.at(-1),{subject,stage,amount,quote,pdf,when:c.past.at(-1).when}),'Enregistre la fin de l’affaire avant d’en démarrer une autre.');
      }
      check(c.bills.length>=old.bills.length,'Une facture existante doit être conservée.');
      check(c.events.length===old.events.length+1&&same(c.events.slice(1),old.events),
        'Historique modifié. Rouvre la fiche.',409);
      if(old.archived||c.archived){
        check(c.archived!==old.archived&&Object.keys(old).every(k=>['archived','events'].includes(k)||
          same(old[k],c[k])),'Restaure cette fiche avant de la modifier.');
      }
    }else check(!c.archived&&c.events.length===1);
    const duplicate=similar(state.rows,c);
    if(duplicate&&(!old||c.name!==old.name||c.email!==old.email)&&q.duplicate!==duplicate.id+':'+duplicate.rev)
      return {duplicate:duplicate.id+':'+duplicate.rev,name:duplicate.name,archived:duplicate.archived};
    await verify(old?.projects||[],c.projects);
    c.updated=today();
    c.rev++;
    files.save(state,[...state.rows.filter(r=>r.id!==c.id),c]);
    return {ok:true};
  }
  return {list,restore,commit,init:()=>files.init(seed)};
}
module.exports={store,check,slug,validId,row,similar,pdf};
