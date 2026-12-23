'use strict';
const $=s=>document.querySelector(s);
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let data={cases:[],employees:[],testAccounts:[],events:[],settings:{},metrics:{}},groups=[],reasonsDraft=[],firstLoad=true,busy=false;
let casePage=1,employeePage=1,caseEmployeeId='';
function toast(msg,isError=false){const t=$('#toast');t.textContent=msg;t.classList.toggle('error',isError);t.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.hidden=true,5000);}
async function api(url,method='GET',payload){
  const h={};if(payload!==undefined)h['content-type']='application/json';const token=sessionStorage.getItem('hc_admin_token');if(token)h.authorization=`Bearer ${token}`;
  const response=await fetch(url,{method,headers:h,body:payload===undefined?undefined:JSON.stringify(payload)});
  let result;try{result=await response.json()}catch{throw Error('Resposta inválida da API.');}
  if(!response.ok){throw Error(result.error||result.reason||`HTTP ${response.status}`);}
  return result;
}
async function run(action){if(busy)return;busy=true;try{await action();await refresh(true);}catch(e){toast(e.message,true);}finally{busy=false;}}
const statusTag=c=>c.reconciliation?.state==='resolved'||['recebida','revisada'].includes(c.status)?'ready':c.reconciliation?.state==='hold'?'wait':c.status==='complemento'?'wait':c.status==='cancelada'?'failed':'';
function renderMetrics(){
  if(!$('#metrics'))return;
  const cases=data.cases;
  const items=[['Precisam de atenção',cases.filter(c=>['aguardando','complemento'].includes(c.status)).length,'','pending'],['Aguardando resposta',cases.filter(c=>c.status==='aguardando').length,'','aguardando'],['Aguardando complemento',cases.filter(c=>c.status==='complemento').length,'','complemento'],['Respostas recebidas',cases.filter(c=>c.status==='recebida').length,'','recebida'],['Revisadas pelo RH',cases.filter(c=>c.status==='revisada').length,'','revisada']];
  $('#metrics').innerHTML=items.map(([label,num,desc,filter])=>`<button type="button" class="metric-card" data-filter="${filter}" aria-pressed="${$('#case-status').value===filter}"><small>${label}</small><strong>${num}</strong></button>`).join('');
}
function updatePagination(prefix,result){
  $(`#${prefix}-range`).textContent=`${result.start}–${result.end} de ${result.total}`;
  $(`#${prefix}-page`).textContent=`${result.number} / ${result.pages}`;
  $(`#${prefix}-prev`).disabled=result.number<=1;
  $(`#${prefix}-next`).disabled=result.number>=result.pages;
}
function syncUnitFilters(){
  for(const [selector,records] of [['#case-unit',data.cases],['#employee-unit-filter',data.employees]]){
    const input=$(selector);if(!input)continue;const chosen=input.value;
    const units=[...new Set(records.map(r=>r.unit).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    input.innerHTML='<option value="">Todas as unidades</option>'+units.map(unit=>`<option value="${escape(unit)}">${escape(unit)}</option>`).join('');
    if(units.includes(chosen))input.value=chosen;
  }
  if($('#cases-tab-count'))$('#cases-tab-count').textContent=data.cases.length;
  if($('#employees-tab-count'))$('#employees-tab-count').textContent=data.employees.length;
}
function selectWorkPanel(panel){
  if(!$('#cases-tab'))return;
  const employee=panel==='employees';$('#ocorrencias').hidden=employee;$('#funcionarios').hidden=!employee;$('#metrics').hidden=employee;
  document.querySelectorAll('[data-panel]').forEach(button=>{const active=button.dataset.panel===panel;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;});
  document.querySelectorAll('.area-nav a[href="#ocorrencias"],.area-nav a[href="#funcionarios"]').forEach(link=>{if(link.getAttribute('href')===(employee?'#funcionarios':'#ocorrencias'))link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');});
  const heading=document.querySelector('.hc-work-heading h1');if(heading)heading.textContent=employee?'Colaboradores':'Controle de ponto';
}
function reissueRequestButton(c){
  return c.canResendRequest?`<button type="button" class="btn small" data-resend-request="${escape(c.id)}">Reenviar solicitação</button>`:'';
}
function newReissueRequestId(){
  if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
  const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);
  return Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');
}
async function reissueRequest(button){
  if(busy||!confirm('Reenviar a solicitação deste protocolo? O colaborador receberá um novo menu. Respostas já informadas serão mantidas. Se uma tentativa anterior ficou sem confirmação, confira o WhatsApp antes de repetir.'))return;
  const id=button.dataset.resendRequest,key='hc_reissue_request:'+id;
  const requestId=sessionStorage.getItem(key)||newReissueRequestId();
  sessionStorage.setItem(key,requestId);
  button.disabled=true;button.textContent='Reenviando…';
  try{await run(async()=>{
    const result=await api(`/api/ocorrencias/${encodeURIComponent(id)}/reenviar-solicitacao`,'POST',{confirmation:'REENVIAR',requestId});
    if(result.sent){sessionStorage.removeItem(key);if($('#case-dialog')?.open)$('#case-dialog').close();}
    toast(result.sent?(result.alreadySent?'Esta tentativa já foi enviada.':'Solicitação reenviada no mesmo protocolo.'):(result.reason||'O reenvio não foi confirmado. Tente novamente para retomar os contatos pendentes.'),!result.sent);
  });}finally{if(document.contains(button)){button.disabled=false;button.textContent='Reenviar solicitação';}}
}
document.addEventListener('click',event=>{const button=event.target.closest('[data-resend-request]');if(button){event.preventDefault();void reissueRequest(button);}});
function renderCases(){
  if(!$('#cases'))return;
  const rows=RHLists.cases(data.cases,{query:$('#case-search').value,stage:$('#case-status').value,type:$('#case-type').value,unit:$('#case-unit').value,date:$('#case-date').value,employeeId:caseEmployeeId});
  const result=RHLists.page(rows,casePage,Number($('#case-page-size').value));casePage=result.number;
  $('#casecount').textContent=`${rows.length} ocorrência${rows.length===1?'':'s'}`;
  const chip=$('#case-employee-filter');chip.hidden=!caseEmployeeId;
  chip.innerHTML=caseEmployeeId?`<span>${escape(data.employees.find(e=>e.id===caseEmployeeId)?.name||data.cases.find(c=>c.employeeId===caseEmployeeId)?.employeeName||caseEmployeeId)}</span><button type="button" id="case-employee-clear" aria-label="Remover filtro do colaborador">×</button>`:'';
  const types={'Entrada não registrada':'Entrada','Intervalo não registrado':'Saída para almoço','Retorno de intervalo não registrado':'Retorno do almoço','Saída não registrada':'Saída'};
  $('#cases').innerHTML=result.items.length?result.items.map(c=>{
    const response={...c,...c.rhReview};
    const delivery=c.status==='cancelada'&&c.reconciliation?.state==='resolved'?'Regularizada na PontoTel':c.reconciliation?.state==='hold'&&['aguardando','complemento'].includes(c.status)?'Cobrança suspensa':c.status==='revisada'?'Cobrança encerrada':c.alertStatus==='enviado'?'Enviado':c.canRetry?'Falha no envio':c.alertStatus||'Não enviado';
    const date=String(c.date||'').split('-').reverse().join('/');
    return `<tr><td><div class="empname">${escape(c.employeeName)}</div><div class="units">${escape(c.unit)}</div></td><td><strong>${escape(types[c.type]||c.type||'Registro')}</strong>${Number.isFinite(c.bankSeconds)&&c.bankSeconds!==0?`<div class="point-sign ${c.bankSeconds>0?'positive':'negative'}">${c.bankSeconds>0?'+':'−'}${[Math.floor(Math.abs(c.bankSeconds)/3600),Math.floor(Math.abs(c.bankSeconds)/60)%60,Math.abs(c.bankSeconds)%60].map(n=>String(n).padStart(2,'0')).join(':')}</div>`:''}<div class="units" title="${escape(c.id)}">${escape(date)}${c.isSimulation?' · TESTE':''}</div></td><td><span class="status-tag ${statusTag(c)}">${escape(c.statusLabel)}</span><div class="units ${c.canRetry?'delivery-failed':''}">${escape(delivery)}</div></td><td class="response-preview">${response.reason?`<strong>${escape(response.reason)}</strong><span>${escape(response.detail||(c.status==='complemento'?'Complemento pendente':c.requiresJustification===false?'Complemento dispensado':''))}</span>`:'<span class="muted">Sem resposta</span>'}${c.rhReview?'<small>Revisado pelo RH</small>':''}</td><td><div class="action-set"><button type="button" data-action="detalhes" data-id="${escape(c.id)}">Abrir</button>${['aguardando','complemento'].includes(c.status)?`<button type="button" data-action="revisar-manual" data-id="${escape(c.id)}">Revisar manualmente</button>`:''}${c.canRetry?`<button type="button" data-action="reenviar" data-id="${escape(c.id)}">Reenviar</button>`:reissueRequestButton(c)}</div></td></tr>`;
  }).join(''):'<tr><td colspan="5" class="empty">Nenhuma ocorrência encontrada.</td></tr>';
  updatePagination('case',result);
}
function renderTestAccounts(){
  if(!$('#test-accounts'))return;
  $('#test-count').textContent=`${data.testAccounts.length} conta(s)`;
  $('#test-accounts').innerHTML=data.testAccounts.length?data.testAccounts.map(e=>`<div class="account-card" data-id="${escape(e.id)}"><label>Nome<input class="test-name" value="${escape(e.name)}" maxlength="80"></label><label>WhatsApp<input class="test-phone" value="${escape(e.phone)}" inputmode="numeric"></label><label class="check-inline"><input class="test-enabled" type="checkbox" ${e.optIn?'checked':''}> Autorizada</label><div class="account-actions"><button class="mini-button save-test" type="button">Salvar</button><button class="mini-button send-test" type="button" title="Enviar aviso para este contato">Enviar aviso</button><button class="mini-button share-test" type="button">Outra pessoa neste telefone</button><button class="mini-button danger delete-test" type="button">Excluir</button></div></div>`).join(''):'<div class="empty">Nenhuma conta de teste cadastrada.</div>';
}
function renderEmployees(){
  if(!$('#employees'))return;
  const rows=RHLists.employees(data.employees,{query:$('#employee-search').value,unit:$('#employee-unit-filter').value});
  const result=RHLists.page(rows,employeePage,Number($('#employee-page-size').value));employeePage=result.number;
  const phoneCounts=new Map();for(const e of [...data.employees,...data.testAccounts])for(const phone of new Set([e.phone,e.phoneSecondary].filter(Boolean)))phoneCounts.set(phone,(phoneCounts.get(phone)||0)+1);
  const pending=new Map();for(const c of data.cases)if(['aguardando','complemento'].includes(c.status))pending.set(c.employeeId,(pending.get(c.employeeId)||0)+1);
  $('#employees-count').textContent=data.employees.length;
  $('#employees').innerHTML=result.items.length?result.items.map(e=>`<tr data-eid="${escape(e.id)}"><td><strong>${escape(e.name)}</strong><small class="units employee-code">${escape(e.id)}</small><small class="schedule-chip ${e.workSchedule?.enabled?(e.pontotelId&&e.optIn?'active':'warn'):''}">${e.workSchedule?.enabled?(!e.pontotelId?'⚠ Sem vínculo PontoTel':!e.optIn?'⚠ WhatsApp não autorizado':(e.workSchedule?.source==='pontotel'?'● Jornada PontoTel':'● Jornada manual')):'Jornada não ativada'}</small></td><td>${escape(e.unit||'—')}</td><td>${escape(e.phone||'—')}${e.phoneSecondary?`<small class="contact-state">Segundo: ${escape(e.phoneSecondary)}</small>`:''}${[e.phone,e.phoneSecondary].some(p=>p&&phoneCounts.get(p)>1)?'<small class="contact-state">Telefone compartilhado · responder pelo protocolo</small>':''}${e.phone?`<small class="contact-state ${e.optIn?'authorized':''}">${e.optIn?'Autorizado':'Sem autorização'}</small>`:''}</td><td><button type="button" class="pending-link ${(pending.get(e.id)||0)?'has-pending':''}" data-employee-cases="${escape(e.id)}" aria-label="Ver ocorrências de ${escape(e.name)}">${pending.get(e.id)||'—'}</button></td><td><button type="button" class="btn small" data-employee-edit="${escape(e.id)}">Editar</button></td></tr>`).join(''):'<tr><td colspan="5" class="empty">Nenhum colaborador encontrado.</td></tr>';
  updatePagination('employee',result);
}
const scheduleDayLabels=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
function renderScheduleDays(schedule){
  $('#schedule-days').innerHTML=scheduleDayLabels.map((label,day)=>{
    const plan=schedule?.days?.[day],active=!!plan;
    const oldStart=plan?.breakStart?Number(plan.breakStart.slice(0,2))*60+Number(plan.breakStart.slice(3,5)):null;
    const oldEnd=plan?.breakEnd?Number(plan.breakEnd.slice(0,2))*60+Number(plan.breakEnd.slice(3,5)):null;
    const pause=plan?.pauseMinutes??(oldStart!==null&&oldEnd!==null&&oldEnd>oldStart?oldEnd-oldStart:'');
    return `<div class="schedule-day ${active?'':'inactive'}" data-weekday="${day}"><label class="schedule-weekday"><input type="checkbox" class="schedule-workday" ${active?'checked':''}><span>${label}</span></label>${['entry','exit'].map(field=>`<input type="time" class="schedule-hour" data-field="${field}" aria-label="${label}: ${field}" value="${escape(plan?.[field]||'')}" ${active?'':'disabled'}>`).join('')}<input type="number" class="schedule-hour" data-field="pauseMinutes" aria-label="${label}: duração da pausa em minutos" min="1" max="240" placeholder="60" value="${escape(pause)}" ${active?'':'disabled'}></div>`;
  }).join('');
}
function toggleScheduleSource(){
  $('#schedule-manual-fields').hidden=$('#schedule-source').value!=='manual';
}
$('#schedule-source')?.addEventListener('change',toggleScheduleSource);
$('#schedule-days')?.addEventListener('change',e=>{
  if(!e.target.matches('.schedule-workday'))return;
  const row=e.target.closest('.schedule-day'),enabled=e.target.checked;
  row.classList.toggle('inactive',!enabled);
  row.querySelectorAll('.schedule-hour').forEach(input=>input.disabled=!enabled);
});
$('#schedule-copy-weekdays')?.addEventListener('click',()=>{
  const monday=$('#schedule-days [data-weekday="1"]');
  const values=[...monday.querySelectorAll('.schedule-hour')].map(input=>input.value);
  if(!monday.querySelector('.schedule-workday').checked||!values[0]||!values[1])return toast('Primeiro informe entrada e saída da segunda-feira.',true);
  for(let day=2;day<=5;day++){
    const row=$(`#schedule-days [data-weekday="${day}"]`);
    row.querySelector('.schedule-workday').checked=true;row.classList.remove('inactive');
    row.querySelectorAll('.schedule-hour').forEach((input,index)=>{input.disabled=false;input.value=values[index]});
  }
});
function buildWorkSchedule(form){
  const days={};
  if(form.elements.scheduleSource.value==='manual')for(const row of document.querySelectorAll('#schedule-days .schedule-day')){
    if(!row.querySelector('.schedule-workday').checked)continue;
    days[row.dataset.weekday]=Object.fromEntries([...row.querySelectorAll('.schedule-hour')].filter(input=>input.value!=='').map(input=>[input.dataset.field,input.dataset.field==='pauseMinutes'?Number(input.value):input.value]));
  }
  const offDates=form.elements.scheduleOffDates.value.split(/[,;\s]+/).map(value=>value.trim()).filter(Boolean);
  return {noBreak:form.elements.scheduleNoBreak.checked,allowOutsideHours:form.elements.scheduleOutsideHours.checked,enabled:form.elements.scheduleEnabled.checked,source:form.elements.scheduleSource.value,days,pauseMinutes:form.elements.schedulePauseMinutes.value?Number(form.elements.schedulePauseMinutes.value):null,graceMinutes:Number(form.elements.scheduleGrace.value),offDates};
}
function openEmployee(id=''){
  const form=$('#employee-form'),employee=data.employees.find(e=>e.id===id);if(id&&!employee)return;
  form.reset();form.elements.id.value=employee?.id||'';form.elements.name.value=employee?.name||'';form.elements.unit.value=employee?.unit||'';form.elements.phone.value=employee?.phone||'';form.elements.phoneSecondary.value=employee?.phoneSecondary||'';form.elements.optIn.checked=employee?.optIn===true;
  const current=employee?.workSchedule;
  form.elements.scheduleEnabled.checked=current?.enabled===true;
  form.elements.scheduleNoBreak.checked=current?.noBreak===true;
  form.elements.scheduleOutsideHours.checked=current?.allowOutsideHours===true;
  form.elements.scheduleSource.value=current?.source||(current?.days&&Object.keys(current.days).length?'manual':'pontotel');
  form.elements.schedulePauseMinutes.value=current?.pauseMinutes??'';
  form.elements.scheduleGrace.value=current?.graceMinutes??20;
  form.elements.scheduleOffDates.value=(current?.offDates||[]).join(', ');
  renderScheduleDays(current);toggleScheduleSource();
  $('#schedule-link-status').textContent=employee?(employee.pontotelId?'Vínculo com a PontoTel confirmado.':'Este colaborador ainda não possui vínculo confirmado com a PontoTel. A jornada pode ser salva, mas os disparos automáticos dependem do vínculo.'):'Os disparos automáticos precisam de um colaborador vinculado à PontoTel.';
  $('#employee-dialog-title').textContent=employee?'Editar colaborador':'Novo colaborador';$('#employee-delete').hidden=!employee;$('#employee-feedback').textContent='';
  $('#employee-units').innerHTML=[...new Set(data.employees.map(e=>e.unit).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR')).map(unit=>`<option value="${escape(unit)}"></option>`).join('');
  $('#employee-dialog').showModal();
}
function renderDestinations(){
  if(!$('#destinations'))return;
  const list=data.settings.destinations||[];
  $('#destinations').innerHTML=list.length?list.map(d=>`<div class="dest-card" data-id="${escape(d.id)}"><div class="dest-head"><strong>${escape(d.name)}</strong><small>${d.type==='group'?'Grupo':'Contato'}</small><label class="check-inline"><input class="dest-active" type="checkbox" ${d.enabled?'checked':''}> Ativo</label></div><div class="target-value">${escape(d.value)}</div><div class="dest-events"><label class="check-inline"><input type="checkbox" data-event="missing" ${d.events?.missing?'checked':''}> Falta de batida</label><label class="check-inline"><input type="checkbox" data-event="justification" ${d.events?.justification?'checked':''}> Justificativas</label><label class="check-inline"><input type="checkbox" data-event="summary" ${d.events?.summary?'checked':''}> Relatório Excel</label></div><div class="dest-actions"><span class="muted">Avisos enviados apenas quando este destino estiver ativo.</span><button class="mini-button save-dest" type="button">Salvar</button><button class="mini-button danger delete-dest" type="button">Remover</button></div></div>`).join(''):'<div class="empty">Nenhum destinatário. Conecte o WhatsApp para escolher grupos ou cadastre um contato.</div>';
}
function renderReasons(){
  if(!$('#reasons'))return;
  $('#reasons').innerHTML=reasonsDraft.map((r,i)=>`<div class="reason-row" data-index="${i}" data-reason-id="${escape(r.id)}"><span class="reason-number">${i+1}</span><input class="reason-text" maxlength="100" aria-label="Motivo ${i+1}" value="${escape(r.label)}"><label class="check-inline justify-option"><input class="reason-require" type="checkbox" ${r.requiresJustification?'checked':''}> <span>Justificar</span></label><div class="reason-actions"><button type="button" data-reason="up" title="Subir" ${i===0?'disabled':''}>↑</button><button type="button" data-reason="down" title="Descer" ${i===reasonsDraft.length-1?'disabled':''}>↓</button><button type="button" data-reason="remove" title="Excluir" ${reasonsDraft.length===1?'disabled':''}>×</button></div></div>`).join('');
}
function renderBankLimit(){
  const field=$('#bank-limit');if(!field)return;
  if(!field.dataset.dirty&&!field.dataset.saving){
    const minutes=data.settings.bankToleranceMinutes??0;
    field.value=minutes;field.disabled=false;
    $('#save-bank-limit').disabled=false;
    $('#bank-limit-info').textContent=minutes?'Diferenças de até '+minutes+' min para mais ou para menos ficam dentro da tolerância.':'Com zero, qualquer diferença de saldo entra na conferência.';
  }
  if(!$('#sync-occurrences').dataset.running)$('#sync-occurrences').disabled=false;
  $('#sync-day').textContent=$('#case-date').value.split('-').reverse().join('/')||'Hoje';
}
function renderSettings(){
  const charge=$('#charge-on-incoming');if(charge){charge.checked=data.settings.chargeOnIncoming!==false;charge.disabled=false;$('#save-charge-on-incoming').disabled=false;};
  const s=data.settings;reasonsDraft=(s.reasons||[]).map((r,i)=>typeof r==='string'?{id:`motivo-${i}`,label:r,requiresJustification:true}:{id:r.id,label:r.label,requiresJustification:r.requiresJustification!==false});renderReasons();
  const ms=s.messages||{};for(const key of ['introduction','question','detail','confirmation']){const input=$(`#message-${key}`);if(input)input.value=ms[key]||'';}
  for(const [id,key] of [['send-missing','sendMissingToTargets'],['auto-forward','autoForward'],['allow-test-targets','allowSimulationToTargets']]){const input=$(`#${id}`);if(input)input.checked=s[key]===true;}
}
function dateTime(s){return s?new Date(s).toLocaleString('pt-BR'):'Ainda não';}
function renderWhats(s){
  const w=s.whatsapp,connected=w.connection==='conectado',d=w.diagnostics||{},dl=w.delivery||{},rt=w.routing||{};
  if($('#notice'))$('#notice').textContent=s.source||'';
  $('#wa-pill').textContent=connected?'● WhatsApp conectado':`● WhatsApp ${w.connection}`;$('#wa-pill').classList.toggle('good',connected);$('#wa-pill').classList.toggle('warn',!connected);if(!$('#wa-state'))return;$('#wa-state').textContent=w.connection;
  $('#wa-info').textContent=w.error||(connected?`Conectado. Envio real ${w.sendReal?'habilitado':'BLOQUEADO (modo seguro)'}.`:w.enabled?'Escaneie o QR no WhatsApp → Dispositivos conectados → Conectar dispositivo.':'Ative WEBJS_ENABLED=true no .env e reinicie.');
  const repair=$('#wa-repair');if(repair)repair.disabled=!w.canReset||w.resetting||waRepairBusy;
  const frame=$('#qr-frame');frame.innerHTML=w.qr?`<img alt="QR Code para conectar o WhatsApp" src="${w.qr}">`:`<div class="qr-placeholder">${connected?'✓':'▦'}<small>${connected?'Sessão conectada':w.connection==='erro'?'Erro de conexão':'Aguardando pareamento'}</small></div>`;
  $('#diagnostics').innerHTML=`<div><strong>Conexão e pareamento</strong></div><div>Última conexão: ${escape(dateTime(w.lastConnectedAt))}</div><div>Última interrupção: ${escape(dateTime(w.lastDisconnectedAt))} · ${escape(w.lastDisconnectReason||'sem motivo registrado')}</div><details><summary>Histórico da conexão</summary>${(w.connectionHistory||[]).slice(-10).reverse().map(item=>`<div>${escape(dateTime(item.timestamp))} · ${escape(item.state)} · ${escape(item.reason)}</div>`).join('')||'Sem histórico anterior disponível.'}</details><div><strong>Recepção de mensagens</strong></div>${d.lastReceiveLagMs!=null?`<div>Atraso até receber: ${d.lastReceiveLagMs} ms · Identificação: ${d.lastResolveMs??0} ms · Fila do contato: ${d.lastHandlerQueueMs??0} ms</div><div>Último envio (fila + rede): ${d.lastSendMs??'—'} ms · Confirmação do dispositivo: ${d.lastDeviceDeliveryMs??'—'} ms · Event loop p95: ${w.performance?.eventLoopP95Ms??'—'} ms</div><div>Envio em andamento há: ${w.performance?.outgoing?.activeForMs??0} ms · LIDs recuperados do cache: ${d.lidCacheHits||0}</div>`:''}<div>Transporte: ${d.wireReceived||0} · Eventos do Baileys: ${d.wireDecoded||0} · Sem evento: ${d.wirePending||0} · Sem conteúdo: ${d.wireContentPending||0}</div><div>Identidade recuperada do transporte: ${d.wireRecoveredIdentity||0} · Respostas offline encaminhadas: ${d.offlineRecovered||0}</div><div>Recuperações pedidas ao celular: ${d.wireRecoveryRequested||0} · Falhas na solicitação: ${d.wireRecoveryFailed||0}</div><div>Último rastreio: ${escape(d.lastTrace||"—")} · ${escape(d.lastWirePhase||"—")}</div><div>Recebidas: ${d.incoming||0} · Processadas: ${d.processed||0}</div><div>Sem identificação de número: ${d.unresolved||0} · Erros: ${d.errors||0}</div><div>Identificação pendente: ${d.deferredPending||0} · Recuperadas: ${d.deferredRecovered||0} · Expiradas: ${d.deferredExpired||0}</div><div>Última etapa do atendimento: ${escape(d.lastRoute||'—')} · Resposta: ${escape(({accepted:'Aceita pelo WhatsApp',failed:'Envio não confirmado'})[d.lastReplyOutcome]||'—')}</div>${d.waitingDecrypt!==undefined?`<div>Mensagens aguardando descriptografia: ${d.waitingDecrypt||0} · Recuperadas: ${d.recoveredDecrypt||0}</div>`:''}<div>Última recebida: ${escape(dateTime(d.lastIncomingAt))}</div>${d.lastIgnore?`<div>Último motivo de ignorar: ${escape(d.lastIgnore)}</div>`:''}${d.lastError?`<div>Último erro: ${escape(d.lastError)}</div>`:''}<div>Transcrição: ${s.transcription?.enabled?`✅ ${escape(s.transcription.provider)} — ${escape(s.transcription.model)}`:`⚠️ ${escape(s.transcription?.setup||'Indisponível')}`}</div><div>Áudios recebidos: ${s.transcription?.audio?.received||0} · Baixados: ${s.transcription?.audio?.downloaded||0} · Transcritos: ${s.transcription?.audio?.transcribed||0}</div><div>Falhas no download: ${s.transcription?.audio?.downloadErrors||0} · Falhas de transcrição: ${s.transcription?.audio?.apiErrors||0}</div><div>Última etapa de áudio: ${escape(s.transcription?.audio?.lastStage||'nenhuma')} ${s.transcription?.audio?.lastAt?'— '+escape(dateTime(s.transcription.audio.lastAt)):''}</div>${s.transcription?.audio?.lastError?`<div>Erro de áudio: ${escape(s.transcription.audio.lastError)}</div>`:''}<div class="muted">Se o terminal mostrar Bad MAC e áudios recebidos continuar em zero, a falha ocorre antes da transcrição.</div>${w.performance?`<div><strong>Desempenho do atendimento</strong></div><div>Conversas ativas: ${w.performance.incoming.active||0} · Mensagens na fila: ${w.performance.incoming.pending||0}</div><div>Respostas prioritárias aguardando: ${w.performance.outgoing.urgent||0} · Disparos aguardando: ${w.performance.outgoing.normal||0}</div><div>Última espera para responder: ${w.performance.outgoing.lastReplyWaitMs||0} ms · Último processamento: ${d.lastHandlingMs||0} ms</div><div><strong>Criptografia Signal</strong></div><div>Falhas Bad MAC: ${w.signal?.badMac||0} · Mensagens sem descriptografia: ${w.signal?.decryptFailures||0} · Sessões recuperadas: ${w.signal?.recoveredClosed||0}</div><div>Limites de retry atingidos: ${w.retryAttempts?.exhausted||0} · Reinícios de retry evitados: ${w.retryAttempts?.suppressed||0}</div><div>Último Bad MAC: ${escape(dateTime(w.signal?.lastBadMacAt))}</div>`:''}<div><strong>Entrega (desde que iniciou)</strong></div><div>Aceitas: ${dl.accepted||0} · Confirmadas no dispositivo: ${dl.delivered||0} · Lidas: ${dl.read||0}</div><div>Sem confirmação após 15 segundos: ${dl.unconfirmedAfter15s||0} (verifique o celular)</div><div>Disponíveis para retry: ${dl.retryCache?.count||0} mensagens (até ${dl.retryCache?.retentionDays||3} dias, limite ${dl.retryCache?.capacity||400})</div><div>Recuperações: ${dl.retryCache?.hits||0} · Mensagens não encontradas: ${dl.retryCache?.misses||0} · Removidas por capacidade: ${dl.retryCache?.evicted||0}</div><div><strong>Rota de envio</strong></div><div>PN verificado: ${rt.pnSent||0} · LID convertido para PN: ${rt.lidRoutedAsPn||0} · Destino bloqueado: ${rt.mismatchBlocked||0}</div><div>Última resolução: ${escape(rt.lastResolution||'nenhuma')}</div><div class="muted">Aceita para envio não significa entregue. Confirme o recebimento no WhatsApp.</div>`;
}
let waAdminTestBusy=false;
$('#wa-admin-test-load')?.addEventListener('click',async()=>{
 const feedback=$('#wa-admin-test-feedback'),select=$('#wa-admin-test-target');try{const r=await api('/api/whatsapp/teste-administrativo');select.innerHTML='<option value="">Selecione um destino</option>'+r.destinations.map(d=>`<option value="${escape(d.id)}">${escape(d.name)}</option>`).join('');feedback.textContent=`${r.destinations.length} destino(s). WhatsApp: ${r.whatsapp.connection}; envio global: ${r.whatsapp.sendReal?'ligado':'desligado'}; funcionários: ${r.employeeMessagingEnabled?'ligados':'desligados'}.`;}catch(e){feedback.textContent=e.message;}
});
for(const button of document.querySelectorAll('[data-wa-admin-test]'))button.addEventListener('click',async()=>{
 if(waAdminTestBusy)return;const select=$('#wa-admin-test-target'),feedback=$('#wa-admin-test-feedback');if(!select.value){feedback.textContent='Carregue e selecione um destino administrativo.';return;}
 if(!confirm('Enviar conteúdo fictício de teste somente para '+select.selectedOptions[0].textContent+'?'))return;
 waAdminTestBusy=true;for(const b of document.querySelectorAll('[data-wa-admin-test]'))b.disabled=true;feedback.textContent='Teste iniciado. Acompanhe [RH TX TESTE] no console.';
 try{const result=await api('/api/whatsapp/teste-administrativo','POST',{destinationId:select.value,kind:button.dataset.waAdminTest,confirmation:'TESTAR'});feedback.textContent=result.sent?'Aceito pelo WhatsApp. ID: '+(result.id||'não informado')+'. Confira o recebimento no celular.':'Falha: '+(result.reason||result.error||result.mode||'sem confirmação');}catch(e){feedback.textContent='Falha: '+e.message;}finally{waAdminTestBusy=false;for(const b of document.querySelectorAll('[data-wa-admin-test]'))b.disabled=false;}
});
let waRepairBusy=false;
$('#wa-repair')?.addEventListener('click',async()=>{
  if(waRepairBusy)return;
  if(!confirm('Desconectar o WhatsApp do HC RH, guardar um backup da sessão e gerar um novo QR Code? Envio e recebimento ficarão temporariamente indisponíveis.'))return;
  waRepairBusy=true;
  const button=$('#wa-repair'),feedback=$('#wa-repair-feedback');
  button.disabled=true;feedback.textContent='Encerrando sessão e preparando novo pareamento…';
  try{
    const result=await api('/api/whatsapp/reparear','POST',{confirmation:'DESCONECTAR'});
    feedback.textContent=(result.note||'Sessão reiniciada.')+' Aguarde o novo QR; se falhar, consulte o motivo exibido no painel.';
    await refresh(false);
  }catch(e){feedback.textContent=e.message;toast(e.message,true);}
  finally{waRepairBusy=false;button.disabled=false;}
});
let panelRevision=0;
async function refresh(all=false){const revision=++panelRevision;const [d,s]=await Promise.all([api('/api/dashboard'),api('/api/status')]);if(revision!==panelRevision)return;data=d;renderBankLimit();syncUnitFilters();renderMetrics();renderCases();renderEmployees();renderWhats(s);if($('#testar-cenarios')){renderScenarioAccounts();await loadScenarioRuns().catch(error=>{$('#scenario-feedback').textContent='Não foi possível atualizar os testes: '+error.message;});}if(all||firstLoad){renderTestAccounts();renderDestinations();renderSettings();await renderReportSettings();await renderPontotelStatus();await renderDeliveryMonitor();await loadOccurrenceStyle();await loadCharging();firstLoad=false;}}
function currentReasons(){return [...document.querySelectorAll('#reasons .reason-row')].map(row=>({id:row.dataset.reasonId,label:row.querySelector('.reason-text').value.trim(),requiresJustification:row.querySelector('.reason-require').checked}));}
function dispatchEligible(){return [...data.testAccounts,...data.employees];}
function renderDispatchList(preselected=[]){
  const all=dispatchEligible();
  $('#dispatch-list').innerHTML=all.length?all.map(e=>{
    const active=!!e.phone&&e.optIn===true;
    return `<label class="dispatch-contact ${active?'':'inactive'}"><input type="checkbox" name="dispatch-account" value="${escape(e.id)}" ${active?'':'disabled'} ${active&&preselected.includes(e.id)?'checked':''}><span class="dispatch-contact-info"><strong>${escape(e.name)}</strong><small>${e.isTest?'Conta de teste':`Colaborador · ${escape(e.unit||'Sem unidade')}`} · ${escape(e.phone||'Sem telefone')}</small></span><small class="dispatch-contact-status">${active?'Autorizado':'Sem WhatsApp autorizado'}</small></label>`;
  }).join(''):'<div class="empty">Nenhum contato cadastrado. Adicione uma conta de teste ou colaborador primeiro.</div>';
  countDispatchSelected();
}
function countDispatchSelected(){const n=document.querySelectorAll('#dispatch-list input:checked').length;$('#dispatch-selected-count').textContent=`${n} selecionado(s)`;}
function openDispatch(preselected=[]){
  $('#dispatch-date').value=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});
  $('#dispatch-restart').checked=false;$('#dispatch-notify').checked=false;$('#dispatch-feedback').textContent='';
  renderDispatchList(preselected);
  $('#dispatch-dialog').showModal();
}
$('#open-dispatch')?.addEventListener('click',()=>openDispatch());
$('#dispatch-close')?.addEventListener('click',()=>$('#dispatch-dialog').close());
$('#dispatch-cancel')?.addEventListener('click',()=>$('#dispatch-dialog').close());
$('#dispatch-list')?.addEventListener('change',countDispatchSelected);
$('#dispatch-form')?.addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;
  const ids=[...document.querySelectorAll('#dispatch-list input:checked')].map(i=>i.value);
  if(!ids.length)return toast('Selecione ao menos uma conta autorizada.',true);
  if($('#dispatch-notify').checked&&!data.settings.allowSimulationToTargets)return toast('Habilite primeiro avisos manuais para grupos nas Regras de envio.',true);
  if($('#dispatch-notify').checked&&!confirm('Enviar avisos identificados como TESTE também aos grupos e contatos selecionados?'))return;
  if($('#dispatch-restart').checked&&!confirm('Reiniciar as conversas pendentes dos selecionados? Os protocolos anteriores serão cancelados.'))return;
  const btn=$('#dispatch-submit');btn.disabled=true;busy=true;
  try{
    const result=await api('/api/ocorrencias/disparar','POST',{employeeIds:ids,date:$('#dispatch-date').value,type:$('#dispatch-type').value,restart:$('#dispatch-restart').checked,notifyTargets:$('#dispatch-notify').checked});
    const text=`${result.accepted}/${result.total} mensagem(ns) aceitas pelo canal WhatsApp. A entrega e leitura ainda precisam ser confirmadas no WhatsApp.`;
    $('#dispatch-feedback').textContent=text;
    toast(text,!result.ok);
    renderDispatchList(ids);
    await refresh(true);
  }catch(err){$('#dispatch-feedback').textContent=err.message;toast(err.message,true);}finally{busy=false;btn.disabled=false;}
});
const scenarioState={runs:[],digest:'',loading:0,busy:false,pending:null,accountsDigest:''};
function renderScenarioAccounts(){
  if(!$('#scenario-accounts'))return;
  const accounts=data.testAccounts||[],digest=JSON.stringify(accounts.map(e=>[e.id,e.name,e.phone,e.optIn]));
  if(digest===scenarioState.accountsDigest){scenarioPreview();return;}
  const selected=new Set([...document.querySelectorAll('[data-scenario-account]:checked')].map(e=>e.value));scenarioState.accountsDigest=digest;
  $('#scenario-accounts').innerHTML=accounts.length?accounts.map(e=>`<label class="scenario-account ${e.phone&&e.optIn?'':'inactive'}"><input type="checkbox" data-scenario-account value="${escape(e.id)}" ${selected.has(e.id)?'checked':''} ${e.phone&&e.optIn?'':'disabled'}><span><strong>${escape(e.name)}</strong><small>${escape(e.phone||'Sem telefone')}${e.optIn?'':' · Sem autorização'}</small></span></label>`).join(''):'<p class="helper">Cadastre primeiro as contas em Contas de teste.</p>';
  if(!$('#scenario-date').value)$('#scenario-date').value=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});scenarioPreview();
}
function scenarioInput(){return {scenario:$('#scenario-mode').value,employeeIds:[...document.querySelectorAll('[data-scenario-account]:checked')].map(e=>e.value),date:$('#scenario-date').value,types:[...document.querySelectorAll('[name="scenario-type"]:checked')].map(e=>e.value)};}
function scenarioPreview(){
  if(!$('#scenario-preview'))return;const input=scenarioInput(),accounts=input.employeeIds.map(id=>data.testAccounts.find(e=>e.id===id)).filter(Boolean),phones=new Set(accounts.map(e=>e.phone));
  let text=`${accounts.length} pessoa(s) · ${phones.size} telefone(s) · ${accounts.length*input.types.length} ocorrência(s). Preparar não envia WhatsApp.`;
  if(input.scenario!=='multiple'&&(accounts.length<2||phones.size!==1))text+=' Selecione pelo menos duas contas com o mesmo telefone.';
  if(input.scenario!=='shared'&&input.types.length<2)text+=' Escolha pelo menos dois tipos de registro.';
  $('#scenario-preview').textContent=text;
}
function renderScenarioRuns(){
  if(!$('#scenario-runs'))return;const names={multiple:'Várias ocorrências',shared:'Telefone compartilhado',combined:'Telefone compartilhado + várias ocorrências'},states={pending:'Aguardando envio',sending:'Envio em andamento ou sem confirmação',sent:'Aceito pelo WhatsApp',failed:'Falhou',finished:'Respostas concluídas'};
  $('#scenario-runs').innerHTML=scenarioState.runs.length?scenarioState.runs.map(run=>{
    const open=run.cases.some(c=>['aguardando','complemento'].includes(c.status)),sendable=!run.closedAt&&open&&run.deliveries.some(d=>['pending','failed'].includes(d.state));
    return `<article class="scenario-run" data-scenario-run="${escape(run.id)}"><div class="scenario-run-head"><div><strong>${escape(names[run.scenario]||'Teste')}</strong><small>${escape(reportShortDate(run.date))} · ${run.cases.length} ocorrência(s) · ${run.closedAt?'Encerrado':'Em acompanhamento'}</small></div><span class="count-label">TESTE</span></div><div class="scenario-deliveries">${run.deliveries.map(d=>`<span>${escape(d.phone)} · ${escape(states[d.state]||d.state)}${d.error?' · '+escape(d.error):''}</span>`).join('')}</div><div class="scenario-case-list">${run.cases.map(c=>`<div><span><strong>${escape(c.employeeName)}</strong><small>${escape(c.type)} · ${escape(c.id)}</small></span><span class="scenario-case-answer"><b>${escape(c.statusLabel)}</b>${c.reason?`<small>${escape(c.reason)}</small>`:''}${c.detail?`<small>${escape(c.detail)}</small>`:''}</span></div>`).join('')}</div><div class="scenario-run-actions">${sendable?`<button type="button" class="btn primary" data-scenario-send="${escape(run.id)}" ${scenarioState.busy?'disabled':''}>${run.deliveries.some(d=>d.state==='failed')?'Tentar envios com falha':'Enviar teste pelo WhatsApp'}</button>`:''}${!run.closedAt?`<button type="button" class="btn ghost" data-scenario-close="${escape(run.id)}" ${scenarioState.busy?'disabled':''}>Encerrar este teste</button>`:''}</div>${run.deliveries.some(d=>d.state==='sending')?'<p class="helper">Aguarde e atualize. Um envio sem confirmação não será repetido automaticamente.</p>':''}</article>`;
  }).join(''):'<p class="helper">Prepare um cenário para acompanhar a escolha da ocorrência, o motivo e a justificativa.</p>';
}
async function loadScenarioRuns(){
  if(!$('#scenario-runs'))return;const request=++scenarioState.loading,result=await api('/api/testes/cenarios');if(request!==scenarioState.loading)return;
  const digest=JSON.stringify(result.runs);if(digest!==scenarioState.digest){scenarioState.runs=result.runs||[];scenarioState.digest=digest;renderScenarioRuns();}
}
async function scenarioAction(action){
  if(busy||scenarioState.busy)return;await run(async()=>{scenarioState.busy=true;$('#scenario-fields').disabled=true;renderScenarioRuns();try{await action();await loadScenarioRuns();}finally{scenarioState.busy=false;$('#scenario-fields').disabled=false;renderScenarioRuns();}});
}
$('#scenario-form')?.addEventListener('input',()=>{scenarioState.pending=null;scenarioPreview();});
$('#scenario-form')?.addEventListener('change',()=>{scenarioState.pending=null;scenarioPreview();});
$('#scenario-form')?.addEventListener('submit',event=>{
  event.preventDefault();if(!event.currentTarget.reportValidity())return;const input=scenarioInput();if(!input.employeeIds.length)return toast('Selecione as contas de teste.',true);if(!input.types.length)return toast('Selecione os registros para testar.',true);
  if(!scenarioState.pending)scenarioState.pending={...input,runId:'teste-'+Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join('')};
  scenarioAction(async()=>{const result=await api('/api/testes/cenarios','POST',scenarioState.pending);scenarioState.pending=null;$('#scenario-feedback').textContent=`Teste preparado com ${result.run.cases.length} ocorrências. Confira abaixo e clique em Enviar teste pelo WhatsApp. Nenhuma mensagem foi enviada ao preparar.`;toast('Cenário preparado. Confira antes de enviar.');});
});
$('#scenario-runs')?.addEventListener('click',event=>{
  const send=event.target.closest('[data-scenario-send]'),close=event.target.closest('[data-scenario-close]');if(!send&&!close)return;
  scenarioAction(async()=>{const id=send?.dataset.scenarioSend||close.dataset.scenarioClose,result=await api(`/api/testes/cenarios/${encodeURIComponent(id)}/${send?'enviar':'encerrar'}`,'POST',{});$('#scenario-feedback').textContent=send?`${result.accepted}/${result.total} menu(s) aceito(s) pelo WhatsApp. Confira no celular e responda com o número da ocorrência. Grupos do RH não recebem este teste.`:'Cenário encerrado. Respostas já recebidas e outras ocorrências foram preservadas.';toast(send?'Resultado do envio atualizado.':'Cenário de teste encerrado.',send&&result.accepted!==result.total);});
});
$('#scenario-refresh')?.addEventListener('click',()=>scenarioAction(async()=>{await loadScenarioRuns();toast('Testes atualizados.');}));
const occurrenceStyle={loaded:false,loading:null,saving:false,selected:'header',messages:{},defaults:{},schema:[],drafts:new Map()};
function occurrenceStyleControls(){
  const state=occurrenceStyle;if(!$('#occurrence-message-text'))return;$('#occurrence-message-part').disabled=!state.loaded||state.saving;$('#occurrence-message-text').disabled=!state.loaded||state.saving;$('#occurrence-message-default').disabled=!state.loaded||state.saving;$('#occurrence-message-save').disabled=!state.loaded||state.saving||!state.drafts.has(state.selected);$('#occurrence-message-save').textContent=state.saving?'Salvando…':'Salvar mensagem';
}
function fillOccurrenceStyle(){
  const state=occurrenceStyle;$('#occurrence-message-part').value=state.selected;$('#occurrence-message-text').value=state.drafts.get(state.selected)??state.messages[state.selected]??state.defaults[state.selected]??'';
  const field=state.schema.find(x=>x.id===state.selected);$('#occurrence-message-variables').innerHTML=field?.variables.length?`Variáveis: ${field.variables.map(v=>`<code>${escape('{{'+v+'}}')}</code>`).join(' · ')}.${field.required.length?` Mantenha ${field.required.map(v=>`<code>${escape('{{'+v+'}}')}</code>`).join(', ')} para identificar e responder o registro.`:''}`:'Texto livre: personalize os emojis, as palavras e as quebras de linha.';
  occurrenceStyleControls();renderOccurrenceStylePreview();
}
function renderOccurrenceStylePreview(){
  if(!occurrenceStyle.loaded||!$('#occurrence-message-preview'))return;const state=occurrenceStyle,messages={...state.messages,...Object.fromEntries(state.drafts)};
  try{
    OccurrenceMessages.validate(messages);
    const date=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}),stages=['Entrada não registrada','Intervalo não registrado','Retorno de intervalo não registrado','Saída não registrada'];
    const entries=['Ana Exemplo','Bruno Exemplo'].flatMap((name,index)=>stages.map((type,j)=>({employeeId:'EXEMPLO-'+index,name,date,type,number:index*4+j+1}))),values={nome:'Ana Exemplo',data:date,tipo:stages[0],protocolo:'OC-EXEMPLO1'},reasons=data.settings.reasons||[{label:'Esqueci de registrar'},{label:'Estava em atendimento externo'},{label:'Problema no aplicativo'}];
    const motivos=reasons.map((r,i)=>OccurrenceMessages.emoji(i+1)+' '+(typeof r==='string'?r:r.label)).join('\n'),stage=$('#occurrence-message-stage').value;let bubbles=[];
    if(stage==='menu')bubbles=[OccurrenceMessages.menu(entries,{messages})];
    else if(stage==='bankBalance')bubbles=[OccurrenceMessages.render('bankBalance',{...values,data:OccurrenceMessages.date(date),horas_previstas:'08:00:00',horas_trabalhadas:'08:30:00',diferenca:'00:30:00',direcao:'a mais',saldo:'+00:30:00'},messages)];
    else if(stage==='selection')bubbles=[OccurrenceMessages.selection({...values,pergunta:'*Qual foi o motivo?*',motivos},messages)];
    else if(stage==='detail')bubbles=[OccurrenceMessages.response({...values,resposta:'Motivo registrado: *Esqueci de registrar*.\n\nDescreva o que aconteceu por texto ou áudio.'},messages)];
    else{const pending=entries.slice(1).map((entry,i)=>({...entry,number:i+1}));bubbles=['✅ Sua justificativa foi registrada. As demais ocorrências continuam abertas.',OccurrenceMessages.render('remaining',{quantidade:pending.length},messages)+'\n\n'+OccurrenceMessages.menu(pending,{messages})];}
    $('#occurrence-message-preview').innerHTML=bubbles.map((text,index)=>`<div class="occurrence-chat-bubble"><small>${stage==='complete'?(index?'Próximas ocorrências · nova mensagem':'Confirmação · primeira mensagem'):'Mensagem do bot'}</small><div>${escape(text).replace(/\*([^*\n]+)\*/g,'<strong>$1</strong>').replace(/_([^_\n]+)_/g,'<em>$1</em>').replace(/\n/g,'<br>')}</div></div>`).join('');
  }catch(error){$('#occurrence-message-preview').textContent='Complete a edição para visualizar: '+error.message;}
}
async function loadOccurrenceStyle(){
  const state=occurrenceStyle;if(!$('#occurrence-message-editor')||state.loaded)return;if(state.loading)return state.loading;
  state.loading=(async()=>{try{const result=await api('/api/configuracoes/mensagens-ocorrencias');state.messages=result.messages;state.defaults=result.defaults;state.schema=result.schema;state.loaded=true;$('#occurrence-message-part').innerHTML=state.schema.map(field=>`<option value="${escape(field.id)}">${escape(field.label)}</option>`).join('');fillOccurrenceStyle();$('#occurrence-message-feedback').textContent='Salvar muda os próximos menus. A prévia não envia mensagens.';}catch(error){$('#occurrence-message-feedback').textContent='Não foi possível carregar o editor: '+error.message;}finally{state.loading=null;occurrenceStyleControls();}})();return state.loading;
}
$('#occurrence-message-editor')?.addEventListener('toggle',()=>{if($('#occurrence-message-editor').open)void loadOccurrenceStyle();});
$('#occurrence-message-part')?.addEventListener('change',()=>{occurrenceStyle.selected=$('#occurrence-message-part').value;const stage={selection:'selection',response:'detail',navigation:'selection',remaining:'complete',bankBalance:'bankBalance'}[occurrenceStyle.selected]||'menu';$('#occurrence-message-stage').value=stage;fillOccurrenceStyle();$('#occurrence-message-feedback').textContent=occurrenceStyle.drafts.has(occurrenceStyle.selected)?'Alterações ainda não salvas.':'Edite e salve esta parte da mensagem.';});
$('#occurrence-message-text')?.addEventListener('input',()=>{const state=occurrenceStyle,value=$('#occurrence-message-text').value;if(value===(state.messages[state.selected]??state.defaults[state.selected]))state.drafts.delete(state.selected);else state.drafts.set(state.selected,value);occurrenceStyleControls();renderOccurrenceStylePreview();$('#occurrence-message-feedback').textContent=state.drafts.has(state.selected)?'Alterações ainda não salvas.':'Texto salvo sem alterações.';});
$('#occurrence-message-stage')?.addEventListener('change',renderOccurrenceStylePreview);
$('#occurrence-message-default')?.addEventListener('click',()=>{const state=occurrenceStyle,value=state.defaults[state.selected];if(value===state.messages[state.selected])state.drafts.delete(state.selected);else state.drafts.set(state.selected,value);fillOccurrenceStyle();$('#occurrence-message-feedback').textContent='Texto padrão carregado na edição. Salve para aplicar.';});
$('#occurrence-message-save')?.addEventListener('click',async()=>{
  const state=occurrenceStyle,id=state.selected;if(!state.loaded||state.saving||!state.drafts.has(id))return;const patch={[id]:state.drafts.get(id)};
  try{OccurrenceMessages.validate(patch,state.messages);}catch(error){$('#occurrence-message-feedback').textContent=error.message;return;}
  state.saving=true;occurrenceStyleControls();try{const result=await api('/api/configuracoes/mensagens-ocorrencias','PATCH',{messages:patch});state.messages=result.messages;state.drafts.delete(id);fillOccurrenceStyle();$('#occurrence-message-feedback').textContent='Mensagem salva. Nenhuma mensagem foi enviada.';}catch(error){$('#occurrence-message-feedback').textContent='Não foi possível salvar: '+error.message;}finally{state.saving=false;occurrenceStyleControls();}
});
let chargingLoaded=false,chargingLoading=null,chargingDirty=false;
async function loadCharging(){if(!$('#charging-form')||chargingLoaded&&chargingDirty)return;if(chargingLoading)return chargingLoading;chargingLoading=(async()=>{try{const result=await api('/api/configuracoes/cobrancas'),p=result.policy;$('#charging-enabled').checked=p.enabled;$('#charging-delay').value=p.firstDelayMinutes===null?'none':String(p.firstDelayMinutes);$('#charging-max').value=String(p.maxContacts);$('#charging-next').value=p.nextDayAt;$('#charging-from').value=p.contactFrom;$('#charging-to').value=p.contactTo;$('#charging-schedule').checked=p.respectSchedule;$('#charging-rh').checked=p.escalateToRh;chargingLoaded=true;}catch(error){$('#charging-feedback').textContent=error.message;}finally{chargingLoading=null;}})();return chargingLoading;}
$('#charging-form')?.addEventListener('input',()=>{chargingDirty=true;});
$('#charging-form')?.addEventListener('change',()=>{chargingDirty=true;});
$('#charging-form')?.addEventListener('submit',event=>{event.preventDefault();if(!chargingLoaded)return;const policy={enabled:$('#charging-enabled').checked,firstDelayMinutes:$('#charging-delay').value==='none'?null:Number($('#charging-delay').value),maxContacts:Number($('#charging-max').value),nextDayAt:$('#charging-next').value,contactFrom:$('#charging-from').value,contactTo:$('#charging-to').value,respectSchedule:$('#charging-schedule').checked,escalateToRh:$('#charging-rh').checked};run(async()=>{await api('/api/configuracoes/cobrancas','PATCH',{policy});$('#charging-feedback').textContent='Regra salva. Ocorrências respondidas permanecem sob responsabilidade do RH e não reiniciam a sequência.';chargingDirty=false;toast('Regra de cobrança salva.');});});
$('#refresh')?.addEventListener('click',()=>run(async()=>{toast('Dados atualizados.');}));
async function saveOptions(button,operation){
  if(busy)return;
  const label=button.textContent;
  const controls=[...document.querySelectorAll('#save-options:enabled,#save-settings:enabled,#save-charge-on-incoming:enabled,#save-bank-limit:enabled')];
  busy=true;panelRevision++;controls.forEach(el=>el.disabled=true);button.textContent='Salvando…';
  try{await operation();}
  catch(error){toast(error.message,true);}
  finally{button.textContent=label;controls.forEach(el=>el.disabled=false);busy=false;}
}
async function updateOptions(payload){
  const result=await api('/api/configuracoes','PATCH',payload);
  data.settings=result.settings;
}
function beginFormSave(form,feedback){
  const dialog=form.closest('dialog'),button=form.querySelector('button[type="submit"]'),label=button.textContent;
  const controls=[...dialog.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled')];
  const preventClose=event=>event.preventDefault();
  busy=true;panelRevision++;
  dialog.addEventListener('cancel',preventClose);
  controls.forEach(el=>el.disabled=true);
  form.setAttribute('aria-busy','true');button.textContent='Salvando…';
  feedback.textContent='Salvando…';
  return ()=>{
    busy=false;dialog.removeEventListener('cancel',preventClose);
    form.removeAttribute('aria-busy');button.textContent=label;
    controls.forEach(el=>el.disabled=false);
  };
}
function openCase(id,manualFocus=false){
  const c=data.cases.find(x=>x.id===id);if(!c)return;
  const response={...c,...c.rhReview};
  const editable=['recebida','complemento'].includes(c.status);
  const manualEditable=['aguardando','complemento','revisada'].includes(c.status);
  const revisions=(c.history||[]).filter(h=>['Resposta revisada pelo RH','Ocorrência revisada manualmente pelo RH'].includes(h.event));
  $('#case-dialog-content').innerHTML=`<div class="detail-fields"><p><strong>Colaborador:</strong> ${escape(c.employeeName)} · ${escape(c.unit)}</p><p><strong>Registro:</strong> ${escape(c.type||'Não informado')} · ${escape(c.date)}</p><p><strong>Protocolo:</strong> ${escape(c.id)}</p>${Number.isFinite(c.bankSeconds)?`<p><strong>Saldo diário:</strong> ${c.bankSeconds>0?'+':'−'}${Math.abs(c.bankSeconds)/60} min</p>`:''}${c.pauseStartedAt&&c.pauseMinutes?`<p><strong>Pausa registrada:</strong> ${escape(c.pauseStartedAt)} · ${escape(c.pauseMinutes)} min · retorno previsto ${escape(c.expectedAt)}</p>`:''}<p><strong>Situação:</strong> ${escape(c.statusLabel)}</p><p><strong>Motivo:</strong> ${escape(response.reason||'Aguardando resposta')}</p><p><strong>Complemento:</strong> ${escape(response.detail||(c.requiresJustification===false?'Não solicitado para esta opção':'Ainda não recebido'))}</p><p><strong>Origem do relato:</strong> ${escape(c.status==='revisada'?'Registro administrativo do RH':c.detailSource==='audio_transcrito'?'Áudio transcrito':c.detailSource==='texto'?'Texto':c.detailSource==='dispensada'?'Não exigido':'—')}</p><p><strong>Aviso:</strong> ${escape(c.alertStatus||'—')}</p>${c.charging?`<p><strong>Cobrança:</strong> ${c.status==='revisada'?'Encerrada manualmente pelo RH':c.responseReceivedAt?'Encerrada após resposta · com o RH':c.charging.stoppedAt?'Limite atingido · '+(c.charging.owner==='rh'?'com o RH':'aguardando análise'):`${1+(c.charging.sent?.length||0)} contato(s) registrado(s)`}</p>`:''}</div>${c.canResendRequest?`<div class="notice-soft">Se o colaborador não conseguiu responder, envie a solicitação novamente mantendo o protocolo e as informações já recebidas.<br>${reissueRequestButton(c)}</div>`:''}${c.status==='recebida'&&!c.isSimulation?`<div class="notice-soft">A cobrança desta ocorrência está encerrada. Uma nova sequência exige solicitação explícita do RH.<br><button type="button" class="btn small" data-rh-request="${escape(c.id)}">Fazer nova solicitação ao colaborador</button></div>`:''}
  ${c.reconciliation?`<div class="notice-soft"><strong>Conferência PontoTel:</strong> ${escape(c.reconciliation.reason||'Jornada ou saldo atualizado.')} · ${escape(dateTime(c.reconciliation.at))}</div>`:''}${c.rhReview?`<div class="notice-soft">Revisado pelo RH em ${escape(dateTime(c.rhReview.reviewedAt))}. O relatório usa a informação revisada.</div><details class="original-response"><summary>Ver resposta original do funcionário</summary><p><strong>Motivo:</strong> ${escape(c.reason||'Não informado')}</p><p><strong>Complemento:</strong> ${escape(c.detail||'Não recebido')}</p></details>`:''}
  ${editable?`<form id="review-form" class="review-form" data-id="${escape(c.id)}"><h3>Editar informações para o relatório</h3><label>Motivo<input id="review-reason" name="reason" required maxlength="100" value="${escape(response.reason||'')}"></label>${c.status==='recebida'?`<label>Complemento do funcionário<textarea id="review-detail" name="detail" rows="4" maxlength="3000">${escape(response.detail||'')}</textarea></label>`:'<p class="helper">O complemento ainda está pendente. A revisão do motivo mantém a conversa em aberto.</p>'}<p class="helper">A resposta original será preservada. Salvar atualiza o relatório e registra a alteração no histórico.</p><div class="review-actions"><button class="btn primary" type="submit">Salvar revisão do RH</button></div><div id="review-feedback" role="status" aria-live="polite"></div></form>`:''}
  ${manualEditable?`<form id="manual-review-form" class="review-form" data-id="${escape(c.id)}"><h3>${c.status==='revisada'?'Editar revisão manual':'Revisar manualmente e encerrar'}</h3><label>Motivo da revisão<input name="reason" required maxlength="100" placeholder="Ex.: Conferido com o colaborador" value="${escape(response.reason||'')}"></label><label>Observação do RH<textarea name="detail" required maxlength="3000" rows="4" placeholder="Descreva o que foi conferido e por que a ocorrência pode ser encerrada.">${escape(c.status==='revisada'?response.detail||'':'')}</textarea></label><p class="helper">Encerra somente este protocolo, sem enviar mensagem, alterar a batida na PontoTel ou registrar uma resposta em nome do colaborador. A revisão ficará no relatório e no histórico.</p><div class="review-actions"><button type="submit" class="btn primary">${c.status==='revisada'?'Salvar revisão manual':'Salvar e encerrar pendência'}</button></div><div id="manual-review-feedback" role="status" aria-live="polite"></div></form>`:''}
  ${revisions.length?`<details class="review-history"><summary>Histórico de revisões do RH (${revisions.length})</summary>${revisions.map(h=>`<article><strong>${escape(dateTime(h.at))}</strong><p>Motivo: ${escape(h.review?.reason||'—')}</p><p>Complemento: ${escape(h.review?.detail||'Ainda pendente')}</p></article>`).join('')}</details>`:''}`;
  if(!$('#case-dialog').open)$('#case-dialog').showModal();
  if(manualFocus)$('#manual-review-form')?.elements.reason.focus();
}
$('#case-dialog-content')?.addEventListener('click',event=>{const button=event.target.closest('[data-rh-request]');if(!button||busy)return;if(!confirm('Solicitar um novo esclarecimento ao colaborador para este registro? A justificativa original será preservada em seu protocolo.'))return;run(async()=>{const result=await api(`/api/ocorrencias/${encodeURIComponent(button.dataset.rhRequest)}/solicitar`,'POST',{});$('#case-dialog').close();toast(result.queued?'Nova solicitação preparada para o próximo horário permitido.':'Nova solicitação enviada ao colaborador.');});});
$('#case-dialog-content')?.addEventListener('submit',async e=>{
  const form=e.target,manual=form.id==='manual-review-form';
  if(!manual&&form.id!=='review-form')return;
  e.preventDefault();if(busy)return;
  if(manual&&!confirm('Salvar a revisão manual e encerrar as cobranças deste protocolo? Nenhuma resposta será atribuída ao colaborador.'))return;
  const id=form.dataset.id,payload={reason:form.elements.reason.value};
  if(form.elements.detail)payload.detail=form.elements.detail.value;
  const feedback=$(manual?'#manual-review-feedback':'#review-feedback'),finish=beginFormSave(form,feedback);
  try{
    const result=await api(`/api/ocorrencias/${encodeURIComponent(id)}/${manual?'revisao-manual':'revisao'}`,'PATCH',payload);
    const index=data.cases.findIndex(c=>c.id===id);
    if(index>=0)data.cases[index]=result.case;
    renderCases();renderMetrics();renderEmployees();
    if(manual){$('#case-dialog').close();toast('Revisão manual salva. Pendência encerrada.');}
    else{
      const dialog=$('#case-dialog'),scroll=dialog.scrollTop;
      openCase(id);dialog.scrollTop=scroll;
      $('#review-feedback').textContent='Revisão salva. Os novos relatórios já usam esses dados.';
      toast('Revisão salva.');
    }
  }catch(error){feedback.textContent=error.message;feedback.scrollIntoView({block:'nearest'});}
  finally{finish();}
});
$('#case-dialog-close')?.addEventListener('click',()=>$('#case-dialog').close());
$('#bank-limit')?.addEventListener('input',event=>{
  event.target.dataset.dirty='1';$('#bank-limit-info').textContent='Salve para aplicar a nova tolerância.';
});
$('#bank-limit-form')?.addEventListener('submit',event=>{
  event.preventDefault();
  const field=$('#bank-limit'),minutes=field.valueAsNumber;
  if($('#sync-occurrences').dataset.running||busy)return toast('Aguarde a operação em andamento.',true);
  saveOptions($('#save-bank-limit'),async()=>{
    field.disabled=true;field.dataset.saving='1';
    try{
      await updateOptions({bankToleranceMinutes:minutes});
      delete field.dataset.dirty;toast('Tolerância salva em '+minutes+' min.');
    }finally{field.disabled=false;delete field.dataset.saving;renderBankLimit();}
  });
});
$('#sync-occurrences')?.addEventListener('click',async event=>{
  const button=event.currentTarget,feedback=$('#sync-feedback'),label=button.querySelector('span');
  if(button.dataset.running)return;
  if($('#bank-limit').dataset.dirty||$('#bank-limit').dataset.saving)return toast('Salve a tolerância antes de sincronizar.',true);
  const filter=$('#case-date');
  if(!filter.reportValidity())return;
  button.disabled=true;button.dataset.running='1';label.textContent='Sincronizando…';
  feedback.textContent='Consultando a PontoTel…';feedback.classList.remove('has-error');
  try{
    const path='/api/ocorrencias/sincronizar';
    let job=await api(path,'POST',filter.value?{date:filter.value}:{});
    const day=job.date.split('-').reverse().join('/');
    while(job.running){
      feedback.textContent='Consultando '+day+(job.total?' · '+job.completed+' de '+job.total+' colaboradores':'…');
      await new Promise(resolve=>setTimeout(resolve,1000));
      job=await api(path+'?id='+encodeURIComponent(job.id));
    }
    if(job.error)throw Error(job.error);
    feedback.textContent=day+' · Jornadas conferidas: '+job.checked+' · Novas: '+job.created+' · Atualizadas: '+job.updated+' · Regularizadas: '+job.resolved+' · Suspensas: '+job.held+'.'+(job.skipped?' Dados incompletos de '+job.skipped+' colaborador(es). Registros anteriores preservados.':'');
    casePage=1;
    try{await refresh(false);}catch{toast('Sincronização concluída. Atualize a página para rever os dados.',true);}
  }catch(error){feedback.classList.add('has-error');feedback.textContent=error.message;}
  finally{delete button.dataset.running;button.disabled=false;label.textContent='Sincronizar ocorrências';}
});
function refreshCaseFilters(){if($('#sync-day'))$('#sync-day').textContent=$('#case-date').value.split('-').reverse().join('/')||'Hoje';casePage=1;renderCases();renderMetrics();}
$('#case-search')?.addEventListener('input',refreshCaseFilters);
for(const id of ['case-status','case-type','case-unit','case-date','case-page-size'])$(`#${id}`)?.addEventListener('change',refreshCaseFilters);
function resetCases(){for(const id of ['case-search','case-status','case-type','case-unit','case-date'])$(`#${id}`).value='';caseEmployeeId='';refreshCaseFilters();}
$('#case-reset')?.addEventListener('click',resetCases);
$('#case-employee-filter')?.addEventListener('click',e=>{if(e.target.closest('#case-employee-clear')){caseEmployeeId='';refreshCaseFilters();}});
$('#case-prev')?.addEventListener('click',()=>{casePage--;renderCases();});$('#case-next')?.addEventListener('click',()=>{casePage++;renderCases();});
$('#metrics')?.addEventListener('click',e=>{const button=e.target.closest('[data-filter]');if(!button)return;selectWorkPanel('cases');$('#case-status').value=$('#case-status').value===button.dataset.filter?'':button.dataset.filter;refreshCaseFilters();});
document.querySelector('.work-tabs')?.addEventListener('click',e=>{const button=e.target.closest('[data-panel]');if(button)selectWorkPanel(button.dataset.panel);});
document.querySelector('.work-tabs')?.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const next=e.key==='Home'?'cases':e.key==='End'?'employees':$('#cases-tab').getAttribute('aria-selected')==='true'?'employees':'cases';selectWorkPanel(next);$(`#${next==='cases'?'cases':'employees'}-tab`).focus();});
for(const [anchor,panel] of [['#funcionarios','employees'],['#ocorrencias','cases']])document.querySelectorAll(`a[href="${anchor}"]`).forEach(a=>a.addEventListener('click',()=>selectWorkPanel(panel)));
if(location.hash==='#funcionarios')selectWorkPanel('employees');
if($('#cases-tab'))window.addEventListener('hashchange',()=>{if(location.hash==='#funcionarios'||location.hash==='#ocorrencias'||!location.hash)selectWorkPanel(location.hash==='#funcionarios'?'employees':'cases');});
$('#cases')?.addEventListener('click',e=>{const b=e.target.closest('button[data-action]');if(!b)return;const id=b.dataset.id;if(['detalhes','revisar-manual'].includes(b.dataset.action)){openCase(id,b.dataset.action==='revisar-manual');return;}run(async()=>{const r=await api(`/api/ocorrencias/${encodeURIComponent(id)}/${b.dataset.action}`,'POST',{});toast(r.sent?'Aviso reenviado pelo canal WhatsApp.':r.reason||r.error||'O reenvio não foi concluído. Consulte a T.I.');});});
$('#test-form')?.addEventListener('submit',e=>{e.preventDefault();const f=e.currentTarget;run(async()=>{await api('/api/contas-teste','POST',{name:f.elements.name.value,phone:f.elements.phone.value,optIn:true});f.reset();toast('Conta de teste criada.');});});
$('#test-accounts')?.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const row=b.closest('[data-id]');if(!row)return;const id=encodeURIComponent(row.dataset.id);if(b.classList.contains('share-test')){const account=data.testAccounts.find(e=>e.id===row.dataset.id);if(!account)return;const form=$('#test-form');form.elements.name.value='';form.elements.phone.value=account.phone;form.scrollIntoView({block:'center',behavior:'smooth'});form.elements.name.focus();toast('Informe outro nome e adicione a conta com o mesmo telefone.');return;}if(b.classList.contains('send-test')){const current=data.testAccounts.find(a=>a.id===row.dataset.id);if(current&&(row.querySelector('.test-name').value!==current.name||row.querySelector('.test-phone').value!==current.phone||row.querySelector('.test-enabled').checked!==current.optIn))return toast('Salve as alterações desta conta antes de enviar.',true);openDispatch([row.dataset.id]);return;}if(b.classList.contains('save-test'))run(async()=>{await api(`/api/contas-teste/${id}`,'PATCH',{name:row.querySelector('.test-name').value,phone:row.querySelector('.test-phone').value,optIn:row.querySelector('.test-enabled').checked});toast('Conta de teste atualizada.');});if(b.classList.contains('delete-test')&&confirm('Excluir esta conta de teste? Os protocolos concluídos permanecerão no histórico.'))run(async()=>{await api(`/api/contas-teste/${id}`,'DELETE');toast('Conta de teste excluída.');});});
$('#employee-add')?.addEventListener('click',()=>openEmployee());
$('#employee-dialog-close')?.addEventListener('click',()=>$('#employee-dialog').close());
$('#employee-search')?.addEventListener('input',()=>{employeePage=1;renderEmployees();});
for(const id of ['employee-unit-filter','employee-page-size'])$(`#${id}`)?.addEventListener('change',()=>{employeePage=1;renderEmployees();});
$('#employee-reset')?.addEventListener('click',()=>{$('#employee-search').value='';$('#employee-unit-filter').value='';employeePage=1;renderEmployees();});
$('#employee-prev')?.addEventListener('click',()=>{employeePage--;renderEmployees();});$('#employee-next')?.addEventListener('click',()=>{employeePage++;renderEmployees();});
$('#employee-form')?.addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;const form=e.currentTarget,id=form.elements.id.value;
  const payload={name:form.elements.name.value,unit:form.elements.unit.value,phone:form.elements.phone.value,phoneSecondary:form.elements.phoneSecondary.value,optIn:form.elements.optIn.checked,workSchedule:buildWorkSchedule(form)};
  const feedback=$('#employee-feedback'),finish=beginFormSave(form,feedback);
  try{
    const {employee}=await api(id?`/api/funcionarios/${encodeURIComponent(id)}`:'/api/funcionarios',id?'PATCH':'POST',payload);
    const index=data.employees.findIndex(row=>row.id===employee.id);
    if(index<0)data.employees.push(employee);else data.employees[index]=employee;
    for(const row of data.cases)if(row.employeeId===employee.id){row.employeeName=employee.name;row.unit=employee.unit||row.unit;}
    syncUnitFilters();renderEmployees();renderCases();$('#employee-dialog').close();
    toast(id?'Colaborador atualizado.':'Colaborador cadastrado.');
  }catch(error){feedback.textContent=error.message;feedback.scrollIntoView({block:'nearest'});}
  finally{finish();}
});
$('#employee-delete')?.addEventListener('click',()=>{
  const form=$('#employee-form'),id=form.elements.id.value;if(!id||busy)return;
  if(!confirm(`Excluir ${form.elements.name.value}? As conversas pendentes serão encerradas e o histórico será preservado.`))return;
  run(async()=>{await api(`/api/funcionarios/${encodeURIComponent(id)}`,'DELETE');$('#employee-dialog').close();toast('Colaborador excluído.');});
});
$('#employees')?.addEventListener('click',e=>{
  const edit=e.target.closest('[data-employee-edit]');if(edit){openEmployee(edit.dataset.employeeEdit);return;}
  const cases=e.target.closest('[data-employee-cases]');if(cases){resetCases();caseEmployeeId=cases.dataset.employeeCases;if(data.cases.some(c=>c.employeeId===caseEmployeeId&&['aguardando','complemento'].includes(c.status)))$('#case-status').value='pending';selectWorkPanel('cases');refreshCaseFilters();}
});
let reportDestinations=[],reportSettingsDirty=false,reportSettingsSaving=false;
const reportNames={ponto:'Ponto · Sidney','ponto-semanal':'Resumo semanal do ponto · reincidências','banco-mensal':'Banco de horas · Mensal',prazos:'Contratos, faltas, atestados e exames',faltas:'Faltas · Sidney'};
const reportMessageState={loaded:false,loading:null,saving:false,selected:'ponto',messages:{},defaults:{},variables:[],drafts:new Map()};
function reportShortDate(value){return /^\d{4}-\d{2}-\d{2}$/.test(value||'')?value.split('-').reverse().join('/'):'';}
function reportGrace(value){if(value===null||value===undefined||value==='')return 60;const number=Number(value);return Number.isInteger(number)&&number>=0&&number<=240?number:60;}
function lockReportSettings(){document.querySelectorAll('#report-settings input, #report-settings select, #report-settings button').forEach(control=>control.disabled=reportSettingsSaving);}
async function renderReportSettings(){
  if(!$('#report-settings'))return;
  const today=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});if(!$('#report-date').value)$('#report-date').value=today;
  const result=await api('/api/relatorios/agendamentos');reportDestinations=result.destinations||[];
  if(!reportSettingsDirty&&!reportSettingsSaving){
    renderScheduleRules(result.schedules);if($('#report-summary-image'))$('#report-summary-image').checked=result.summaryImage===true;
  }
  await loadReportMessages();
}
function renderScheduleRules(rules){
  const weeklyReferences=rule=>rule.id==='ponto-semanal'?`<option value="previous_week" ${rule.reference==='previous_week'?'selected':''}>Semana anterior completa (seg–dom)</option><option value="same_day" ${rule.reference==='same_day'?'selected':''}>Semana atual</option>`:null;
  $('#report-schedules').innerHTML=rules.map(rule=>`<article class="schedule-row" data-schedule="${escape(rule.id)}" data-schedule-id="${escape(rule.scheduleId||rule.id)}" data-start-date="${escape(rule.startDate||'')}" data-closing-grace="${reportGrace(rule.closingGraceMinutes)}"><label class="schedule-enabled"><input type="checkbox" class="schedule-active" ${rule.enabled?'checked':''}><span><strong>${escape(reportNames[rule.id]||rule.id)}</strong>${rule.startDate?`<small class="schedule-start-date">Início em ${escape(reportShortDate(rule.startDate)||rule.startDate)}</small>`:''}</span></label><label>Frequência<select class="schedule-frequency">${rule.id==='ponto-semanal'?'':`<option value="daily" ${rule.frequency==='daily'?'selected':''}>Diária</option>`}<option value="weekly" ${rule.frequency==='weekly'?'selected':''}>Semanal</option>${rule.id==='ponto-semanal'?'':`<option value="monthly" ${rule.frequency==='monthly'?'selected':''}>Mensal</option>`}</select></label><label>Horário<input type="time" class="schedule-time" value="${escape(rule.sendAt)}" required></label><label>Dados de referência<select class="schedule-reference">${weeklyReferences(rule)||`<option value="same_day" ${!['previous_day','previous_month'].includes(rule.reference)?'selected':''}>Mesmo dia</option><option value="previous_day" ${rule.reference==='previous_day'?'selected':''}>Dia anterior</option>${rule.id!=='ponto'?`<option value="previous_month" ${rule.reference==='previous_month'?'selected':''}>Mês anterior completo</option>`:''}`}</select></label><div class="schedule-when"><div class="schedule-days" ${rule.frequency==='weekly'?'':'hidden'}>${['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map((day,index)=>`<label><input type="checkbox" data-weekday="${index}" ${(rule.days||[]).includes(index)?'checked':''}>${day}</label>`).join('')}</div><label class="schedule-month" ${rule.frequency==='monthly'?'':'hidden'}>Dia do mês<select class="schedule-month-day">${Array.from({length:31},(_,index)=>`<option value="${index+1}" ${rule.dayOfMonth===index+1?'selected':''}>${index+1}</option>`).join('')}</select></label></div><details class="schedule-targets"><summary>Destinatários <span>${(rule.destinationIds||[]).length}</span></summary><div>${reportDestinations.length?reportDestinations.map(target=>`<label><input type="checkbox" data-report-target="${escape(target.id)}" ${(rule.destinationIds||[]).includes(target.id)?'checked':''}>${escape(target.name)}</label>`).join(''):'<span class="muted">Marque Relatório Excel em Quem recebe os avisos.</span>'}</div></details>${rule.id==='ponto'?`<label class="schedule-closing-grace">Margem após a jornada (min)<input class="schedule-grace" type="number" min="0" max="240" step="1" required value="${reportGrace(rule.closingGraceMinutes)}"><small>Saída ausente permanece pendente após a margem.</small></label>`:''}<div class="schedule-controls"><label class="schedule-first-date">A partir de (opcional)<input type="date" class="schedule-start" value="${escape(rule.startDate||'')}"></label><button type="button" class="btn small" data-add-schedule="${escape(rule.id)}">Adicionar horário/período</button>${rule.scheduleId&&rule.scheduleId!==rule.id?'<button type="button" class="btn small danger" data-remove-schedule>Remover horário</button>':''}</div></article>`).join('');
}
function reportRules(){return [...document.querySelectorAll('#report-schedules [data-schedule]')].map(row=>({id:row.dataset.schedule,...(row.dataset.scheduleId!==row.dataset.schedule?{scheduleId:row.dataset.scheduleId}:{}),enabled:row.querySelector('.schedule-active').checked,frequency:row.querySelector('.schedule-frequency').value,days:[...row.querySelectorAll('[data-weekday]:checked')].map(input=>Number(input.dataset.weekday)),dayOfMonth:Number(row.querySelector('.schedule-month-day').value),sendAt:row.querySelector('.schedule-time').value,reference:row.querySelector('.schedule-reference').value,closingGraceMinutes:row.querySelector('.schedule-grace')?Number(row.querySelector('.schedule-grace').value):reportGrace(row.dataset.closingGrace),...(row.querySelector('.schedule-start').value?{startDate:row.querySelector('.schedule-start').value}:{}),destinationIds:[...row.querySelectorAll('[data-report-target]:checked')].map(input=>input.dataset.reportTarget)}));}
function renderReportMessagePreview(){
  if(!$('#report-message-preview'))return;
  const state=reportMessageState,now=new Date(),yesterday=new Date(now.getTime()-86400000),day=yesterday.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}),month=yesterday.toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7);
  const examples={data:day,relatorio:reportNames[state.selected]||'Relatório de exemplo',registros:'34',periodo:state.selected==='ponto'?day:`01/${month.slice(5,7)}/${month.slice(0,4)} a ${day}`,atualizado_em:now.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),pendencias_saida:'3',saidas_ambiguas:'1',saidas_ausentes:'2',resumo_fechamento:'Exemplo: 31 registros com fechamento; 2 saídas ausentes e 1 saída para conferência.',modo_teste:'PRÉVIA DE EXEMPLO · SEM ENVIO'};
  if(state.selected==='ponto-semanal'){const date=new Date(now.toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'})+'T12:00:00Z'),offset=(date.getUTCDay()+6)%7;date.setUTCDate(date.getUTCDate()-offset-7);const from=date.toISOString().slice(0,10);date.setUTCDate(date.getUTCDate()+6);examples.periodo=`${reportShortDate(from)} a ${reportShortDate(date.toISOString().slice(0,10))}`;examples.registros='5';examples.resumo_fechamento='Exemplo: 3 justificativas recebidas; 2 pendentes. 1 colaborador reincidente: 5 ocorrências em 3 dias.';}
  $('#report-message-preview').textContent=$('#report-message-text').value.replace(/\{\{\s*([a-z_]+)\s*\}\}/g,(placeholder,key)=>Object.hasOwn(examples,key)?examples[key]:placeholder)||'A mensagem está vazia.';
}
function reportMessageControls(){
  if(!$('#report-message-text'))return;const state=reportMessageState;
  $('#report-message-type').disabled=state.saving;
  $('#report-message-text').disabled=!state.loaded||state.saving;
  $('#report-message-save').disabled=!state.loaded||state.saving||!state.drafts.has(state.selected);
  $('#report-message-save').textContent=state.saving?'Salvando mensagem…':'Salvar mensagem';
}
function fillReportMessageEditor(){
  const state=reportMessageState;if(!$('#report-message-type'))return;
  $('#report-message-type').value=state.selected;
  $('#report-message-text').value=state.drafts.has(state.selected)?state.drafts.get(state.selected):state.messages[state.selected]??state.defaults[state.selected]??'';
  $('#report-message-variables').innerHTML=`Variáveis disponíveis: ${state.variables.map(variable=>`<code>${escape(`{{${variable}}}`)}</code>`).join(' · ')}. Os valores são preenchidos na geração do relatório.`;
  reportMessageControls();renderReportMessagePreview();
}
async function loadReportMessages(){
  const state=reportMessageState;if(!$('#report-messages')||state.loaded)return;if(state.loading)return state.loading;
  state.loading=(async()=>{
    try{
      const result=await api('/api/relatorios/mensagens');state.messages={...(result.messages||{})};state.defaults={...(result.defaults||{})};state.variables=Array.isArray(result.variables)?result.variables:[];state.loaded=true;
      fillReportMessageEditor();$('#report-message-feedback').textContent='Edite a mensagem e salve este relatório. A prévia não envia WhatsApp.';
    }catch(error){$('#report-message-feedback').textContent=`Não foi possível carregar as mensagens: ${error.message}`;reportMessageControls();
    }finally{state.loading=null;}
  })();return state.loading;
}
async function saveReportMessage(){
  const state=reportMessageState;if(!state.loaded||state.saving||!state.drafts.has(state.selected))return;
  const id=state.selected,value=state.drafts.get(id);state.saving=true;reportMessageControls();$('#report-message-feedback').textContent='Salvando a mensagem deste relatório…';
  try{
    const result=await api('/api/relatorios/mensagens','PATCH',{messages:{[id]:value}});state.messages={...state.messages,...(result.messages||{}),[id]:result.messages?.[id]??value};
    if(result.defaults)state.defaults={...result.defaults};if(Array.isArray(result.variables))state.variables=result.variables;
    state.drafts.delete(id);fillReportMessageEditor();$('#report-message-feedback').textContent='Mensagem salva. Nenhuma mensagem enviada; os agendamentos foram preservados.';
  }catch(error){$('#report-message-feedback').textContent=`A mensagem não foi salva: ${error.message}`;
  }finally{state.saving=false;reportMessageControls();}
}
function reportDataAge(value){
  const time=new Date(value).getTime();if(!value||!Number.isFinite(time))return 'sem consulta bem-sucedida registrada';
  const minutes=Math.max(0,Math.floor((Date.now()-time)/60000));return minutes<1?'há menos de 1 min':minutes<60?`há ${minutes} min`:minutes<1440?`há ${Math.floor(minutes/60)} h e ${minutes%60} min`:`há ${Math.floor(minutes/1440)} dia(s)`;
}
async function renderDeliveryMonitor(){
  if(!$('#report-delivery-state'))return;
  const result=await api('/api/automacao/status'),sync=result.automation||{};
  const lastSent=(result.history||[]).find(row=>row.status==='sent'),interval=Number(sync.intervalMinutes),cadence=Number.isFinite(interval)&&interval>0?`${interval} min`:'não informada';
  const stats=[['Aceitos para envio',result.sent||0],['Falhas registradas',result.failed||0],['Retentativas pendentes',result.pendingRetries||0],['Último envio aceito',lastSent?pontotelDate(lastSent.at):'Ainda nenhum'],['Cadência da consulta Pontotel',sync.enabled?(cadence==='não informada'?'Não informada':`A cada ${cadence}`):`Inativa · ${cadence}`],['Última consulta bem-sucedida',pontotelDate(sync.lastSuccessAt)||'Ainda nenhuma'],['Próxima consulta prevista',pontotelDate(sync.nextRunAt)||'Sem previsão']];
  $('#report-delivery-state').innerHTML=stats.map(([label,value])=>`<div><strong>${escape(value)}</strong><span>${escape(label)}</span></div>`).join('');
  const w=result.whatsapp||'indisponível';
  $('#report-delivery-message').textContent=`WhatsApp: ${w}. Dados Pontotel: ${sync.enabled?(sync.upToDate?'consulta dentro da cadência configurada':'sincronização pendente'):'sincronização automática não configurada'}. O status aceito não garante leitura no celular.${sync.lastError?' Última falha da consulta: '+sync.lastError:''}`;
  $('#report-delivery-freshness').textContent=`Última consulta: ${reportDataAge(sync.lastSuccessAt)}. Monitor consultado em ${new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}.`;
  const pending=Object.values(result.preparation||{}).filter(item=>item.blocked);if(pending.length)$('#report-delivery-message').textContent+=' '+pending.map(item=>`${reportNames[item.reportId]||item.reportId} (${reportShortDate(item.date)}): ${item.reason}${item.nextAttemptAt?' Nova tentativa: '+pontotelDate(item.nextAttemptAt):item.notBefore?' A partir de: '+pontotelDate(item.notBefore):''}`).join(' ');
  const history=result.history||[];
  $('#report-delivery-history').innerHTML=history.length?`<table class="pontotel-month-table"><thead><tr><th>Data/hora</th><th>Relatório</th><th>Destino</th><th>Situação</th></tr></thead><tbody>${history.map(row=>`<tr><td>${escape(pontotelDate(row.at))}</td><td>${escape(reportNames[row.reportId]||row.reportId)}</td><td>${escape(row.destination||'—')}</td><td>${row.status==='sent'?escape(({delivered:'Entrega confirmada',server_ack:'Servidor confirmou; entrega pendente',accepted:'Aceito localmente; entrega pendente',failed:'WhatsApp informou falha',unknown:'Registrado; entrega não comprovada'})[row.deliveryPhase]||'Entrega não comprovada'):`Falhou: ${escape(row.error||'sem confirmação')}`}</td></tr>`).join('')}</tbody></table>`:'<p class="helper">Ainda não houve tentativas de envio nesta instalação.</p>';
}
$('#report-schedules')?.addEventListener('click',event=>{
 const add=event.target.closest('[data-add-schedule]'),remove=event.target.closest('[data-remove-schedule]');if(!add&&!remove||reportSettingsSaving)return;
 const row=event.target.closest('[data-schedule]'),rules=reportRules();
 if(add){if(rules.length>=32)return toast('Limite de 32 agendamentos.',true);const original=rules.find(r=>(r.scheduleId||r.id)===row.dataset.scheduleId);rules.push({...original,scheduleId:`${original.id}-${Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join('')}`,enabled:false});}
 else rules.splice(rules.findIndex(r=>(r.scheduleId||r.id)===row.dataset.scheduleId),1);
 reportSettingsDirty=true;renderScheduleRules(rules);toast(add?'Horário adicionado desativado. Ajuste, ative e salve.':'Horário removido da edição. Salve para aplicar.');
});
$('#report-summary-image')?.addEventListener('change',()=>{reportSettingsDirty=true;});
$('#report-schedules')?.addEventListener('input',()=>{reportSettingsDirty=true;});
$('#report-schedules')?.addEventListener('change',event=>{reportSettingsDirty=true;const row=event.target.closest('[data-schedule]');if(!row)return;const frequency=row.querySelector('.schedule-frequency').value;row.querySelector('.schedule-days').hidden=frequency!=='weekly';row.querySelector('.schedule-month').hidden=frequency!=='monthly';row.querySelector('.schedule-targets summary span').textContent=row.querySelectorAll('[data-report-target]:checked').length;});
$('#report-settings')?.addEventListener('submit',event=>{event.preventDefault();if(busy||reportSettingsSaving||!event.currentTarget.reportValidity())return;const schedules=reportRules();run(async()=>{reportSettingsSaving=true;lockReportSettings();try{await api('/api/relatorios/agendamentos','PATCH',{schedules,summaryImage:$('#report-summary-image').checked});reportSettingsDirty=false;toast('Agendamentos dos relatórios salvos.');}finally{reportSettingsSaving=false;lockReportSettings();}});});
$('#report-message-type')?.addEventListener('change',()=>{reportMessageState.selected=$('#report-message-type').value;fillReportMessageEditor();$('#report-message-feedback').textContent=reportMessageState.drafts.has(reportMessageState.selected)?'Esta mensagem tem alterações ainda não salvas.':'Edite a mensagem e salve este relatório.';});
$('#report-message-text')?.addEventListener('input',()=>{const state=reportMessageState,id=state.selected,value=$('#report-message-text').value;if(value===(state.messages[id]??state.defaults[id]??''))state.drafts.delete(id);else state.drafts.set(id,value);reportMessageControls();renderReportMessagePreview();$('#report-message-feedback').textContent=state.drafts.has(id)?'Alterações ainda não salvas. A prévia é somente um exemplo local.':'Mensagem sem alterações.';});
$('#report-message-save')?.addEventListener('click',()=>void saveReportMessage());
$('#report-messages')?.addEventListener('toggle',()=>{if($('#report-messages').open)void loadReportMessages();});
$('#report-send-type')?.addEventListener('change',()=>{const isPoint=$('#report-send-type').value==='ponto';$('#report-send-tests').disabled=!isPoint;if(!isPoint)$('#report-send-tests').checked=false;});
$('#report-send')?.addEventListener('click',()=>{
  const date=$('#report-date').value,reportId=$('#report-send-type').value,rule=reportRules().find(rule=>rule.id===reportId),destinationIds=rule?.destinationIds||[];
  if(!date)return toast('Selecione a data do relatório.',true);if(!destinationIds.length)return toast('Selecione os destinatários deste relatório acima.',true);
  const includeTests=reportId==='ponto'&&$('#report-send-tests').checked;
  if(includeTests&&!data.settings.allowSimulationToTargets)return toast('Ative a permissão de avisos de teste aos destinatários nas regras de envio.',true);
  if(!confirm(`Enviar ${includeTests?'a prévia de TESTE de ':''}${reportNames[reportId]} aos destinatários selecionados?`))return;
  run(async()=>{const payload={date,includeTests,reportId,destinationIds};let result=await api('/api/relatorios/enviar','POST',payload);if(result.alreadySent){if(!confirm('Nenhum novo envio: relatório já registrado. Deseja reenviar a todos os destinatários selecionados? Pode gerar duplicatas se o anterior chegar.'))return toast('Nenhum novo envio realizado.',true);result=await api('/api/relatorios/enviar','POST',{...payload,forceResend:true});}const count=result.transmitted||0;const confirmed=result.results?.every(row=>row.deliveryPhase==='delivered');toast(result.sent?(count?`${count} anexo(s) transmitido(s). ${confirmed?'Entrega confirmada.':'Entrega ainda não comprovada; confira o histórico.'}`:'Nenhum novo anexo transmitido.')+(result.warning?' '+result.warning:''):result.reason||'Envio não concluído.',!result.sent||!confirmed||!!result.warning);});
});
let validatedPontotel='',consultingPontotel=false,pontotelRestored=false,pontotelRestoreRequested=false;
let pontotelJob=null,pontotelPollTimer=null,pontotelCancelPending=false;
const pontotelFinishedJobs=new Set();
const pontotelCountLabels=[['employeesCreated','Cadastros novos'],['employeesLinked','Novos vínculos'],['employeesMatched','Cadastros reconhecidos'],['pointRecords','Registros de ponto'],['markings','Marcações'],['monthlyBalances','Movimentos mensais do banco'],['absenceDays','Dias de ausência confirmada'],['hrInfo','Informações de RH']];
const pontotelStatusLabels={equal:'Igual',different:'Divergente',manual:'Ajuste manual',not_imported:'Não importado',source_missing:'Ausente na fonte',unmapped:'Sem vínculo',review:'Conferir'};
const pontotelComparison={jobId:'',page:1,pageSize:30,search:'',unit:'',status:'',result:null,request:0,loading:false};
function pontotelCount(value){return Number.isFinite(Number(value))?Math.max(0,Number(value)):0;}
function pontotelDate(value){const date=new Date(value);return value&&!Number.isNaN(date.getTime())?date.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}):'';}
function pontotelDisplay(value){return value===null||value===undefined||value===''?'—':String(value);}
function pontotelBackupName(value){const file=typeof value==='string'?value:value?.filename||value?.name||value?.file||'';return String(file).split(/[\\/]/).pop();}
function pontotelWarnings(warnings){return Array.isArray(warnings)&&warnings.length?`<ul class="pontotel-warnings">${warnings.map(warning=>`<li>${escape(String(warning).replace(/horário escalar/g,'horário definido').replace(/horários escalares/g,'horários definidos'))}</li>`).join('')}</ul>`:'';}
function pontotelRunning(){return pontotelJob?.status==='running';}
function pontotelControls(){
  const locked=consultingPontotel||pontotelRunning()||!pontotelRestored;
  document.querySelectorAll('#integracao [data-pontotel-operation]').forEach(control=>control.disabled=locked);
  if($('#pontotel-import'))$('#pontotel-import').disabled=locked||!validatedPontotel;
  if($('#pontotel-job-cancel'))$('#pontotel-job-cancel').disabled=consultingPontotel||pontotelCancelPending||!!pontotelJob?.cancelRequested;
  $('#integracao')?.setAttribute('aria-busy',String(consultingPontotel));
}
async function pontotelOperation(feedbackSelector,message,action){
  if(consultingPontotel||pontotelRunning()||!pontotelRestored)return;
  consultingPontotel=true;pontotelControls();const feedback=$(feedbackSelector);feedback.textContent=message;
  try{await action();}catch(error){feedback.textContent=error.message;
  }finally{consultingPontotel=false;pontotelControls();}
}
async function refreshAfterPontotelImport(feedback){
  try{await refresh(true);}catch{feedback.textContent+=' Os dados dos meses concluídos foram preservados, mas o painel não pôde ser atualizado. Recarregue a página para conferir.';}
}
async function renderPontotelStatus(){
  if(!$('#pontotel-status'))return;const [result,monitor]=await Promise.all([api('/api/integracoes/pontotel/status'),api('/api/automacao/status')]);
  const auth=result.authentication||{configured:result.apiConfigured,authenticated:result.connected===true},maintenance=result.tokenMaintenance||{};
  $('#pontotel-state').textContent=auth.refreshing?'Renovando autenticação…':auth.authenticated===true?'Conectado':auth.refreshRequired?(auth.canRenew===true||result.canRenew===true?'Renovação automática pelo servidor':'Renovação necessária'):auth.configured?'Credenciais configuradas · autenticação pendente':'API não configurada';
  const auto=monitor.automation||{};
  $('#pontotel-auto-status').textContent=auto.enabled?`Sincronização automática a cada ${auto.intervalMinutes} min · Último sucesso: ${pontotelDate(auto.lastSuccessAt)||'ainda não'} · Próxima tentativa: ${pontotelDate(auto.nextRunAt)||'ao iniciar'}${auto.lastError?' · Falha: '+auto.lastError:''}`:`Sincronização automática inativa: ${auto.reason||'API não configurada'}.`;
  const expiry=pontotelDate(auth.expiresAt),lastImport=pontotelDate(result.lastImportAt);
  const task=result.sourceTask;if(task?.running)$('#pontotel-auto-status').textContent+=` · Consulta em andamento desde ${pontotelDate(task.startedAt)}${task.totalEmployees!==null?' · Pontos de '+task.completedEmployees+'/'+task.totalEmployees+' colaboradores':''}${task.endpoint?' · Etapa: '+task.endpoint:''}`;
  $('#pontotel-auth-status').textContent=[expiry?`Validade da autenticação: ${expiry}`:'',auth.canRenew===true||result.canRenew===true?'Renovação automática pelas credenciais':'',maintenance.nextCheckAt?`Próxima verificação do token: ${pontotelDate(maintenance.nextCheckAt)}`:'',maintenance.lastError||'',lastImport?`Última importação: ${lastImport}`:''].filter(Boolean).join(' · ');
  const stats=[['Colaboradores vinculados',result.mappedEmployees],['Registros recebidos',result.pointRecords],['Movimentos mensais',result.monthlyBalances]];
  if(result.sourceCount!==undefined)stats.push(['Registros da Pontotel',result.sourceCount]);
  $('#pontotel-status').innerHTML=stats.map(([label,value])=>`<div><strong>${escape(pontotelCount(value))}</strong><span>${escape(label)}</span></div>`).join('');
  if(!pontotelRestoreRequested)void restorePontotelJob();
}
function selectPontotelTab(name,{focus=false,updateHash=false}={}){
  const compare=name==='compare';
  for(const [id,active] of [['import',!compare],['compare',compare]]){const tab=$(`#pontotel-tab-${id}`);tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;}
  $('#pontotel-panel-import').hidden=compare;$('#comparar-pontotel').hidden=!compare;
  if(focus)$(`#pontotel-tab-${compare?'compare':'import'}`).focus();
  if(updateHash)history.replaceState(null,'',compare?'#comparar-pontotel':'#integracao');
}
function pontotelRange(prefix){
  const start=$(`#pontotel-${prefix}-from`),end=$(`#pontotel-${prefix}-to`),from=start.value,to=end.value;
  for(const input of [start,end])if(!input.checkValidity()){input.reportValidity();throw Error('Selecione os meses inicial e final.');}
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(from)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(to))throw Error('Selecione um período válido.');
  const [fy,fm]=from.split('-').map(Number),[ty,tm]=to.split('-').map(Number),months=(ty-fy)*12+tm-fm+1;
  if(months<1)throw Error('O mês final deve ser igual ou posterior ao mês inicial.');
  if(months>60)throw Error('Selecione no máximo 60 meses por processamento.');
  return {from,to};
}
function renderPontotelJob(){
  const job=pontotelJob,panel=$('#pontotel-job-panel');panel.hidden=!job;if(!job)return;
  const operation={import:'Importação',preview:'Conferência da importação',compare:'Comparação'}[job.operation]||'Processamento';
  const done=pontotelCount(job.completedMonths),total=pontotelCount(job.totalMonths),running=job.status==='running';
  $('#pontotel-job-title').textContent=`${operation} · ${job.from} a ${job.to}`;
  const progress=$('#pontotel-job-progress');progress.max=Math.max(1,total);progress.value=done;
  progress.setAttribute('aria-valuetext',`${done} de ${total} meses concluídos`);
  const message=$('#pontotel-job-message');message.classList.toggle('error',job.status==='failed');
  const partial=job.operation==='import'?' Os meses já importados foram preservados; os demais não foram concluídos.':' Os resultados dos meses concluídos foram preservados.';
  message.textContent=running?(job.cancelRequested||pontotelCancelPending?'Cancelamento solicitado. Aguardando o mês em andamento terminar.':'Processamento em andamento. Você pode continuar usando o sistema.'):job.status==='completed'?`${operation} concluída. Nenhuma mensagem enviada.`:job.status==='cancelled'?`${operation} cancelada após ${done} de ${total} meses.${partial}`:`${operation} interrompida após ${done} de ${total} meses.${partial}${job.error?' '+job.error:''}`;
  $('#pontotel-job-meta').textContent=`${done} de ${total} meses concluídos${job.currentMonth?` · Mês ${running?'em processamento':'mais recente'}: ${job.currentMonth}`:''}${job.finishedAt?` · Finalizado em ${pontotelDate(job.finishedAt)}`:''}`;
  $('#pontotel-job-cancel').hidden=!running;
  $('#pontotel-job-counts').innerHTML=job.operation==='compare'?'':pontotelCountLabels.map(([key,label])=>`<div><strong>${escape(pontotelCount(job.counts?.[key]))}</strong><span>${escape(label)}</span></div>`).join('');
  const months=Array.isArray(job.months)?job.months:[];
  $('#pontotel-job-month-rows').innerHTML=months.length?months.map(month=>{
    const backup=pontotelBackupName(month.backup),failed=month.status==='failed';
    const status=failed?'Falhou':month.duplicate?'Já sincronizado':job.operation==='preview'?'Conferido':job.operation==='compare'?'Comparado':'Importado';
    const note=[month.error,backup?`Cópia de segurança: ${backup}`:''].filter(Boolean).join(' · ');
    return `<tr><th scope="row">${escape(month.month)}</th><td>${escape(status)}</td>${['employeesCreated','markings','monthlyBalances','hrInfo'].map(key=>`<td>${job.operation==='compare'?'—':escape(pontotelCount(month.counts?.[key]))}</td>`).join('')}</tr>${note||month.warnings?.length?`<tr class="pontotel-month-note"><td colspan="6">${escape(note)}${pontotelWarnings(month.warnings)}</td></tr>`:''}`;
  }).join(''):'<tr><td colspan="6">Aguardando o resultado do primeiro mês.</td></tr>';
  pontotelControls();
}
function schedulePontotelPoll(delay=1500){clearTimeout(pontotelPollTimer);if(pontotelRunning())pontotelPollTimer=setTimeout(pollPontotelJob,delay);}
async function applyPontotelJob(job,{restored=false}={}){
  if(!job?.id)return;
  const changed=pontotelJob?.id!==job.id;if(changed)pontotelCancelPending=false;
  pontotelJob=job;renderPontotelJob();
  if(job.status==='running'){schedulePontotelPoll();return;}
  clearTimeout(pontotelPollTimer);
  if(pontotelFinishedJobs.has(job.id))return;pontotelFinishedJobs.add(job.id);
  if(job.operation==='compare'){
    pontotelComparison.jobId=job.id;pontotelComparison.page=1;
    try{sessionStorage.setItem('hc_pontotel_comparison_job',job.id);}catch{}
    await loadPontotelComparison();
  }else if(job.operation==='import'&&!restored&&pontotelCount(job.completedMonths)>0){await refreshAfterPontotelImport($('#pontotel-job-message'));}
}
async function pollPontotelJob(){
  if(!pontotelRunning())return;const id=pontotelJob.id;
  try{const result=await api(`/api/integracoes/pontotel/trabalhos/${encodeURIComponent(id)}`);if(pontotelJob?.id!==id)return;await applyPontotelJob(result.job);
  }catch(error){if(pontotelJob?.id!==id)return;$('#pontotel-job-message').textContent=`Não foi possível atualizar o progresso: ${error.message} O processamento pode continuar no servidor. Tentando novamente…`;schedulePontotelPoll(3000);}
}
async function restorePontotelJob(){
  if(pontotelRestoreRequested)return;pontotelRestoreRequested=true;pontotelControls();
  try{
    const result=await api('/api/integracoes/pontotel/trabalhos/ativo');
    if(result.job)await applyPontotelJob(result.job,{restored:true});
    let saved='';try{saved=sessionStorage.getItem('hc_pontotel_comparison_job')||'';}catch{}
    if(saved&&pontotelJob?.operation!=='compare'){pontotelComparison.jobId=saved;await loadPontotelComparison();}
  }catch(error){$('#pontotel-sync-feedback').textContent=`Não foi possível recuperar o processamento anterior: ${error.message}`;
  }finally{pontotelRestored=true;pontotelControls();}
}
async function startPontotelJob(operation){
  const compare=operation==='compare',feedback=compare?'#pontotel-compare-feedback':'#pontotel-sync-feedback';
  if(consultingPontotel||pontotelRunning()||!pontotelRestored)return;
  let range;try{range=pontotelRange(compare?'compare':'import');}catch(error){$(feedback).textContent=error.message;return;}
  await pontotelOperation(feedback,'Iniciando o processamento do período na Pontotel…',async()=>{
    const result=await api('/api/integracoes/pontotel/trabalhos','POST',{operation,...range,...(compare?{type:$('#pontotel-compare-type').value}:{})});
    if(!result.job?.id)throw Error('O servidor não retornou o identificador do processamento.');
    $(feedback).textContent=compare?'A comparação está sendo preparada. Acompanhe o progresso acima.':'O período está sendo processado, um mês por vez. Acompanhe o progresso acima.';
    if(compare){pontotelComparison.request++;pontotelComparison.jobId='';$('#pontotel-compare-results').hidden=true;}
    await applyPontotelJob(result.job);
  });
}
async function cancelPontotelJob(){
  if(!pontotelRunning()||pontotelCancelPending||consultingPontotel)return;
  pontotelCancelPending=true;pontotelControls();renderPontotelJob();const id=pontotelJob.id;
  try{const result=await api(`/api/integracoes/pontotel/trabalhos/${encodeURIComponent(id)}/cancelar`,'POST',{});if(pontotelJob?.id===id)await applyPontotelJob(result.job);
  }catch(error){pontotelCancelPending=false;$('#pontotel-job-message').textContent=`O cancelamento não foi confirmado: ${error.message} O processamento pode continuar.`;
  }finally{pontotelControls();}
}
function renderPontotelComparison(result){
  const state=pontotelComparison,summary=result.summary||{},items=Array.isArray(result.items)?result.items:[];
  $('#pontotel-compare-results').hidden=false;
  const checked=pontotelDate(result.checkedAt);
  $('#pontotel-compare-checked').textContent=`${checked?`Conferido em ${checked}. `:''}Esta comparação representa o instante da consulta. Novas importações ou ajustes podem alterar os valores; execute outra comparação para atualizá-la.`;
  const review=pontotelCount(summary.review)+pontotelCount(summary.source_missing)+pontotelCount(summary.unmapped);
  const metrics=[['Total conferido',summary.total],['Iguais',summary.equal],['Divergentes',summary.different],['Ajustes manuais',summary.manual],['Não importados',summary.not_imported],['Conferir fonte / vínculo',review]];
  $('#pontotel-compare-summary').innerHTML=metrics.map(([label,value])=>`<div><strong>${escape(pontotelCount(value))}</strong><span>${escape(label)}</span></div>`).join('');
  const unitSelect=$('#pontotel-compare-unit'),units=Array.isArray(result.units)?result.units:[];
  unitSelect.replaceChildren();const all=document.createElement('option');all.value='';all.textContent='Todas as unidades';unitSelect.append(all);
  for(const unit of [...new Set([...units,...(state.unit?[state.unit]:[])])]){const option=document.createElement('option');option.value=unit;option.textContent=unit;unitSelect.append(option);}unitSelect.value=state.unit;
  $('#pontotel-compare-rows').innerHTML=items.length?items.map(row=>{
    const status=Object.hasOwn(pontotelStatusLabels,row.status)?row.status:'review';
    const unit=row.unit&&typeof row.unit==='object'?row.unit.name||row.unit.id:row.unit;
    const identifiers=[row.externalId?`Pontotel ${row.externalId}`:'',row.employeeId?`Local ${row.employeeId}`:''].filter(Boolean).join(' · ');
    return `<tr><td><strong>${escape(row.name||'Sem nome')}</strong><small>${escape(unit||'Sem unidade')}</small><small>${escape(identifiers)}</small></td><td><strong>${escape(row.label||row.field||'Campo')}</strong><small>${escape([row.month,row.date].filter(Boolean).join(' · '))}</small></td><td>${escape(pontotelDisplay(row.sourceDisplay))}</td><td>${escape(pontotelDisplay(row.storedDisplay))}</td><td>${escape(pontotelDisplay(row.effectiveDisplay))}</td><td><span class="pontotel-badge pontotel-badge-${status}">${escape(pontotelStatusLabels[status])}</span>${row.manual?'<small>Ajuste manual preservado</small>':''}${row.message?`<small>${escape(row.message)}</small>`:''}</td></tr>`;
  }).join(''):'<tr><td colspan="6" class="pontotel-empty">Nenhum registro encontrado com os filtros selecionados.</td></tr>';
  const total=pontotelCount(result.total),page=Math.max(1,pontotelCount(result.page)||1),pageSize=pontotelCount(result.pageSize)||state.pageSize,pages=Math.max(1,pontotelCount(result.totalPages)||1);
  state.page=page;state.pageSize=pageSize;$('#pontotel-compare-page-size').value=String(pageSize);
  $('#pontotel-compare-range').textContent=total?`${(page-1)*pageSize+1}–${Math.min(page*pageSize,total)} de ${total} registros`:'0 registros';
  $('#pontotel-compare-page').textContent=`${page} / ${pages}`;
  $('#pontotel-compare-prev').disabled=state.loading||page<=1;$('#pontotel-compare-next').disabled=state.loading||page>=pages;
}
async function loadPontotelComparison(){
  const state=pontotelComparison;if(!state.jobId)return;
  const request=++state.request,id=state.jobId;state.loading=true;$('#pontotel-compare-table-wrap').setAttribute('aria-busy','true');$('#pontotel-compare-feedback').textContent='Carregando os dados da comparação…';
  $('#pontotel-compare-prev').disabled=true;$('#pontotel-compare-next').disabled=true;
  const query=new URLSearchParams({search:state.search,unit:state.unit,status:state.status,page:String(state.page),pageSize:String(state.pageSize)});
  try{
    const result=await api(`/api/integracoes/pontotel/trabalhos/${encodeURIComponent(id)}/comparacao?${query}`);if(request!==state.request||id!==state.jobId)return;
    state.result=result;state.loading=false;renderPontotelComparison(result);$('#pontotel-compare-feedback').textContent='Comparação disponível. Os valores desta aba são somente para conferência.';
  }catch(error){if(request===state.request)$('#pontotel-compare-feedback').textContent=`Não foi possível carregar a comparação: ${error.message} Execute outra comparação se o resultado anterior já expirou.`;
  }finally{if(request===state.request){state.loading=false;$('#pontotel-compare-table-wrap').setAttribute('aria-busy','false');if(state.result)renderPontotelComparison(state.result);}}
}
function filterPontotelComparison(){
  const state=pontotelComparison;state.search=$('#pontotel-compare-search').value.trim();state.unit=$('#pontotel-compare-unit').value;state.status=$('#pontotel-compare-status').value;state.pageSize=Number($('#pontotel-compare-page-size').value)||30;state.page=1;void loadPontotelComparison();
}
if($('#integracao')){
  const month=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7);
  for(const id of ['import-from','import-to','compare-from','compare-to','consult-month'])$(`#pontotel-${id}`).value=month;
  selectPontotelTab(location.hash==='#comparar-pontotel'?'compare':'import');pontotelControls();
  for(const name of ['import','compare'])$(`#pontotel-tab-${name}`).addEventListener('click',()=>selectPontotelTab(name,{updateHash:true}));
  $('.pontotel-tabs').addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const compare=event.key==='End'||(event.key!=='Home'&&event.target.id==='pontotel-tab-import');selectPontotelTab(compare?'compare':'import',{focus:true,updateHash:true});});
  window.addEventListener('hashchange',()=>{if(['#comparar-pontotel','#integracao'].includes(location.hash)){selectPontotelTab(location.hash==='#comparar-pontotel'?'compare':'import');$(location.hash).scrollIntoView({block:'start'});}});
}
$('#pontotel-sync-preview')?.addEventListener('click',()=>startPontotelJob('preview'));
$('#pontotel-sync-import')?.addEventListener('click',()=>startPontotelJob('import'));
$('#pontotel-compare-form')?.addEventListener('submit',event=>{event.preventDefault();void startPontotelJob('compare');});
$('#pontotel-job-cancel')?.addEventListener('click',()=>void cancelPontotelJob());
$('#pontotel-compare-filters')?.addEventListener('submit',event=>{event.preventDefault();filterPontotelComparison();});
let pontotelSearchTimer;
$('#pontotel-compare-search')?.addEventListener('input',()=>{clearTimeout(pontotelSearchTimer);pontotelSearchTimer=setTimeout(filterPontotelComparison,300);});
for(const id of ['unit','status','page-size'])$(`#pontotel-compare-${id}`)?.addEventListener('change',filterPontotelComparison);
$('#pontotel-compare-prev')?.addEventListener('click',()=>{if(pontotelComparison.loading||pontotelComparison.page<=1)return;pontotelComparison.page--;void loadPontotelComparison();});
$('#pontotel-compare-next')?.addEventListener('click',()=>{if(pontotelComparison.loading)return;pontotelComparison.page++;void loadPontotelComparison();});
$('#pontotel-consult-form')?.addEventListener('submit',async event=>{
  event.preventDefault();const month=$('#pontotel-consult-month').value,employeeExternalId=$('#pontotel-consult-employee').value.trim();
  const feedback=$('#pontotel-consult-feedback'),results=$('#pontotel-consult-results');
  await pontotelOperation('#pontotel-consult-feedback','Consultando os dados da API Pontotel. Isso pode levar alguns segundos…',async()=>{
    results.replaceChildren();const result=await api('/api/integracoes/pontotel/consultar','POST',{month,...(employeeExternalId?{employeeExternalId}:{})});
    if(result.ok===false)throw Error(result.note||'A consulta da API não foi concluída.');
    const employees=Array.isArray(result.employees)?result.employees:[],shown=employees.slice(0,50);
    const summary=[['Colaboradores retornados',employees.length],['Registros de ponto consultados',result.pointCount===null?'Não consultados':pontotelCount(result.pointCount)],['Saldos mensais retornados',pontotelCount(result.monthlyBalanceCount)]];
    const rows=shown.map(employee=>{const unit=employee.unit&&typeof employee.unit==='object'?employee.unit.name||employee.unit.id:employee.unit;return `<tr><td>${escape(employee.name||'Sem nome')}</td><td>${escape(employee.externalId??'—')}</td><td>${escape(employee.employeeId??'Não vinculado')}</td><td>${escape(unit||'—')}</td><td>${escape(employee.role||'—')}</td><td>${escape(employee.code??'—')}</td></tr>`;}).join('');
    results.innerHTML=`<div class="report-stats">${summary.map(([label,value])=>`<div><strong>${escape(value)}</strong><span>${escape(label)}</span></div>`).join('')}</div>${employees.length?`<p class="helper">Exibindo ${escape(shown.length)} de ${escape(employees.length)} colaboradores retornados.${employees.length>50?' Consulte um ID Pontotel específico para localizar outro colaborador.':''}</p><div class="pontotel-results-table" tabindex="0" role="region" aria-label="Colaboradores retornados pela API Pontotel"><table><thead><tr><th>Colaborador</th><th>ID Pontotel</th><th>ID local</th><th>Unidade</th><th>Função</th><th>Código</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<p class="helper">Nenhum colaborador retornado para esta consulta.</p>'}`;
    feedback.textContent=`Consulta de ${result.month||month} concluída, sem importação nem envio de mensagens.${result.note?' '+result.note:''}`;try{await renderPontotelStatus();}catch{}
  });
});
$('#pontotel-payload')?.addEventListener('input',()=>{validatedPontotel='';$('#pontotel-import').disabled=true;$('#pontotel-feedback').textContent='';});
function pontotelPayload(){let value;try{value=JSON.parse($('#pontotel-payload').value);}catch{throw Error('Confira o JSON do lote.');}if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Informe um objeto JSON de lote.');return value;}
function pontotelMessage(result){const counts=result.counts||{};return result.duplicate?'Este lote já foi importado.':Object.entries(counts).map(([key,value])=>`${key}: ${value}`).join(' · ')||'Lote validado.';}
$('#pontotel-preview')?.addEventListener('click',()=>pontotelOperation('#pontotel-feedback','Validando o lote normalizado…',async()=>{const payload=pontotelPayload();const result=await api('/api/integracoes/pontotel/importar','POST',{...payload,dryRun:true});validatedPontotel=JSON.stringify(payload);$('#pontotel-feedback').textContent=`Prévia, sem gravação. ${pontotelMessage(result)}`;}));
$('#pontotel-import')?.addEventListener('click',()=>pontotelOperation('#pontotel-feedback','Importando o lote validado…',async()=>{const payload=pontotelPayload();if(JSON.stringify(payload)!==validatedPontotel)throw Error('Valide este lote antes de importar.');const result=await api('/api/integracoes/pontotel/importar','POST',{...payload,dryRun:false});validatedPontotel='';$('#pontotel-feedback').textContent=`${result.duplicate?'Lote já recebido.':'Importação concluída.'} ${pontotelMessage(result)}`;await refreshAfterPontotelImport($('#pontotel-feedback'));}));
$('#load-groups')?.addEventListener('click',()=>run(async()=>{const result=await api('/api/whatsapp/grupos');groups=result.groups||[];$('#group-select').innerHTML=groups.length?'<option value="">Selecione o grupo</option>'+groups.map(g=>`<option value="${escape(g.id)}">${escape(g.name)}</option>`).join(''):'<option value="">Nenhum grupo encontrado</option>';toast(result.error||`${groups.length} grupo(s) encontrado(s).`,!!result.error);}));
$('#dest-type')?.addEventListener('change',()=>{const contact=$('#dest-type').value==='phone';$('#group-select').hidden=contact;$('#dest-phone').hidden=!contact;});
$('#group-select')?.addEventListener('change',()=>{const group=groups.find(g=>g.id===$('#group-select').value);if(group)$('#dest-name').value=group.name;});
$('#destination-form')?.addEventListener('submit',e=>{e.preventDefault();const f=e.currentTarget,type=f.elements.type.value;run(async()=>{const value=type==='group'?$('#group-select').value:$('#dest-phone').value;if(!value)throw Error('Escolha um grupo ou informe um número.');await api('/api/destinatarios','POST',{type,value,name:f.elements.name.value,enabled:true,events:{missing:true,justification:true,summary:false}});f.reset();$('#group-select').hidden=false;$('#dest-phone').hidden=true;toast('Destinatário cadastrado. Ajuste os tipos de aviso abaixo.');});});
$('#destinations')?.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const row=b.closest('[data-id]');if(!row)return;const id=encodeURIComponent(row.dataset.id);if(b.classList.contains('save-dest'))run(async()=>{const events={};row.querySelectorAll('[data-event]').forEach(x=>events[x.dataset.event]=x.checked);await api(`/api/destinatarios/${id}`,'PATCH',{enabled:row.querySelector('.dest-active').checked,events});toast('Preferências de aviso atualizadas.');});if(b.classList.contains('delete-dest')&&confirm('Remover este grupo/contato dos destinatários?'))run(async()=>{await api(`/api/destinatarios/${id}`,'DELETE');toast('Destinatário removido.');});});
$('#add-reason')?.addEventListener('click',()=>{reasonsDraft=currentReasons();if(reasonsDraft.length>=9)return toast('O limite é 9 opções.',true);reasonsDraft.push({id:`novo-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,label:'Novo motivo',requiresJustification:true});renderReasons();document.querySelector('#reasons .reason-row:last-child input')?.focus();});
$('#reasons')?.addEventListener('click',e=>{const b=e.target.closest('button[data-reason]');if(!b)return;reasonsDraft=currentReasons();const i=Number(b.closest('[data-index]').dataset.index),action=b.dataset.reason;if(action==='remove'&&reasonsDraft.length>1)reasonsDraft.splice(i,1);if(action==='up'&&i>0)[reasonsDraft[i-1],reasonsDraft[i]]=[reasonsDraft[i],reasonsDraft[i-1]];if(action==='down'&&i<reasonsDraft.length-1)[reasonsDraft[i+1],reasonsDraft[i]]=[reasonsDraft[i],reasonsDraft[i+1]];renderReasons();});
$('#save-options')?.addEventListener('click',event=>saveOptions(event.currentTarget,async()=>{const messages={};for(const key of ['introduction','question','detail','confirmation'])messages[key]=$(`#message-${key}`).value;await updateOptions({reasons:currentReasons(),messages});toast('Opções, exigência de justificativa e textos salvos.');}));
$('#save-settings')?.addEventListener('click',event=>saveOptions(event.currentTarget,async()=>{const allowSimulation=$('#allow-test-targets').checked;if(allowSimulation&&!data.settings.allowSimulationToTargets&&!confirm('Permitir avisos manuais identificados como TESTE nos grupos e contatos escolhidos? Todos serão identificados como SIMULAÇÃO.'))return;await updateOptions({allowSimulationToTargets:allowSimulation,sendMissingToTargets:$('#send-missing').checked,sendJustificationToTargets:$('#auto-forward').checked,autoForward:$('#auto-forward').checked});toast('Regras de envio atualizadas.');}));
document.querySelectorAll('[data-clear]').forEach(b=>b.addEventListener('click',()=>run(async()=>{const scope=b.dataset.clear;const captions={historico:'o histórico de eventos',ocorrencias:'todas as ocorrências e mensagens processadas',operacao:'todos os dados operacionais'};const confirmation=prompt(`Para apagar ${captions[scope]}, digite LIMPAR.\n\nUma cópia de segurança será salva na pasta data. Configurações, contas e sessão WhatsApp serão preservadas.`);if(confirmation===null)return;if(confirmation!=='LIMPAR')throw Error('Limpeza cancelada: confirmação inválida.');const r=await api('/api/dados/limpar','POST',{scope,confirmation});toast(`Limpeza concluída. Backup: ${r.backup}`);})));
refresh(true).catch(e=>toast(e.message,true));setInterval(()=>{if(!document.hidden&&!busy)refresh(false).catch(()=>{});},12000);setInterval(()=>{if(!document.hidden&&!busy&&$('#report-delivery-state'))Promise.all([renderDeliveryMonitor(),renderPontotelStatus()]).catch(()=>{});},60000);

$('#save-charge-on-incoming')?.addEventListener('click',event=>saveOptions(event.currentTarget,async()=>{const enabled=$('#charge-on-incoming').checked;await updateOptions({chargeOnIncoming:enabled});$('#charge-on-incoming-feedback').textContent=enabled?'Cobrança espontânea ativada.':'Cobrança espontânea desativada. Respostas e lembretes programados continuam funcionando.';toast('Preferência de cobrança salva.');}));
