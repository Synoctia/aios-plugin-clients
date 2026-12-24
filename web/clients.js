(()=>{
'use strict';
const $=id=>document.getElementById(id);
const form=$('form'), detail=$('detail'), field=key=>form.elements.namedItem(key);
const money=n=>n==null?'—':(n/100).toLocaleString('fr-FR',{style:'currency',currency:'EUR',minimumFractionDigits:n%100?2:0});
function civil(d){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function day(delta=0){
  const d=new Date();
  d.setDate(d.getDate()+delta);
  return civil(d);
}
const dateLabel=s=>new Date(s+'T12:00:00').toLocaleDateString('fr-FR',{day:'numeric',month:'short',year:'numeric'});
const {normal}=FacturationClients;
const closed=stage=>['Devis accepté','Sans suite'].includes(stage);
const open=c=>!c.archived&&!closed(c.stage);
const deals=suiviCommercial({$,field,el,money,day,dateLabel,closed,dirty:()=>form.oninput()});
const due=c=>{const d=deals.display(c);return d.date&&d.date<=day();};
const empty={name:'',person:'',phone:'',email:'',stage:'Premier contact',amount:null,pdf:'',quote:'',subject:'',past:[],bills:[],notes:'',action:'',date:'',archived:false};
let clients=[], view='all', record, override='', active=false, dirty=false, toast;
let state,epoch,requestId=0;
async function api(path='',data){
  const init={cache:'no-store',signal:AbortSignal.timeout(12000)};
  if(data){
    init.method='POST';
    init.headers={'Content-Type':'application/json'};
    init.body=JSON.stringify(data);
    if(new Blob([init.body]).size>1000000)throw Error('Fichier trop volumineux pour Clients.');
  }
  let response,json;
  try{
    response=await fetch('/local/clients'+path,init);
    json=await response.json();
  }catch{throw Error('Registre indisponible. Recharge la page pour vérifier le dernier enregistrement.');}
  if(!response.ok||json.error)throw Error(json.error||'Opération impossible.');
  return json;
}
async function commit(candidate){
  const result=await api('/enregistrer',{item:candidate,duplicate:override,epoch});
  if(result.duplicate){
    override=result.duplicate;
    $('save').textContent='Confirmer le doublon';
    throw Error('Une fiche similaire existe déjà pour « '+result.name+' »'+(result.archived?' dans les archives':'')+
      '. Vérifie les coordonnées ou confirme pour conserver les deux fiches.');
  }
}
async function refresh(){
  const id=++requestId;
  try{
    const data=await api();
    if(id!==requestId)return;
    const version=$('plugin-version');
    version.textContent=data.version?'v'+data.version:'';
    version.hidden=!data.version;
    state=data;
    clients=data.rows;
    $('error').hidden=true;
    $('add').disabled=false;
    $('undo-data').hidden=!data.undo;
    render();
    return true;
  }catch(e){
    $('error').textContent=e.message;
    $('error').hidden=false;
    $('add').disabled=true;
    $('csv').disabled=true;
    return false;
  }
}
function el(tag,cls,text){
  const e=document.createElement(tag);
  e.className=cls;
  if(text!=null)e.textContent=text;
  return e;
}
function dateCell(c){
  if(c.bill&&(!c.bill.sent||c.bill.paid===c.bill.total))return el('span','date muted','—');
  if(!open(c))return el('span','date muted','—');
  if(!c.date)return el('span','date muted',c.bill?'Sans échéance':'À planifier');
  const diff=(Date.parse(c.date)-Date.parse(day()))/86400000;
  const cell=el('span','date '+(diff<0?'late':diff===0?'now':''));
  cell.append(el('span','',diff===0?'Aujourd’hui':diff===1?'Demain':dateLabel(c.date)));
  if(diff<0)cell.append(el('small','',Math.abs(diff)+' jour'+(diff===-1?'':'s')+' de retard'));
  return cell;
}
function row(original,bill=null,paidView=false){
  const c=commercial()?original:deals.display(original,bill);
  const button=el('button','row entry');
  button.type='button';
  button.dataset.id=c.id;
  const name=el('span','company');
  const initials=c.name.split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase();
  const badge=el('span','initials',initials);
  badge.setAttribute('aria-hidden','true');
  const who=el('span','who');
  who.append(el('strong','',c.name));
  if(c.person||c.email||c.phone)who.append(el('small','',c.person||c.email||c.phone));
  name.append(badge,who);
  const stage=el('span','stage',c.stage);
  stage.dataset.stage=c.stage;
  const next=el('span','next'+(c.action?'':' muted'),c.action||(closed(c.stage)?'—':'À définir'));
  const subtitle=c.bill?c.bill.deal:c.subject||c.quote;
  if(subtitle)next.append(el('small','',subtitle));
  button.append(name,stage,el('span','amount',money(paidView?bill.paid:c.amount)),next,dateCell(c),el('span','arrow','›'));
  button.onclick=()=>editor(original,c.bill);
  return button;
}
const selections={
  potential:['Affaires en cours','Aucune affaire en cours.'],
  pending:['Devis sans réponse','Aucun devis en attente de réponse.'],
  late:['Relances en retard','Aucune relance en retard.']
};
// Pour une affaire courante, une ancienne facture ne doit masquer ni le devis ni son montant.
const commercial=()=>view==='potential'||view==='pending';
function render(){
  const focused=document.activeElement?.dataset.id;
  const current=clients.filter(c=>!c.archived), pending=current.filter(open), waiting=current.filter(due);
  $('today').textContent=new Date().toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  $('potential').textContent=money(pending.reduce((sum,c)=>sum+(c.amount||0),0));
  const quotes=pending.filter(c=>c.stage==='Devis envoyé');
  const late=waiting.filter(c=>deals.display(c).date<day());
  $('pending').textContent=quotes.length;
  $('late').textContent=late.length;
  for(const button of document.querySelectorAll('[data-shortcut]'))
    button.setAttribute('aria-pressed',String(view===button.dataset.shortcut));
  $('late').classList.toggle('late',$('late').textContent!=='0');
  if(!pending.some(c=>c.amount!=null))$('potential').textContent=pending.length?'—':money(0);
  const words=normal($('search').value).split(' ').filter(Boolean);
  function visible(c){
    const text=normal([c.name,c.email,c.person,c.phone,c.action,c.stage,c.subject,c.quote,...c.past.flatMap(a=>[a.subject,a.quote]),...c.bills.flatMap(b=>[b.ref,b.deal,deals.label(b)]),...(c.projects||[]).map(p=>p.title)].join(' '));
    const digits=c.phone.replace(/\D/g,'');
    return words.every(w=>text.includes(w)||digits.includes(w));
  }
  const billing=view==='billing';
  const filter=billing?$('bill-filter').value:'open';
  const entries=FacturationClients.select(current,filter,$('search').value,day());
  const bills=entries.map(item=>item.b);
  const sets={all:current,due:waiting,late,potential:pending,pending:quotes,archives:clients.filter(c=>c.archived)};
  for(const button of $('views').querySelectorAll('button')){
    const name=button.dataset.view;
    button.setAttribute('aria-pressed',String(view===name));
    button.querySelector('span').textContent=name==='billing'?entries.length:sets[name].filter(visible).length;
  }
  const key=c=>{
    const d=commercial()?c:deals.display(c);
    return d.date||(closed(d.stage)||d.stage==='Payée'?'z':'x');
  };
  const list=billing?entries:sets[view].filter(visible).sort((a,b)=>key(a).localeCompare(key(b))||a.name.localeCompare(b.name,'fr'));
  const selection=selections[view];
  $('selection').hidden=!selection;
  $('selection-text').textContent=selection?selection[0]+' · '+list.length:'';
  const sums=FacturationClients.totals(bills,day());
  $('billing-tools').hidden=!billing;
  $('search').placeholder=billing?'Client ou facture…':'Rechercher un client…';
  $('search').setAttribute('aria-label',$('search').placeholder);
  const totals=[];
  if(['open','all','draft'].includes(filter))totals.push('À facturer · '+money(sums.draft));
  if(['open','all','unpaid'].includes(filter))totals.push('À encaisser · '+money(sums.unpaid),'Dont en retard · '+money(sums.late));
  if(filter==='late')totals.push('En retard · '+money(sums.late));
  if(filter==='paid')totals.push('Encaissé · '+money(sums.received));
  $('billing-info').replaceChildren(...totals.map(value=>el('span','',value)));
  document.querySelector('.labels span:nth-child(3)').textContent=billing?(filter==='paid'?'Reçu':'Solde'):'Montant';
  $('csv').disabled=!list.length;
  $('csv').textContent='Exporter en CSV · '+list.length+(billing?' ligne':' fiche')+(list.length===1?'':'s');
  $('csv').title=billing?'Exporter les factures affichées':'Exporter uniquement les fiches affichées, avec leurs échanges';
  $('csv').onclick=()=>billing?exportBills(entries):exportCSV(list);
  $('rows').replaceChildren(...(view==='billing'?entries.map(({c,b})=>row(c,b,filter==='paid')):list.map(c=>row(c))));
  if(focused)focusRow(focused);
  if(!list.length){
    const text=words.length?'Aucun résultat pour cette recherche.':selection?selection[1]:view==='due'?'Aucune relance prévue pour aujourd’hui ou en retard.':billing?(filter==='open'?'Aucune facture à traiter.':'Aucune facture pour ce filtre.'):view==='archives'?'Aucun client archivé.':'Ajoute ton premier client.';
    $('rows').append(el('p','empty',text));
  }
}
function exportBills(entries){
  const euros=n=>(n/100).toFixed(2).replace('.',',');
  download([['Client','Affaire','Référence','État','Montant EUR','Reçu EUR','Solde EUR','Échéance','Rappel','PDF'],
    ...entries.map(({c,b})=>[c.name,b.deal,b.ref,deals.label(b),euros(b.total),euros(b.paid),euros(b.total-b.paid),b.due,deals.reminder(b),b.pdf])]);
}
function exportCSV(list){
  const rows=[['Client','Interlocuteur','E-mail','Téléphone','Étape','Montant EUR','Prochaine action',
    'Date de relance','Archivé','Projets liés','Dernier échange','Historique','Affaire','Devis','PDF','Affaires précédentes','Factures et règlements']];
  for(const c of list){
    rows.push([c.name,c.person,c.email,c.phone,c.stage,c.amount==null?'':(c.amount/100).toFixed(2).replace('.',','),
      c.action,c.date,c.archived?'Oui':'Non',(c.projects||[]).map(p=>p.title).join(' | '),
      c.events.find(e=>e.note)?.note||'',c.events.map(e=>e.when+' · '+e.text).join('\n'),
      c.subject,c.quote,c.pdf,c.past.map(a=>[a.subject,a.stage,a.quote,money(a.amount),a.when,a.pdf].join(' · ')).join('\n'),
      c.bills.map(b=>[b.deal,b.ref,deals.label(b),money(b.total),'Reçu '+money(b.paid),b.due,b.reminder,b.pdf].join(' · ')).join('\n')]);
  }
  download(rows);
}
function download(rows){
  function cell(text){
    // Empêcher le tableur d’interpréter une saisie comme une formule.
    if(/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/u.test(text))text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  }
  const csv=rows.map(row=>row.map(cell).join(';')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;
  link.download='clients-'+view+'-'+day()+'.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function focusRow(id){
  const entry=Array.from($('rows').children).find(row=>row.dataset.id===id);
  (entry||document.querySelector('.numbers [aria-pressed=true], #views [aria-pressed=true]')).focus({preventScroll:true});
}
function toggleFields(){
  const ended=closed(field('stage').value);
  for(const id of ['action','date-field'])$(id).hidden=ended;
  $('shortcuts').hidden=ended||record.archived;
  const iso=field('date').value;
  $('when').textContent=iso&&/^\d{4}-\d\d-\d\d$/.test(iso)?'Relance · '+dateLabel(iso):'Date de relance';
  $('finished').hidden=!ended||record.archived;
  $('done').hidden=!record.rev;
  $('done').disabled=!(field('action').value.trim()||field('date').value);
  field('date').disabled=field('action').disabled=ended;
}
function editor(c,showBills=false){
  epoch=state.epoch;
  $('save').disabled=$('archive').disabled=false;
  record=c||{...empty,id:crypto.randomUUID(),rev:0,events:[]};
  override='';
  form.reset();
  for(const key of ['name','person','phone','email','stage','date','action'])field(key).value=record[key];
  field('amount').value=record.amount==null?'':String(record.amount/100).replace('.',',');
  dirty=false;
  const last=record.events.find(e=>e.note);
  $('last').hidden=!last;
  if(last)$('last').replaceChildren(el('small','','Dernier échange · '+dateLabel(last.when)),el('p','',last.note));
  $('heading').textContent=c?c.name:'Nouveau client';
  $('fields').disabled=record.archived;
  $('notes').hidden=record.archived;
  $('warning').hidden=true;
  $('contact').open=!c||record.archived;
  $('contact').querySelector('summary').textContent=['Coordonnées',record.person,record.email,record.phone].filter(Boolean).join(' · ');
  $('archive').hidden=!c;
  $('archive').textContent=record.archived?'Restaurer':'Archiver';
  $('save').hidden=record.archived;
  $('save').textContent=c?'Enregistrer':'Créer le client';
  $('history').hidden=!record.events.length;
  $('history').open=record.archived;
  $('history').querySelector('summary').textContent='Historique · '+record.events.length;
  $('events').replaceChildren(...record.events.map(event=>{
    const li=el('li','');
    li.append(el('small','',dateLabel(event.when)),el('p','',event.text));
    return li;
  }));
  toggleFields();
  deals.reset(record,showBills);
  ClientsProjets.reset(record,clients,()=>form.oninput());
  const body=detail.querySelector('.body');
  const payments=$('payments');
  payments.disabled=record.archived;
  // Une facture ouverte depuis la liste passe en premier sur les petits écrans.
  if(showBills)body.prepend(payments);
  else $('client-data').after(payments);
  const target=showBills&&$('bills').children[c.bills.indexOf(showBills)];
  if(target)target.open=true;
  detail.showModal();
  body.scrollTop=0;
  if(target){
    const area=body.getBoundingClientRect(),bill=target.getBoundingClientRect();
    if(bill.bottom>area.bottom)body.scrollTop=Math.min(bill.top-area.top-8,bill.bottom-area.bottom+8);
  }
  if(!c)field('name').focus();
}
function read(){
  const val=k=>field(k).value.trim();
  const name=val('name'),stage=val('stage');
  if(!name){$('contact').open=true;field('name').focus();throw Error('Indique le nom du client.');}
  const amount=val('amount').replace(/[ \u00a0\u202f]/g,'').replace(',','.');
  if(amount&&!/^\d{1,9}(?:\.\d{1,2})?$/.test(amount))throw Error('Indique un montant positif avec deux décimales au maximum.');
  const c={...record,name,stage,person:val('person'),email:val('email'),phone:val('phone'),
    amount:amount?Math.round(Number(amount)*100):null,action:closed(stage)?'':val('action'),date:closed(stage)?'':val('date')};
  if(c.date&&!c.action){field('action').focus();throw Error('Précise l’action prévue à cette date.');}
  const changes=[];
  if(val('note'))changes.push(val('note'));
  if(!record.rev)changes.push('Création de la fiche.');
  if(record.rev&&['name','email','person','phone'].some(k=>record[k]!==c[k]))changes.push('Coordonnées modifiées.');
  if(c.stage!==record.stage)changes.push('Étape · '+stage);
  if(c.amount!==record.amount)changes.push('Montant · '+money(c.amount));
  if(c.action!==record.action||c.date!==record.date){
    changes.push(c.action?c.action+(c.date?' · '+dateLabel(c.date):' · À planifier'):'Relance terminée · '+record.action);
  }
  deals.apply(c,changes);
  ClientsProjets.apply(c,changes);
  if(changes.length)c.events=[{when:day(),note:val('note'),text:changes.join('\n')},...record.events];
  return c;
}
async function save(archive=false){
  if(active)return;
  try{
    const c=archive?{...record,archived:!record.archived,events:[{when:day(),text:record.archived?'Fiche restaurée.':'Fiche archivée.'},...record.events]}:read();
    if(archive&&dirty)throw Error('Enregistre ou annule tes modifications avant d’archiver la fiche.');
    if(archive&&!confirm(record.archived?'Restaurer cette fiche et ses éventuelles relances ?':'Archiver cette fiche ? Ses relances seront masquées.'))return;
    if(c.events!==record.events){
      active=true;
      $('save').disabled=$('archive').disabled=$('cancel').disabled=true;
      detail.querySelector('.body').inert=true;
      if(!archive)await ClientsProjets.verify(c);
      await commit(c);
      if(!record.rev){view='all';$('search').value='';}
      if(!await refresh()){dirty=false;detail.close();return;}
      clearTimeout(toast);
      $('toast').textContent=c.archived?'Client archivé':record.archived?'Client restauré':!record.rev?'Client créé':'Fiche enregistrée';
      $('toast').classList.add('on');
      toast=setTimeout(()=>$('toast').classList.remove('on'),2500);
    }
    dirty=false;
    detail.close();
  }catch(e){
    $('warning').textContent=e.message;
    $('warning').hidden=false;
    $('warning').scrollIntoView({block:'nearest'});
  }finally{
    active=false;
    detail.querySelector('.body').inert=false;
    $('save').disabled=$('archive').disabled=$('cancel').disabled=false;
  }
}
function shortcut(key){
  view=view===key?'all':key;
  $('search').value='';
  $('bill-filter').value='open';
  render();
}
for(const button of document.querySelectorAll('[data-shortcut]'))
  button.onclick=()=>shortcut(button.dataset.shortcut);
$('clear-selection').onclick=()=>{
  shortcut('all');
  $('views').querySelector('[data-view=all]').focus({preventScroll:true});
};
$('search').oninput=render;
$('bill-filter').onchange=render;
$('views').onclick=e=>{
  const b=e.target.closest('button');
  if(b){
    if(view!=='billing')$('bill-filter').value='open';
    view=b.dataset.view;render();
  }
};
$('add').onclick=()=>editor(null);
function canClose(){
  return !active&&(!dirty||confirm('Fermer la fiche et abandonner les changements non enregistrés ?'));
}
$('cancel').onclick=()=>{if(canClose())detail.close();};
detail.oncancel=e=>{if(!canClose())e.preventDefault();};
detail.onclose=async()=>{
  dirty=false;
  const previous=record;
  await refresh();
  if(!detail.open&&record===previous&&previous.rev)focusRow(previous.id);
};
detail.onkeydown=e=>{if(e.key==='Escape'||e.key==='/')e.stopPropagation();};
form.oninput=()=>{
  dirty=true;
  override='';
  $('save').textContent=record.rev?'Enregistrer':'Créer le client';
  $('warning').hidden=true;
  $('quote').querySelector('summary').textContent=field('quote').value.trim()?'Devis · '+field('quote').value.trim():'Référence et PDF du devis';
  toggleFields();
};
form.addEventListener('invalid',e=>{if(e.target.closest('#contact'))$('contact').open=true;},true);
form.onsubmit=e=>{e.preventDefault();if(!record.archived)save();};
$('archive').onclick=()=>save(true);
$('later').onclick=()=>{field('date').value=day(7);form.oninput();};
$('done').onclick=()=>{field('date').value=field('action').value='';form.oninput();};
async function refreshLinks(){
  if(!state||$('data-dialog').open)return;
  if(!detail.open){refresh();return;}
  if(record?.rev&&!dirty&&!active){
    const previous=record;
    if(await refresh()&&detail.open&&record===previous&&!dirty&&!active){
      const updated=clients.find(c=>c.id===record.id);
      if(!updated){
        detail.close();
        $('error').textContent='Client introuvable.';
        $('error').hidden=false;
      }else if(updated.rev!==record.rev||state.epoch!==epoch){
        editor(updated);
        $('projects').open=true;
      }else if($('projects').open)ClientsProjets.reload();
    }
  }
}
window.addEventListener('focus',refreshLinks);
try{
  const updates=new BroadcastChannel('sm4rt-clients');
  updates.onmessage=event=>{if(event.data==='projet-lie')refreshLinks();};
}catch{} // L’actualisation au retour au premier plan reste disponible.
$('create-project').onclick=e=>{
  if(dirty){e.preventDefault();$('warning').textContent='Enregistre tes changements avant de créer le projet.';$('warning').hidden=false;}
};
window.addEventListener('beforeunload',event=>{
  if(dirty&&detail.open){event.preventDefault();event.returnValue='';}
});
function midnight(){
  const next=new Date();
  next.setHours(24,0,0,0);
  setTimeout(()=>{render();midnight();},next-Date.now()+100);
}
ClientsData.init(api,refresh);
midnight();
refresh().then(ok=>{
  const id=new URLSearchParams(location.search).get('client');
  if(!id||!ok)return;
  const c=clients.find(row=>row.id===id);
  if(!c){$('error').textContent='Client introuvable.';$('error').hidden=false;return;}
  if(c.archived){view='archives';render();}
  editor(c);
});

})();
