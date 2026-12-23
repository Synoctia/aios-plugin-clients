'use strict';
// node --test tests/clients-registre.test.js
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const src=path.resolve(__dirname,'..');
const {store}=require(path.join(src,'registre'));
const examples=require('./exemples');
const cli=require(path.join(src,'skills/creer-client/scripts/client'));
const ok=async()=>{};
function setup(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clients-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'.git'));
  const db=store(root,examples);
  db.init();
  return {db,root};
}
test('aperçu, doublons, consentement lié aux données et relecture',async t=>{
  const {db}=setup(t);
  const api=async(url,q)=>url==='/local/clients'?db.list():db.commit(q,ok);
  const input={nom:'Maquette fictive',montant:'1 280,99',note:'Échange au salon'};
  const a=await cli('apercu',null,input,api);
  assert.equal(a.fiche.montant,1280.99);
  assert.equal(db.list().rows.length,5);
  await assert.rejects(cli('creer',a.empreinte,{...input,nom:'Autre nom'},api));
  await assert.rejects(cli('apercu',null,{nom:'',date:'2027-02-29'},api));
  await assert.rejects(cli('apercu',null,{nom:'Essai',date:'2027-02-29',action:'Essai'},api));
  assert.equal(db.list().rows.length,5);
  assert.equal((await cli('creer',a.empreinte,input,api)).nom,input.nom);
  assert.equal((await cli('creer',a.empreinte,input,api)).doublon,input.nom);
  assert.equal(db.list().rows.length,6);
});
test('conflit de révision, restauration et conservation après retrait du code',async t=>{
  const {db,root}=setup(t);
  const first=db.list();
  const copy={format:'clients-v1',rows:first.rows};
  const item=structuredClone(first.rows[1]);
  item.phone='0000000001';
  item.events.unshift({when:'2026-12-22',text:'Fiche modifiée'});
  const data={item,epoch:first.epoch};
  await db.commit(structuredClone(data),ok);
  await assert.rejects(db.commit(structuredClone(data),ok),/autre onglet/);
  assert.throws(()=>db.restore({base:first.base,backup:copy,confirm:true}),/changé/);
  const latest=db.list();
  const bad=structuredClone(copy);
  bad.rows[0].projects=[{slug:'../invalide',title:'Test'}];
  assert.throws(()=>db.restore({base:latest.base,backup:bad,confirm:true}));
  assert.deepEqual(db.list(),latest);
  db.restore({base:latest.base,backup:copy,confirm:true});
  await assert.rejects(db.commit(data,ok),/autre onglet/);
  const reopened=store(root,()=>{throw Error('Initialisation inattendue');});
  assert.deepEqual(reopened.list().rows,first.rows);
  reopened.restore({base:reopened.list().base,previous:true,confirm:true});
  assert.deepEqual(reopened.list().rows,latest.rows);
});
test('une écriture concurrente pendant le contrôle du lien ne peut pas écraser la précédente',async t=>{
  const {db}=setup(t);
  const state=db.list();
  function change(index){
    const item=state.rows[index];
    item.events.unshift({when:'2026-12-22',text:'Note'});
    return {item,epoch:state.epoch};
  }
  await assert.rejects(db.commit(change(1),()=>db.commit(change(0),ok)),/changé/);
  assert.equal(db.list().rows.find(r=>r.id==='demo-0').rev,2);
  assert.equal(db.list().rows.find(r=>r.id==='demo-1').rev,1);
});
test('fichier invalide ou lien physique refusé avant écriture',t=>{
  const {db,root}=setup(t);
  const target=path.join(root,'domaines/clients/client-fictif-alpha/client-fictif-alpha.md');
  fs.renameSync(target,target+'.ref');
  fs.linkSync(target+'.ref',target);
  assert.throws(()=>db.list(),/invalide/);
});

