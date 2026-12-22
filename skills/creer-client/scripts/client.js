'use strict';
const {api,link,execute}=require('../../../agent');
const {randomUUID,createHash}=require('node:crypto');
const {row,similar,check}=require('../../../registre');
async function run(command,signature,q,service=api){
  check(command==='apercu'?!signature:command==='creer'&&/^[a-f0-9]{64}$/.test(signature||''),'Utilise apercu ou creer EMPREINTE.');
  check(q&&typeof q.nom==='string'&&q.nom.trim()&&Object.keys(q).every(k=>
    ['nom','affaire','devis','interlocuteur','email','telephone','etape','montant','action','date','note'].includes(k)&&
    (typeof q[k]==='string'||k==='montant'&&typeof q[k]==='number')),'Indique le nom et vérifie les champs.');
  const val=k=>String(q[k]??'').trim();
  const amount=val('montant').replace(/[ \u00a0\u202f]/g,'').replace(',','.');
  check(!amount||/^\d{1,9}(\.\d{1,2})?$/.test(amount),'Montant en euros invalide.');
  const when=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date());
  const note=val('note');
  const item=row({name:val('nom'),subject:val('affaire'),quote:val('devis'),person:val('interlocuteur'),email:val('email'),phone:val('telephone'),
    stage:val('etape')||'Premier contact',amount:amount?Math.round(Number(amount)*100):null,
    action:val('action'),date:val('date'),id:randomUUID(),archived:false,rev:0,
    events:[{when,text:note?note+'\nCréation de la fiche.':'Création de la fiche.',note}]});
  const state=await service('/local/clients');
  const match=similar(state.rows,item);
  if(match)return {doublon:match.name,archive:match.archived,lien:link(match.id)};
  const fiche={nom:item.name,affaire:item.subject,devis:item.quote,interlocuteur:item.person,email:item.email,telephone:item.phone,
    etape:item.stage,montant:item.amount===null?null:item.amount/100,action:item.action,date:item.date,note};
  const empreinte=createHash('sha256').update(JSON.stringify([fiche,state.epoch,when])).digest('hex');
  if(command==='apercu')return {fiche,empreinte};
  check(signature===empreinte,'Nouvel aperçu requis.');
  const result=await service('/local/clients/enregistrer',{item,epoch:state.epoch});
  check(result.ok,'Vérifie les doublons avant de continuer.');
  const saved=(await service('/local/clients')).rows.find(c=>c.id===item.id);
  check(saved?.name===item.name,'Vérifie la liste avant de réessayer.');
  return {nom:saved.name,lien:link(saved.id)};
}
if(require.main===module)execute(run);
module.exports=run;
