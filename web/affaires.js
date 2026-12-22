'use strict';
function suiviCommercial({$,field,el,money,day,dateLabel,closed,dirty}){
  let client,renewed,pdfs,session=0;
  const amount=n=>n==null?'':String(n/100).replace('.',',');
  function cents(input){
    const value=input.trim().replace(/[ \u00a0\u202f]/g,'').replace(',','.');
    if(!/^\d{1,9}(\.\d{1,2})?$/.test(value))return null;
    return Math.round(Number(value)*100);
  }
  function link(path){
    const a=el('a','','Ouvrir le PDF ↗');
    a.href='/local/files/raw?path='+encodeURIComponent(path);
    a.target='_blank';a.rel='noopener';
    return a;
  }
  function pdf(select,box,value){
    const id=session;
    select.replaceChildren(new Option('Aucun PDF',''));
    if(value)select.add(new Option(value,value,true,true));
    function update(){box.replaceChildren(...(select.value?[link(select.value)]:[]));}
    select.onchange=update;
    update();
    pdfs??=fetch('/local/assets',{cache:'no-store'}).then(r=>r.json()).then(data=>
      data.assets.filter(a=>a.k==='pdf'&&/^(domaines|outbox|projets)\//.test(a.p)).map(a=>a.p).sort()).catch(()=>null);
    pdfs.then(paths=>{
      if(id!==session)return;
      for(const path of paths||[])if(path!==value)select.add(new Option(path,path));
      if(!paths?.length)select.options[0].textContent=paths?'Aucun PDF disponible':'PDF indisponibles';
      if(value&&!paths?.includes(value))select.options[1].textContent='À vérifier · '+value;
    });
  }
  const {reminder}=FacturationClients;
  const label=b=>FacturationClients.label(b,day());
  function display(c,billing=null){
    const unpaid=c.bills.filter(b=>b.paid<b.total);
    const sorted=[...unpaid].sort((a,b)=>(reminder(a)||'z').localeCompare(reminder(b)||'z'));
    const b=billing||sorted[0];
    if(!b||(!billing&&!closed(c.stage)&&(!reminder(b)||c.date&&c.date<=reminder(b))))return c;
    const date=reminder(b);
    const action=!b.sent?'Préparer la facture':b.total===b.paid?'Règlement reçu':
      date&&date<=day()?'Relancer le paiement':'Suivre le paiement';
    return {...c,stage:label(b),action:action+(b.ref?' · '+b.ref:''),date,amount:b.total-b.paid,bill:b};
  }
  function makeBill(b,newLine=false){
    const node=$('bill-template').content.firstElementChild.cloneNode(true);
    const get=k=>node.querySelector('[data-b="'+k+'"]');
    for(const k of ['deal','ref','due','reminder'])get(k).value=b[k];
    get('sent').value=b.sent?'yes':'no';
    get('total').value=amount(b.total);
    get('paid').value=b.paid?amount(b.paid):'';
    const settle=node.querySelector('[data-settle]'),remove=node.querySelector('[data-remove]');
    pdf(get('pdf'),node.querySelector('.pdf-link'),b.pdf);
    function values(){
      const val=k=>get(k).value.trim();
      const total=cents(val('total')),paid=cents(val('paid')||'0');
      return {sent:val('sent')==='yes',ref:val('ref'),total,paid,due:val('due'),
        reminder:total&&paid===total?'':val('reminder'),deal:val('deal'),pdf:val('pdf')};
    }
    function update(){
      const v=values();
      const paid=v.total&&v.paid===v.total;
      const title=[v.ref||v.deal||'Nouvelle facture',v.total?label(v):'',v.total?money(v.total):''].filter(Boolean);
      if(v.paid&&!paid)title.push('Reste '+money(v.total-v.paid));
      node.querySelector('summary').textContent=title.join(' · ');
      for(const item of node.querySelectorAll('[data-sent]'))item.hidden=!v.sent&&!v.paid&&!v.due&&!v.reminder;
      get('reminder').disabled=!!paid;
      settle.hidden=!v.sent||!v.total||paid||client.archived;
    }
    settle.onclick=()=>{get('paid').value=get('total').value;update();dirty();};
    remove.hidden=!newLine;
    remove.onclick=()=>{node.remove();dirty();};
    node.oninput=update;
    node.read=()=>{
      const v=values();
      const fail=msg=>{node.open=$('billing').open=true;throw Error(msg);};
      if(!v.total||v.paid===null||v.paid>v.total)fail('Vérifie le montant et la somme déjà reçue.');
      if(v.sent&&!v.ref)fail('Indique la référence de la facture envoyée.');
      if(!v.sent&&(v.due||v.reminder||v.paid))fail('Une facture à préparer ne peut pas avoir de paiement, de rappel ou d’échéance. Vérifie son état.');
      if(v.reminder&&v.due&&v.reminder<=v.due)fail('Choisis un rappel après l’échéance.');
      return v;
    };
    node.open=newLine;
    $('bills').append(node);
    update();
    if(newLine)get('total').focus();
  }
  $('new-bill').onclick=()=>{
    makeBill({sent:false,ref:'',total:null,paid:0,deal:field('subject').value.trim()||field('quote').value.trim(),
      due:'',reminder:'',pdf:''},true);
    dirty();
  };
  $('new-deal').onclick=()=>{
    if(['subject','quote','pdf','stage','amount'].some(k=>field(k).value!==(k==='amount'?amount(client.amount):client[k]))){
      $('warning').textContent='Enregistre les changements de l’affaire avant d’en démarrer une autre.';
      $('warning').hidden=false;return;
    }
    renewed=true;
    for(const k of ['subject','amount','quote','pdf','action','date'])field(k).value='';
    field('pdf').onchange();
    field('stage').value='Premier contact';
    $('quote').open=false;
    $('new-deal').hidden=true;
    field('subject').focus();
    dirty();
  };
  function reset(c,showBills){
    client=c;renewed=false;pdfs=null;session++;
    field('subject').value=c.subject;
    field('quote').value=c.quote;
    $('quote').open=false;
    $('quote').querySelector('summary').textContent=c.quote?'Devis · '+c.quote:'Référence et PDF du devis';
    pdf(field('pdf'),$('quote-link'),c.pdf);
    $('new-deal').hidden=c.archived||!closed(c.stage);
    $('billing').open=!!showBills;
    $('billing').querySelector('summary').textContent='Facturation'+(c.bills.length?' · '+c.bills.length:'');
    $('new-bill').hidden=c.archived;
    $('bills').replaceChildren();
    for(const b of c.bills)makeBill(b);
    $('past').hidden=!c.past.length;
    $('past').open=false;
    $('past').querySelector('summary').textContent='Affaires précédentes · '+c.past.length;
    $('past-list').replaceChildren(...[...c.past].reverse().map(a=>{
      const p=el('p','',[dateLabel(a.when),a.subject,a.stage,a.quote,money(a.amount)].filter(Boolean).join(' · '));
      if(a.pdf)p.append(' ',link(a.pdf));
      return p;
    }));
    $('free-notes').hidden=!c.notes;
    $('free-notes').open=false;
    $('free-notes').querySelector('p').textContent=c.notes;
  }
  function apply(c,changes){
    if(renewed){
      const {subject,quote,pdf,amount,stage}=client;
      c.past=[...client.past,{subject,quote,pdf,amount,stage,when:day()}];
      changes.push('Nouvelle affaire. Affaire précédente conservée.');
    }
    for(const [k,text] of [['subject','Affaire'],['quote','Devis'],['pdf','PDF du devis']]){
      c[k]=field(k).value.trim();
      if(c[k]!==client[k])changes.push(text+' · '+(c[k]||'Retiré'));
    }
    c.bills=Array.from($('bills').children,(node,i)=>{
      const b=node.read(),old=client.bills[i];
      if(!old||Object.keys(b).some(k=>b[k]!==old[k]))changes.push([b.ref||b.deal||'Facture',label(b),
        money(b.total),'Reçu '+money(b.paid),b.due?'Échéance '+dateLabel(b.due):'',b.reminder?'Rappel '+dateLabel(b.reminder):''].filter(Boolean).join(' · '));
      return b;
    });
  }
  return {reset,apply,display,reminder,label};
}
