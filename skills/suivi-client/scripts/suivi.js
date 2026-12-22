'use strict';
const {createHash}=require('node:crypto');
const {isDeepStrictEqual:same}=require('node:util');
const {api,link,execute}=require('../../../agent');
const billing=require('../../../web/facturation');
const {check,row,validId}=require('../../../registre');

const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date());
const clean=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const closed=s=>['Devis accepté','Sans suite'].includes(s);
const money=n=>n===null?null:(n/100).toFixed(2);
const fields={interlocuteur:'person',telephone:'phone',email:'email',etape:'stage',
  montant:'amount',devis:'quote',action:'action',date:'date'};
function keys(q,allowed){
  check(q&&typeof q==='object'&&!Array.isArray(q)&&Object.keys(q).every(k=>allowed.includes(k)),
    'Vérifie les champs de la demande.');
}
function date(s){
  check(typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&
    new Date(s).toISOString().slice(0,10)===s,'Date invalide. Utilise AAAA-MM-JJ.');
  return s;
}
function cents(value){
  check(['string','number'].includes(typeof value),'Indique un montant en euros.');
  const s=String(value).trim().replace(',','.');
  check(/^\d{1,9}(\.\d{1,2})?$/.test(s),'Montant en euros invalide.');
  return Math.round(Number(s)*100);
}
function invoice(b,day){
  return {reference:b.ref,affaire:b.deal,total:money(b.total),recu:money(b.paid),solde:money(b.total-b.paid),
    echeance:b.due,rappel:billing.reminder(b),etat:billing.label(b,day)};
}
function payments(q,rows,day){
  const filter=q.filtre??'a-traiter';
  const names={'a-traiter':'open','a-facturer':'draft','a-encaisser':'unpaid','en-retard':'late',payees:'paid',toutes:'all'};
  check(typeof filter==='string'&&Object.hasOwn(names,filter),'Filtre de facturation inconnu.');
  const items=billing.select(q.id?rows.filter(c=>c.id===q.id):rows,names[filter],q.recherche||'',day);
  const sums=billing.totals(items.map(i=>i.b),day);
  return {aujourdhui:day,vue:'facturation',filtre:filter,
    totaux:{a_facturer:money(sums.draft),a_encaisser:money(sums.unpaid),dont_en_retard:money(sums.late),recu:money(sums.received)},
    resultats:items.map(({c,b})=>({id:c.id,nom:c.name,lien:link(c.id),...invoice(b,day)}))};
}
function consult(q,rows,day){
  keys(q,['id','recherche','vue','du','au','filtre']);
  const {vue='clients',recherche=''}=q;
  check(['clients','devis','relances','facturation'].includes(vue)&&typeof recherche==='string'&&
    (q.id===undefined||validId(q.id)),'Vérifie la vue, la recherche ou l’identifiant.');
  check(vue==='relances'||(q.du===undefined&&q.au===undefined),'Dates réservées aux relances.');
  if(vue==='facturation')return payments(q,rows,day);
  check(q.filtre===undefined,'Filtre réservé à la facturation.');
  const start=q.du===undefined?'':date(q.du),end=q.au===undefined?day:date(q.au);
  check(start<=end,'Dates inversées.');
  const found=[],term=clean(recherche.trim());
  for(const c of rows){
    if(q.id&&q.id!==c.id)continue;
    if(c.archived&&(vue!=='clients'||(!term&&!q.id)))continue;
    if(term&&![c.name,c.person,c.email,c.subject,c.quote,...c.bills.map(b=>b.ref)].some(s=>clean(s).includes(term)))continue;
    const client={id:c.id,nom:c.name,interlocuteur:c.person,affaire:c.subject,lien:link(c.id)};
    const bills=c.bills.map(b=>invoice(b,day));
    if(vue==='relances'){
      const add=(d,action,extra={})=>{
        if(d&&d>=start&&d<=end)found.push({...client,date:d,action,...extra});
      };
      add(c.date,c.action);
      for(const b of bills)add(b.rappel,'Relancer le paiement',{affaire:b.affaire,reference:b.reference,solde:b.solde});
    }else{
      if(vue==='devis'&&!c.quote&&!c.stage.startsWith('Devis'))continue;
      const deal={...client,etape:c.stage,montant:money(c.amount),devis:c.quote,action:c.action,date:c.date};
      found.push(vue==='devis'?deal:{...deal,archive:c.archived,factures:bills,
        ...(q.id?{telephone:c.phone,email:c.email,historique:c.events}: {})});
    }
  }
  if(vue==='relances')found.sort((a,b)=>a.date.localeCompare(b.date));
  return {aujourdhui:day,vue,resultats:found};
}

