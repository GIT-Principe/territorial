'use strict';
// A navegação apenas mostra os blocos existentes: não recria formulários nem salva configurações.
(()=>{
 const navigation=document.querySelector('#ti-navigation');if(!navigation)return;
 const panes=[...document.querySelectorAll('[data-workspace-pane]')],links=[...navigation.querySelectorAll('[data-workspace-link]')];
 function activate(pane){
  if(!pane)return;
  for(const item of panes)item.hidden=item!==pane;
  for(const link of links){const active=link.dataset.workspaceLink===pane.dataset.workspacePane;if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
  const link=links.find(item=>item.dataset.workspaceLink===pane.dataset.workspacePane);
  document.querySelector('#workspace-title').textContent=link.dataset.title;
  document.querySelector('#workspace-description').textContent=link.dataset.description;
 }
 function targetFromHash(hash){try{return hash?.startsWith('#')?document.getElementById(decodeURIComponent(hash.slice(1))):null;}catch{return null;}}
 function reveal(target){
  const pane=target?.closest('[data-workspace-pane]');if(!pane)return false;
  activate(pane);for(let parent=target.parentElement;parent&&parent!==pane;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
  return true;
 }
 function sync(){const target=targetFromHash(location.hash);if(!reveal(target))activate(panes[0]);}
 // O bloco é revelado antes de o navegador seguir a âncora, incluindo links internos de ajuda.
 document.addEventListener('click',event=>{
  const link=event.target.closest('a[href^="#"]');if(!link||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const target=targetFromHash(link.getAttribute('href'));if(!reveal(target))return;
  if(link.closest('#ti-navigation'))requestAnimationFrame(()=>document.querySelector('.workspace-heading').scrollIntoView({block:'start',behavior:'auto'}));
 });
 window.addEventListener('hashchange',sync);sync();
})();
