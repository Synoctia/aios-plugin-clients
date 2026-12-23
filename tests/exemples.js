'use strict';
function civil(d){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function day(delta=0){
  const d=new Date();
  d.setDate(d.getDate()+delta);
  return civil(d);
}
const empty={name:'',person:'',phone:'',email:'',stage:'Premier contact',amount:null,action:'',date:'',archived:false};
// Entreprises et contacts entièrement fictifs, réservés aux tests.
function examples(){
  return [
    ['Client fictif Alpha','Contact A','Devis envoyé',180000,'Relancer le devis de refonte',-2,'Devis envoyé pour la refonte du site.'],
    ['Client fictif Bêta','Contact B','Besoin précisé',350000,'Confirmer le rendez-vous',0,'Le client souhaite une formation de deux jours.'],
    ['Client fictif Cèdre','Contact C','Devis envoyé',95000,'Faire le point sur le devis',3,'Proposition de trois ateliers envoyée.'],
    ['Client fictif Delta','Contact D','Accepté',240000,'',null,'Devis accepté. Démarrage en janvier.'],
    ['Client fictif Écho','Contact E','Premier contact',null,'Préciser le besoin',null,'Premier contact lors du salon.']
  ].map(([name,person,stage,amount,action,delta,text],i)=>({
    ...empty,id:'demo-'+i,rev:1,projects:[],name,person,stage,amount,action,date:delta==null?'':day(delta),
    events:[{when:day(-6),text,note:text}]
  }));
}

module.exports=examples;