test('migration unique, registre v1 hors service, édition Markdown et historique lisible',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'clients-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const legacy=path.join(root,'.git/clients/registre.json');
  fs.mkdirSync(path.dirname(legacy),{recursive:true});
  fs.writeFileSync(legacy,JSON.stringify({rows:examples()}));
  const db=store(root,()=>{throw Error('seed');});
  db.init();
  const first=db.list();
  assert.equal(first.rows.length,5);
  assert.equal(first.rows.find(c=>c.id==='demo-3').stage,'Devis accepté');
  fs.writeFileSync(legacy,'ancien registre inutilisable');
  db.init();
  assert.deepEqual(db.list(),first);
  const target=path.join(root,'domaines/clients/client-fictif-alpha/client-fictif-alpha.md');
  fs.appendFileSync(target,'\n## Note de test\nRendez-vous à reconfirmer.\n');
  const item=first.rows.find(c=>c.id==='demo-0');
  item.events.unshift({when:'2026-12-22',text:'Renommage'});
  await assert.rejects(db.commit({item,epoch:first.epoch},ok),/autre onglet/);
  const again=db.list(), c=again.rows.find(c=>c.id===item.id);
  c.name='Nouvelle enseigne';
  c.events.unshift({when:'2026-12-22',text:'A | B\n<div>& "hello"\nChangement',note:'A | B\n<div>& "hello"'});
  await db.commit({item:c,epoch:again.epoch},ok);
  assert.equal(db.list().rows.find(r=>r.id===item.id).events[0].note,c.events[0].note);
  assert.match(fs.readFileSync(target,'utf8'),/Rendez-vous à reconfirmer/);
  fs.appendFileSync(target,'fin');
  fs.writeFileSync(target,fs.readFileSync(target,'utf8').replace('contact:','champ_inconnu:'));
  assert.throws(()=>db.list(),/vérifier/);
});
test('reprise v1 et retour arrière fidèle avec factures, historique, chemins et liens',async t=>{
  const {db}=setup(t);
  const state=db.list(), item=state.rows[0];
  item.bills=[{deal:'Site | printemps',sent:true,total:150030,paid:95025,ref:'F1',due:'2026-12-23',reminder:'2026-12-25',pdf:'domaines/clients/avis.pdf'}];
  item.projects=[{slug:'site',title:'Site | Exemple',stamp:'1:2:3'}];
  item.events.unshift({when:'2026-12-22',text:'Ajout facture'});
  await db.commit({item,epoch:state.epoch},ok);
  const current=db.list();
  const backup={format:'clients-v1',rows:examples().slice(1)};
  db.restore({base:current.base,backup,confirm:true});
  assert.equal(db.list().rows.length,4);
  db.restore({base:db.list().base,previous:true,confirm:true});
  assert.deepEqual(db.list().rows,current.rows);
});
test('facture incohérente, double référence, chemin et montants invalides refusés sans écriture',t=>{
  const {db}=setup(t);
  const {rows,base}=db.list();
  const standard={deal:'Site',sent:true,total:100,paid:25,ref:'F1',due:'2026-12-23',reminder:'',pdf:''};
  for(const delta of [{total:0},{paid:101},{paid:-1},{ref:''},{pdf:'domaines/../hors.pdf'},{sent:false},{due:'2026-02-29'},{reminder:'2026-12-21'}]){
    const backup={format:'clients-v2',rows:structuredClone(rows)};
    backup.rows[0].bills=[{...standard,...delta}];
    assert.throws(()=>db.restore({base,backup,confirm:true}));
  }
  const backup={format:'clients-v2',rows:structuredClone(rows)};
  backup.rows[0].bills=[standard,{...standard,ref:'f1'}];
  assert.throws(()=>db.restore({base,backup,confirm:true}),/déjà utilisée/);
  assert.deepEqual(db.list().rows,rows);
});
test('une panne durant la restauration multi-fiches restitue la version précédente',t=>{
  const {db}=setup(t);
  const before=db.list(),backup={format:'clients-v2',rows:structuredClone(before.rows)};
  backup.rows.forEach(c=>c.phone='0000000002');
  const rename=fs.renameSync;
  let once=true;
  try{
    fs.renameSync=(a,b)=>{
      if(once&&b.endsWith('client-fictif-delta.md')){once=false;throw Error('Panne simulée');}
      return rename(a,b);
    };
    assert.throws(()=>db.restore({base:before.base,backup,confirm:true}),/Panne simulée/);
  }finally{fs.renameSync=rename;}
  assert.deepEqual(db.list(),before);
});

