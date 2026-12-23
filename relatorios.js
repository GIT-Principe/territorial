'use strict';
const $=s=>document.querySelector(s);
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function info(message,error=false){const box=$('#report-notice');box.textContent=message;box.style.color=error?'#B91C1C':'#087453';}
async function preparedFetch(url,options={}){return HCHttp.fetchPrepared(url,options,{onPending:state=>info(state.message||'Sincronizando dados da PontoTel…')});}
async function api(url,method='GET',payload){const headers={};const auth=sessionStorage.getItem('hc_admin_token');if(auth)headers.authorization=`Bearer ${auth}`;if(payload!==undefined)headers['content-type']='application/json';const options={method,headers,body:payload===undefined?undefined:JSON.stringify(payload)},res=await (method==='GET'?preparedFetch(url,options):fetch(url,options));
 const result=await HCHttp.readJson(res);if(!res.ok)throw Error(result.error||result.reason||`HTTP ${res.status}`);return result;}
function params(){return new URLSearchParams({inicio:$('#report-from').value,fim:$('#report-to').value,testes:$('#report-tests').checked?'1':'0'});}
async function refresh(){const result=await api(`/api/relatorios/status?${params()}`);$('#report-stats').innerHTML=`<div><strong>${result.records}</strong><span>Registros recebidos</span></div><div><strong>${result.days}</strong><span>Dias com dados</span></div><div><strong>${result.complete}</strong><span>Entrada e saída</span></div><div><strong>${result.withJustifications}</strong><span>Com justificativas recebidas</span></div><div><strong>${result.withPendingJustifications||0}</strong><span>Com justificativas pendentes</span></div><div><strong>${result.withoutPointData}</strong><span>Sem dados de batida</span></div>`;info('Dados do relatório atualizados.');
}
async function download(){const query=params();const t=sessionStorage.getItem('hc_admin_token');const headers=t?{authorization:`Bearer ${t}`}:{},res=await preparedFetch(`/api/relatorios/excel?${query}`,{headers});await HCHttp.requireSpreadsheet(res);
 const file=(res.headers.get('content-disposition')||'').match(/filename="([^"]+)"/)?.[1]||'relatorio-ponto.xlsx';const bytes=await res.blob();const address=URL.createObjectURL(bytes),a=document.createElement('a');a.href=address;a.download=file;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(address),15000);info(`Arquivo ${file} gerado com os dados recebidos.`);
}
const now=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});$('#report-from').value=`${now.slice(0,8)}01`;$('#report-to').value=now;
$('#report-form').addEventListener('submit',async e=>{e.preventDefault();try{await download();}catch(err){info(err.message,true);}});
for(const input of ['#report-from','#report-to','#report-tests'])$(input).addEventListener('change',()=>refresh().catch(err=>info(err.message,true)));
refresh().catch(err=>info(err.message,true));
let weeklyRequest=0,weeklyDownloading=false;
$('#weekly-report-date').value=now;
function weeklyParams(){const date=$('#weekly-report-date').value;if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Selecione uma data da semana.');return new URLSearchParams({data:date});}
async function refreshWeekly(){
 const request=++weeklyRequest,result=await api(`/api/relatorios/ponto-semanal/status?${weeklyParams()}`);if(request!==weeklyRequest)return;
 const format=value=>value.split('-').reverse().join('/');$('#weekly-period').textContent=`${format(result.from)} a ${format(result.to)} · segunda a domingo`;
 $('#weekly-report-stats').innerHTML=[[result.occurrenceCount,'Ocorrências distintas'],[result.received,'Com justificativa recebida'],[result.pending,'Aguardando resposta'],[result.recurrenceCount,'Colaboradores reincidentes']].map(([value,label])=>`<div><strong>${escape(value)}</strong><span>${escape(label)}</span></div>`).join('');
 $('#weekly-report-rows').innerHTML=(result.employees||[]).map(row=>`<tr><td>${escape(row.name)}</td><td>${escape(row.unit)}</td><td>${escape(row.occurrenceCount)}</td><td>${escape(row.dayCount)}</td><td>${row.isRecurrent?`<strong>REINCIDÊNCIA · ${escape(row.occurrenceCount)} ocorrências em ${escape(row.dayCount)} dias</strong>`:'—'}</td></tr>`).join('')||'<tr><td colspan="5">Nenhuma ocorrência para conferência nesta semana.</td></tr>';
 info('Resumo semanal atualizado.');
}
async function downloadWeekly(kind){
 if(weeklyDownloading)return;weeklyDownloading=true;const controls=$('#weekly-report-form').querySelectorAll('input,button');controls.forEach(control=>control.disabled=true);
 try{const token=sessionStorage.getItem('hc_admin_token'),res=await preparedFetch(`/api/relatorios/ponto-semanal/${kind}?${weeklyParams()}`,{headers:token?{authorization:`Bearer ${token}`}:{}});
 if(kind==='excel')await HCHttp.requireSpreadsheet(res);else if(!res.ok||res.redirected||!(res.headers.get('content-type')||'').startsWith('application/zip')){const error=await HCHttp.readJson(res);throw Error(error.error||'Não foi possível gerar as imagens semanais.');}
 const file=(res.headers.get('content-disposition')||'').match(/filename="([^"]+)"/)?.[1]||`resumo-semanal.${kind==='excel'?'xlsx':'zip'}`,address=URL.createObjectURL(await res.blob()),anchor=document.createElement('a');anchor.href=address;anchor.download=file;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(address),15000);info(`Arquivo ${file} gerado.`);
 }finally{weeklyDownloading=false;controls.forEach(control=>control.disabled=false);}
}
$('#weekly-report-date').addEventListener('change',()=>refreshWeekly().catch(error=>info(error.message,true)));
$('#weekly-report-form').addEventListener('submit',event=>{event.preventDefault();downloadWeekly('excel').catch(error=>info(error.message,true));});
$('#weekly-images-download').addEventListener('click',()=>downloadWeekly('imagens').catch(error=>info(error.message,true)));
window.addEventListener('weekly-report-selected',()=>refreshWeekly().catch(error=>info(error.message,true)));
