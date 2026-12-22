'use strict';
// Le texte après « Notes libres » appartient à l’utilisateur.
const assert=require('node:assert/strict');
const escape=s=>String(s??'').replaceAll('&','&amp;').replaceAll('|','&#124;')
  .replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('\n','<br>').replaceAll('\r','&#13;');
const decode=s=>s.replaceAll('<br>','\n').replaceAll('&#13;','\r').replaceAll('&gt;','>')
  .replaceAll('&lt;','<').replaceAll('&#124;','|').replaceAll('&amp;','&');
const money=n=>n===null?'':(n/100).toFixed(2);
function cents(s){
  if(!s)return null;
  assert.match(s,/^\d{1,9}([.,]\d{1,2})?$/);
  return Math.round(Number(s.replace(',','.'))*100);
}
const tables=[
  ['Affaires précédentes',['Affaire','Étape','Montant EUR','Devis','PDF','Clôture'],
    c=>c.past.map(a=>[a.subject,a.stage,money(a.amount),a.quote,a.pdf,a.when])],
  ['Facturation',['Affaire','État','Référence','Montant EUR','Reçu EUR','Échéance','Rappel','PDF'],
    c=>c.bills.map(b=>[b.deal,b.sent?'Envoyée':'À facturer',b.ref,money(b.total),money(b.paid),b.due,b.reminder,b.pdf])],
  ['Projets liés',['Projet','Titre','Repère'],c=>c.projects.map(p=>[p.slug,p.title,p.stamp])],
  ['Historique',['Date','Échange','Modifications'],c=>c.events.map(e=>[
    e.when,e.note||'',e.note&&e.text.startsWith(e.note)?e.text.slice(e.note.length).replace(/^\n/,''):e.text])]
];
function render(c,domain='clients'){
  const header={type:'client',domaine:domain,statut:c.archived?'archive':'actif',
    resume:c.name,cree:c.created,maj:c.updated,client_id:c.id,revision_client:c.rev,
    contact:c.person,telephone:c.phone,email:c.email,affaire:c.subject,etape:c.stage,montant:money(c.amount),
    devis:c.quote,pdf_devis:c.pdf,action_client:c.action,relance:c.date};
  const lines=['---'];
  for(const [k,v] of Object.entries(header)){
    if(v!=='')lines.push(k+': '+(typeof v==='string'&&(!/^[\p{L}\p{N}]/u.test(v)||/[#:"'\\\[\]{}]/.test(v)||k==='telephone')?JSON.stringify(v):v));
  }
  if(c.projects.length)lines.push('projet: ['+c.projects.map(p=>p.slug).join(', ')+']');
  lines.push('---','','# '+c.name);
  const line=values=>'| '+values.map(escape).join(' | ')+' |';
  for(const [heading,cols,data] of tables){
    const rows=data(c);
    if(rows.length)lines.push('','## '+heading,'',line(cols),line(cols.map(()=>'---')),...rows.map(line));
  }
  return lines.join('\n')+'\n\n## Notes libres\n'+c.notes;
}
function parse(raw,domain='clients'){
  const src=raw.replaceAll('\r\n','\n'),sep='\n## Notes libres\n',end=src.indexOf(sep);
  assert(end>0);
  const lines=src.slice(0,end).split('\n');
  assert.equal(lines.shift(),'---');
  const h=Object.create(null);
  while(lines[0]!=='---'){
    const [,k,v]=lines.shift().match(/^([a-z_]+):\s*(.*)$/);
    assert(!Object.hasOwn(h,k));
    h[k]=v.startsWith('"')?JSON.parse(v):v;
  }
  lines.shift();
  const skip=()=>{while(lines[0]==='')lines.shift();};
  skip();
  assert.equal(lines.shift(),'# '+h.resume);
  const fields=[];
  for(const [title,cols] of tables){
    skip();
    const rows=[];
    fields.push(rows);
    if(lines[0]!=='## '+title)continue;
    lines.shift();skip();
    const cells=()=>{
      const s=lines.shift();
      assert(s.startsWith('|')&&s.endsWith('|'));
      const values=s.slice(1,-1).split('|').map(v=>decode(v.trim()));
      assert.equal(values.length,cols.length);
      return values;
    };
    assert.deepEqual(cells(),cols);
    assert(cells().every(v=>/^---+$/.test(v)));
    while(lines[0]?.startsWith('|'))rows.push(cells());
  }
  skip();assert(!lines.length);
  const [past,bills,projects,events]=fields;
  const c={name:h.resume,id:h.client_id,rev:Number(h.revision_client),created:h.cree,updated:h.maj,
    person:h.contact||'',phone:h.telephone||'',email:h.email||'',archived:h.statut==='archive',
    subject:h.affaire||'',stage:h.etape,amount:cents(h.montant),quote:h.devis||'',pdf:h.pdf_devis||'',
    action:h.action_client||'',date:h.relance||'',notes:src.slice(end+sep.length),
    past:past.map(([subject,stage,m,quote,pdf,when])=>({subject,stage,amount:cents(m),quote,pdf,when})),
    bills:bills.map(([deal,state,ref,total,paid,due,reminder,pdf])=>{
      assert(['Envoyée','À facturer'].includes(state));
      return {deal,sent:state==='Envoyée',ref,total:cents(total),paid:cents(paid),due,reminder,pdf};
    }),
    projects:projects.map(([slug,title,stamp])=>({slug,title,stamp})),
    events:events.map(([when,note,change])=>({when,note,text:[note,change].filter(Boolean).join('\n')}))};
  // Ne jamais effacer silencieusement des champs ou du texte non reconnus.
  assert.equal(render(c,domain),src);
  return c;
}
module.exports={render,parse};