const follow=require(path.join(src,'skills/suivi-client/scripts/suivi'));
function suivi(t){
  const {db}=setup(t);
  const {base,rows}=db.list();
  const c=rows.find(r=>r.id==='demo-3');
  const bill={deal:'Conseil',sent:true,total:120000,paid:30000,ref:'TEST-002',due:'2026-01-05',reminder:'2026-01-11',pdf:''};
  c.bills=[bill,{...bill,ref:'TEST-001',paid:120000,reminder:''},
    {...bill,ref:'',paid:0,sent:false,reminder:'',due:''}];
  c.notes='Conserver mes notes.\n';
  c.projects=[{slug:'suivi',title:'Suivi',stamp:'repère'}];
  rows.find(r=>r.id==='demo-4').archived=true;
  db.restore({base,backup:{format:'clients-v2',rows},confirm:true});
  const api=async(url,q)=>url==='/local/clients'?db.list():db.commit(q,ok);
  const call=(cmd,input,hash)=>follow(cmd,hash,input,api);
  return {db,call,client:id=>db.list().rows.find(r=>r.id===id)};
}
test('suivi en lecture seule, recherche, devis et période de relance',async t=>{
  const {db,call}=suivi(t),before=db.list();
  const read=async q=>(await call('lire',q)).resultats;
  assert.equal((await read({recherche:'cedre'}))[0].nom,'Client fictif Cèdre');
  assert.equal((await read({recherche:'TEST-002'}))[0].factures[0].solde,'900.00');
  assert.equal((await read({vue:'devis'})).length,3);
  assert.equal((await read({vue:'relances',recherche:'Delta',au:'2026-01-10'})).length,0);
  const due=await read({vue:'relances',recherche:'Delta',du:'2026-01-11',au:'2026-01-11'});
  assert.deepEqual(due.map(r=>r.reference),['TEST-002']);
  assert.equal((await read({recherche:'Écho'}))[0].archive,true);
  await assert.rejects(read({vue:'relances',au:'2026-02-29'}));
  await assert.rejects(call('apercu',{id:'demo-4',note:'Essai'}));
  assert.deepEqual(db.list(),before);
});
test('suivi du devis, suppression annoncée des rappels, conservation de l’historique',async t=>{
  const {call,client}=suivi(t),id='demo-0',before=client(id);
  const q={id,etape:'Devis accepté',note:'Accord reçu | par téléphone.',montant:'1800,50',devis:'DV1'};
  const a=await call('apercu',q);
  assert.deepEqual(client(id),before);
  assert.equal(a.modifications.find(d=>d.champ==='date').apres,'');
  await assert.rejects(call('appliquer',q));
  await assert.rejects(call('appliquer',{...q,montant:500},a.empreinte));
  await call('appliquer',q,a.empreinte);
  const saved=client(id);
  assert.equal(saved.rev,before.rev+1);
  assert.deepEqual(saved.events.slice(1),before.events);
  assert.equal(saved.events[0].note,q.note);
  assert.equal(saved.action+saved.date,'');
  assert.equal(saved.amount,180050);
  assert.deepEqual(saved.bills,[]);
});
test('versement partiel, rejet du rejeu et règlement final',async t=>{
  const {call,client}=suivi(t),id='demo-3',before=client(id);
  const q={id,facture:'TEST-002',versement:'100,05'};
  const a=await call('apercu',q);
  assert.equal(a.modifications[0].apres.solde,'799.95');
  await call('appliquer',q,a.empreinte);
  await assert.rejects(call('appliquer',q,a.empreinte),/aperçu/);
  assert.equal(client(id).bills[0].paid,40005);
  const final={...q,versement:799.95};
  const b=await call('apercu',final);
  assert.equal(b.modifications[0].apres.etat,'Payée');
  await call('appliquer',final,b.empreinte);
  const c=client(id);
  assert.equal(c.bills[0].reminder,'');
  assert.equal(c.bills[0].paid,120000);
  assert.deepEqual(c.bills.slice(1),before.bills.slice(1));
  assert.deepEqual(c.projects,before.projects);
  assert.equal(c.notes,before.notes);
  assert.equal(c.amount,before.amount);
  assert.equal((await call('lire',{vue:'relances',recherche:'Delta'})).resultats.length,0);
});
test('incohérences et tentatives hors périmètre sans effet',async t=>{
  const {db,call}=suivi(t),before=db.list();
  for(const delta of [{versement:1},{versement:-1,facture:'TEST-002'},{versement:1,facture:'TEST-001'},
    {versement:901,facture:'TEST-002'},{facture:'absente',versement:1},{facture:'TEST-002',versement:0.111},
    {rappel:'2026-01-05',facture:'TEST-002'},{note:''},{archived:true},{projects:[]},{date:'2026-01-01'}])
    await assert.rejects(call('apercu',{id:'demo-3',...delta}));
  await assert.rejects(call('apercu',{nom:'Alpha',note:'Échange'}));
  assert.deepEqual(db.list(),before);
});
test('rappel, coordonnées, concurrence et échange seul',async t=>{
  const {call,client}=suivi(t),id='demo-1';
  const q={id,action:'Appeler',date:'2027-01-31',email:'contact-b@example.invalid'};
  const b={id:'demo-3',facture:'TEST-002',rappel:'2027-02-01'};
  const first=await call('apercu',q);
  await call('appliquer',b,(await call('apercu',b)).empreinte);
  assert.equal(client(b.id).bills[0].reminder,b.rappel);
  await assert.rejects(call('appliquer',q,first.empreinte),/aperçu/);
  await call('appliquer',q,(await call('apercu',q)).empreinte);
  const note={id,note:'Premier appel\nAccord pour un rendez-vous.'};
  await call('appliquer',note,(await call('apercu',note)).empreinte);
  assert.equal(client(id).events[0].note,note.note);
  assert.equal(client(id).email,q.email);
  assert.equal(client(id).date,q.date);
});
test('facturation en lecture seule, filtres, cumul reçu et rappel reporté',async t=>{
  const {db,call}=suivi(t),before=db.list();
  const read=(options={})=>call('lire',{vue:'facturation',...options});
  const summary=await read();
  assert.equal(summary.filtre,'a-traiter');
  assert.equal(summary.resultats.length,2);
  assert.deepEqual(summary.totaux,{a_facturer:'1200.00',a_encaisser:'900.00',dont_en_retard:'900.00',recu:'300.00'});
  for(const [filtre,n] of [['a-facturer',1],['a-encaisser',1],['en-retard',1],['payees',1],['toutes',3]]){
    assert.equal((await read({filtre})).resultats.length,n);
  }
  assert.equal((await read({filtre:'toutes'})).totaux.recu,'1500.00');
  assert.equal((await read({filtre:'payees'})).resultats[0].reference,'TEST-001');
  assert.equal((await read({recherche:'Delta test-002'})).resultats[0].solde,'900.00');
  assert.equal((await read({recherche:'TEST-001'})).resultats.length,0);
  assert.equal((await read({id:'demo-1'})).resultats.length,0);
  await assert.rejects(read({filtre:'inconnu'}));
  await assert.rejects(call('lire',{vue:'clients',filtre:'payees'}));
  assert.deepEqual(db.list(),before);
  const q={id:'demo-3',facture:'TEST-002',rappel:'2099-12-01'};
  await call('appliquer',q,(await call('apercu',q)).empreinte);
  assert.equal((await read({filtre:'en-retard'})).resultats[0].rappel,q.rappel);
  assert.equal((await call('lire',{vue:'relances',id:q.id})).resultats.length,0);
});
