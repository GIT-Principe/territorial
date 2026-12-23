'use strict';
const $=s=>document.querySelector(s);
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let page=0,limit=30,current=[],total=0,timer=null;
function toast(message,error=false){const t=$('#toast');t.textContent=message;t.classList.toggle('error',error);t.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.hidden=true,4000);}
async function request(url){const token=sessionStorage.getItem('hc_admin_token');const res=await fetch(url,{headers:token?{authorization:`Bearer ${token}`}:{}});const json=await res.json();if(!res.ok){if(res.status===401){location.reload();}throw Error(json.error||`HTTP ${res.status}`);}return json;}
async function load(){try{
  const q=new URLSearchParams({q:$('#history-search').value,kind:$('#history-kind').value,offset:page*limit,limit});
  const r=await request(`/api/historico?${q}`);current=r.events||[];total=r.total;
  $('#history-count').textContent=`${total} evento(s)`;
  $('#history-rows').innerHTML=current.length?current.map(e=>`<tr><td style="white-space:nowrap">${escape(new Date(e.at).toLocaleString('pt-BR'))}</td><td><span class="status-tag">${escape(e.kind)}</span></td><td class="units">${escape(e.caseId||'—')}</td><td>${escape(e.detail)}</td></tr>`).join(''):'<tr><td colspan="4" class="empty">Nenhum evento corresponde aos filtros.</td></tr>';
  $('#history-pagination').textContent=`${total?page*limit+1:0}–${Math.min(total,(page+1)*limit)} de ${total} · Últimos ${r.maxStored||1000} registros mantidos`;
  $('#history-prev').disabled=page===0;$('#history-next').disabled=(page+1)*limit>=total;
  const v=$('#history-kind').value;$('#history-kind').innerHTML='<option value="">Todos os tipos</option>'+(r.kinds||[]).map(k=>`<option value="${escape(k)}">${escape(k)}</option>`).join('');$('#history-kind').value=v;
}catch(err){toast(err.message,true);}}
$('#history-search').addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>{page=0;load();},350);});
$('#history-kind').addEventListener('change',()=>{page=0;load();});$('#history-refresh').addEventListener('click',load);
$('#history-prev').addEventListener('click',()=>{if(page>0){page--;load();}});$('#history-next').addEventListener('click',()=>{if((page+1)*limit<total){page++;load();}});
$('#history-csv').addEventListener('click',()=>{
  const csvCell=v=>`"${String(v??'').replaceAll('"','""')}"`;
  const rows=[['Data','Evento','Protocolo','Detalhes'],...current.map(e=>[e.at,e.kind,e.caseId||'',e.detail])];
  const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`hc-historico-pagina-${new Date().toISOString().slice(0,10)}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
load();
