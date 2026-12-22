'use strict';
// Mêmes règles de paiement et de rappel pour l’interface et la skill.
const FacturationClients=(()=>{
  function reminder(b){
    if(!b.sent||b.paid>=b.total)return '';
    if(b.reminder)return b.reminder;
    if(!b.due||b.due==='9999-12-31')return '';
    return new Date(Date.parse(b.due)+86400000).toISOString().slice(0,10);
  }
  function filters(day){
    return {
      open:b=>b.paid<b.total,
      draft:b=>!b.sent,
      unpaid:b=>b.sent&&b.paid<b.total,
      late:b=>b.sent&&b.paid<b.total&&!!b.due&&b.due<day,
      paid:b=>b.sent&&b.paid===b.total,
      all:()=>true
    };
  }
  function label(b,day){
    if(!b.sent)return 'À facturer';
    if(b.paid===b.total)return 'Payée';
    if(b.due&&b.due<day)return 'En retard';
    return b.paid?'Paiement partiel':'Facture envoyée';
  }
  const order=b=>reminder(b)||(b.total===b.paid?'z':b.sent?'y':'x');
  const normal=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/œ/g,'oe').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  function select(rows,filter,search,day){
    const matches=filters(day)[filter];
    const words=normal(search).split(' ').filter(Boolean);
    const entries=[];
    for(const c of rows){
      if(c.archived)continue;
      for(const b of c.bills){
        if(!matches(b))continue;
        if(words.length){
          const text=normal([c.name,c.person,c.email,c.phone,b.deal,b.ref,label(b,day),...c.projects.map(p=>p.title)].join(' '));
          const digits=c.phone.replace(/\D/g,'');
          if(!words.every(w=>text.includes(w)||digits.includes(w)))continue;
        }
        entries.push({c,b});
      }
    }
    return entries.sort((x,y)=>order(x.b).localeCompare(order(y.b))||x.c.name.localeCompare(y.c.name,'fr'));
  }
  function totals(bills,day){
    const matches=filters(day);
    const sum=test=>bills.filter(test).reduce((s,b)=>s+b.total-b.paid,0);
    return {draft:sum(matches.draft),unpaid:sum(matches.unpaid),late:sum(matches.late),
      received:bills.reduce((s,b)=>s+b.paid,0)};
  }
  return {reminder,label,select,totals,normal};
})();
if(typeof module!=='undefined')module.exports=FacturationClients;
