// Projets+ reste facultatif. Seule la fiche client enregistre les associations.
const ClientsProjets=(()=>{
  'use strict';
  const panel=document.getElementById('projects');
  const create=document.getElementById('create-project');
  const picker=document.getElementById('project-picker');
  const attach=document.getElementById('attach');
  const info=document.getElementById('project-info');
  const list=document.getElementById('linked');
  const available=()=>Array.isArray(window.SM4RT_PAGES_PLUGINS)&&window.SM4RT_PAGES_PLUGINS.some(page=>page?.id==='projet-plus');
  let client, linked, others, catalog, request, onChange, canCreate;
  const valid=s=>typeof s==='string'&&s.length<=180&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
  function title(){
    panel.querySelector('summary').textContent='Projets liés'+(linked.length?' · '+linked.length:'');
  }
  const same=(a,b)=>a.slug===b.slug&&a.title===b.title&&a.stamp===b.stamp;
  const contains=(arr,slug)=>arr.some(item=>item.slug===slug);
  async function get(path,signal){
    const res=await fetch('/local/projet-plus'+path,{cache:'no-store',signal});
    if(!res.ok)throw Error('Projets+ indisponible.');
    return res.json();
  }
  function draw(){
    title();
    panel.hidden=!linked.length&&(!catalog||client.archived);
    list.replaceChildren();
    create.hidden=!canCreate||client.archived||!client.rev;
    for(const item of linked){
      const current=catalog?.find(p=>p.slug===item.slug);
      const known=current&&current.titre===item.title&&current.stamp&&current.stamp===item.stamp;
      const line=document.createElement('div');
      const name=document.createElement(known?'a':'span');
      name.textContent=item.title;
      if(known){
        name.href='/plugins/projet-plus/?slug='+encodeURIComponent(item.slug);
        name.target='_blank';
        name.rel='noopener';
        name.textContent+=(current.archive?' · Archivé':'')+' ↗';
        name.title='Ouvrir dans Projets+ dans un nouvel onglet';
      }else if(catalog)name.textContent+=current?.stamp?' · Lien à vérifier':' · Introuvable';
      line.append(name);
      const added=!contains(client.projects||[],item.slug);
      if(!known&&current?.stamp&&!client.archived&&!current.archive){
        const verify=document.createElement('button');
        verify.type='button';
        verify.className='btn petit';
        verify.textContent='Vérifier';
        verify.onclick=()=>{
          if(!confirm('La fiche a changé. Confirmer le lien avec « '+current.titre+' » ('+current.slug+') ?'))return;
          linked=linked.map(p=>p===item?{slug:p.slug,title:current.titre,stamp:current.stamp}:p);
          onChange();
          draw();
        };
        line.append(verify);
      }
      if(!client.archived&&(added||(catalog&&!current?.archive))){
        const remove=document.createElement('button');
        remove.type='button';
        remove.className='btn petit';
        remove.textContent=added?'Retirer':'Dissocier';
        remove.setAttribute('aria-label',remove.textContent+' '+item.title);
        remove.onclick=()=>{
          linked=linked.filter(p=>p.slug!==item.slug);
          onChange();
          draw();
        };
        line.append(remove);
      }
      list.append(line);
    }
    const choices=(catalog||[]).filter(p=>p.stamp&&!p.archive&&!others.has(p.slug)&&!contains(linked,p.slug));
    picker.replaceChildren(new Option('Choisir un projet…',''),...choices.map(p=>{
      const same=catalog.some(other=>other.slug!==p.slug&&other.titre===p.titre);
      return new Option(same?p.titre+' · '+p.slug:p.titre,p.slug);
    }));
    attach.hidden=client.archived||!choices.length;
    info.textContent=!catalog?'Projets+ indisponible. Les liens sont conservés.':
      client.archived?'Restaure cette fiche pour modifier les liens.':
      choices.length||linked.length||canCreate&&client.rev?'Enregistre la fiche pour conserver tes choix. Les projets restent inchangés.':
      'Aucun autre projet disponible.';
  }
  function reset(row,rows,changed){
    request?.abort();
    request=null;
    client=row;
    canCreate=false;
    create.hidden=true;
    create.href='/plugins/projet-plus/?nouveau=1&carnet=clients&client='+encodeURIComponent(row.id);
    linked=[...(row.projects||[])];
    others=new Set(rows.filter(c=>c.id!==row.id).flatMap(c=>(c.projects||[]).map(p=>p.slug)));
    onChange=changed;
    panel.hidden=!linked.length;
    panel.open=!!linked.length;
    catalog=null;
    title();
    list.replaceChildren();
    attach.hidden=true;
    info.textContent='';
    if(linked.length||!client.archived&&available())load();
  }
  async function load(){
    if(!available()){catalog=null;canCreate=false;draw();return;}
    if(request)return;
    const controller=new AbortController();
    request=controller;
    const {signal}=controller;
    info.textContent='Lecture des projets…';
    try{
      const timeout=AbortSignal.any([signal,AbortSignal.timeout(5000)]);
      const [data,stamps]=await Promise.all([get('',timeout),fetch('/local/clients/reperes',{signal:timeout,cache:'no-store'}).then(r=>{
        if(!r.ok)throw Error();
        return r.json();
      })]);
      if(signal.aborted)return;
      if(!Array.isArray(data.projets)||!stamps||typeof stamps!=='object')throw Error();
      canCreate=data.clients===true&&Array.isArray(data.domaines)&&data.domaines.length>0;
      const end=data.fin||['clos','abandonne'];
      catalog=data.projets.filter(p=>valid(p.slug)&&p.titre).map(p=>({
        slug:p.slug,titre:p.titre,stamp:stamps[p.slug],archive:p.archive||end.includes(p.statut)
      })).sort((a,b)=>a.titre.localeCompare(b.titre,'fr'));
    }catch{if(signal.aborted)return;catalog=null;canCreate=false;}
    finally{if(request===controller)request=null;}
    draw();
  }
  panel.ontoggle=()=>{if(panel.open&&!catalog)load();};
  picker.onchange=()=>{
    const choice=catalog?.find(p=>p.slug===picker.value);
    if(!choice||choice.archive||client.archived||contains(linked,choice.slug))return;
    linked.push({slug:choice.slug,title:choice.titre,stamp:choice.stamp});
    onChange();
    draw();
  };
  function apply(candidate,changes){
    const old=client.projects||[];
    for(const p of old)if(!contains(linked,p.slug))changes.push('Projet dissocié · '+p.title);
    for(const p of linked)if(!old.some(o=>same(o,p)))
      changes.push((contains(old,p.slug)?'Lien vérifié · ':'Projet lié · ')+p.title);
    candidate.projects=[...linked];
  }
  async function verify(candidate){
    const old=client.projects||[],next=candidate.projects||[];
    const changed=[...old.filter(p=>!contains(next,p.slug)),...next.filter(p=>!contains(old,p.slug))];
    for(const item of changed){
      let project;
      try{
        project=await get('/lire?slug='+encodeURIComponent(item.slug),AbortSignal.timeout(5000));
      }catch{
        if(!contains(next,item.slug)&&!catalog?.some(p=>p.slug===item.slug))continue;
        throw Error('Impossible de vérifier le projet. Réessaie ou annule le changement de lien.');
      }
      if(project.slug!==item.slug||(contains(next,item.slug)&&project.titre!==item.title)||project.archive!==false||
        project.verrouille!==false||!project.edition?.hash){
        throw Error('Vérifie « '+item.title+' » dans Projets+. Seul un projet modifiable et non archivé peut être lié ou dissocié.');
      }
    }
  }
  return {reset,apply,verify,reload:load};
})();
