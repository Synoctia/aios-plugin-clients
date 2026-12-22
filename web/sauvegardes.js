'use strict';
const ClientsData=(()=>{
  function init(api,refresh){
    const $=id=>document.getElementById(id);
    const dialog=$('data-dialog'),file=$('import-file'),message=$('data-message'),confirm=$('restore');
    let draft,seq=0;
    function reset(){
      draft=null;
      seq++;
      confirm.hidden=true;
      message.textContent='';
    }
    $('data-menu').onclick=()=>{
      reset();
      file.value='';
      dialog.showModal();
    };
    $('backup').onclick=async()=>{
      try{
        const {rows}=await api();
        const blob=new Blob([JSON.stringify({format:'clients-v2',rows})],{type:'application/json'});
        const a=document.createElement('a');
        a.href=URL.createObjectURL(blob);
        a.download='clients-'+new Date().toISOString().slice(0,19).replaceAll(':','-')+'.json';
        a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      }catch(e){reset();message.textContent=e.message;}
    };
    async function preview(source){
      reset();
      const id=seq;
      try{
        const current=await api();
        const data={base:current.base,...await source()};
        const check=await api('/restaurer',data);
        if(id!==seq)return;
        draft=data;
        message.textContent='Remplacer les '+current.rows.length+' fiches actuelles par '+check.count+
          ' fiches dont '+check.archives+' en archives ? Tu pourras revenir à l’état précédent. Cette opération concerne toutes tes fiches Clients.';
        confirm.hidden=false;
      }catch(e){if(id===seq)message.textContent=e instanceof SyntaxError?'JSON illisible.':e.message;}
    }
    file.onchange=()=>{
      const selected=file.files[0];
      if(!selected)return reset();
      preview(async()=>{
        if(selected.size>1000000)throw Error('Fichier trop volumineux.');
        return {backup:JSON.parse(await selected.text())};
      });
    };
    $('undo-data').onclick=()=>{file.value='';preview(async()=>({previous:true}));};
    confirm.onclick=async()=>{
      if(!draft)return;
      const body=draft;
      reset();
      dialog.querySelector('form').inert=true;
      try{
        await api('/restaurer',{...body,confirm:true});
        await refresh();
        file.value='';
        message.textContent='Restauration terminée.';
      }catch(e){message.textContent=e.message;}
      finally{dialog.querySelector('form').inert=false;}
    };
    dialog.oncancel=e=>{if(dialog.querySelector('form').inert)e.preventDefault();};
    dialog.onclose=reset;
  }
  return {init};
})();