function prepare(q,c,day){
  keys(q,['id',...Object.keys(fields),'note','facture','versement','rappel']);
  check(c&&!c.archived,'Choisis une fiche existante et active par son identifiant.');
  const item=structuredClone(c),changes=[];
  for(const [key,field] of Object.entries(fields)){
    if(!Object.hasOwn(q,key))continue;
    check(key==='montant'||typeof q[key]==='string','Vérifie le champ '+key+'.');
    item[field]=key==='montant'?cents(q[key]):q[key].trim();
  }
  if(closed(item.stage)){
    check(!q.action&&!q.date,'Affaire close. Pour un rappel de paiement, précise la facture.');
    item.date=item.action='';
  }
  check(!item.date||item.action,'Précise l’action associée à la date.');
  for(const [key,field] of Object.entries(fields)){
    if(c[field]===item[field])continue;
    const format=v=>key==='montant'?money(v):v;
    changes.push({champ:key,avant:format(c[field]),apres:format(item[field])});
  }
  if(['facture','versement','rappel'].some(k=>Object.hasOwn(q,k))){
    check(typeof q.facture==='string'&&q.facture.trim()&&
      (q.versement!==undefined||q.rappel!==undefined),'Précise la référence et le versement ou le rappel.');
    const bill=item.bills.find(b=>b.ref.toLowerCase()===q.facture.trim().toLowerCase());
    check(bill?.sent&&bill.paid<bill.total,'Choisis une facture envoyée avec un solde positif.');
    const before=invoice(bill,day);
    if(q.versement!==undefined){
      const amount=cents(q.versement);
      check(amount>0&&amount<=bill.total-bill.paid,'Le versement doit être positif et limité au solde.');
      bill.paid+=amount;
      if(bill.paid===bill.total)bill.reminder='';
    }
    if(q.rappel!==undefined){
      check(bill.paid<bill.total,'La facture est soldée. Retire le rappel.');
      bill.reminder=date(q.rappel);
    }
    const after=invoice(bill,day);
    if(!same(before,after))changes.push({champ:'facture',avant:before,apres:after,
      ...(q.versement!==undefined?{versement:money(cents(q.versement))}:{})});
  }
  check(q.note===undefined||typeof q.note==='string'&&q.note.trim(),'Échange vide ou invalide.');
  const note=q.note?.trim()||'';
  check(note||changes.length,'Aucun changement à enregistrer.');
  const lines=changes.map(d=>d.champ==='facture'
    ?[d.apres.reference,d.versement&&'Versement de '+d.versement+' €', 'Solde de '+d.apres.solde+' €',
      d.avant.rappel!==d.apres.rappel&&'Rappel '+(d.apres.rappel||'retiré')].filter(Boolean).join(' · ')
    :d.champ+' · '+(d.avant||'—')+' → '+(d.apres||'—'));
  item.events.unshift({when:day,note,text:[note,...lines].filter(Boolean).join('\n')});
  row(item);
  return {item,preview:{nom:c.name,affaire:c.subject,lien:link(c.id),date:day,modifications:changes,note}};
}

async function run(command,signature,q,service=api){
  check(command==='appliquer'?/^[a-f0-9]{64}$/.test(signature||''):
    !signature&&['lire','apercu'].includes(command),'Utilise lire, apercu ou appliquer EMPREINTE.');
  const day=today(),state=await service('/local/clients');
  if(command==='lire')return consult(q,state.rows,day);
  check(validId(q?.id),'Relis la fiche pour obtenir son identifiant.');
  const {item,preview}=prepare(q,state.rows.find(c=>c.id===q.id),day);
  const empreinte=createHash('sha256').update(JSON.stringify([state.epoch,item,preview])).digest('hex');
  if(command==='apercu')return {...preview,empreinte};
  check(signature===empreinte,'Nouvel aperçu requis. La demande ou le registre a changé.');
  const expected=structuredClone(item);
  expected.rev++;
  expected.updated=day;
  const result=await service('/local/clients/enregistrer',{item,epoch:state.epoch});
  check(result.ok,'Doublon possible. Vérifie la fiche dans Clients.');
  const saved=(await service('/local/clients')).rows.find(c=>c.id===q.id);
  check(same(saved,expected),'Résultat incertain. Relis la fiche avant toute nouvelle tentative.');
  return {...preview,revision:saved.rev};
}
if(require.main===module)execute(run);
module.exports=run;
