/* Conferência da fonte real; nenhuma mensagem é enviada ao consultar. */
(()=>{
 'use strict';
 const form=document.querySelector('#journey-review-form');if(!form)return;
 const employee=document.querySelector('#journey-review-employee'),date=document.querySelector('#journey-review-date'),feedback=document.querySelector('#journey-review-feedback'),result=document.querySelector('#journey-review-result'),check=document.querySelector('#journey-review-check');
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let busy=false,current=null;
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});date.value=today;date.max=today;
 function headers(json=false){const out=json?{'content-type':'application/json'}:{};const token=sessionStorage.getItem('hc_admin_token');if(token)out.authorization=`Bearer ${token}`;return out;}
 async function request(action,input){
  const response=await fetch('/api/jornada/'+action,{method:'POST',headers:headers(true),body:JSON.stringify(input)});
  const payload=await HCHttp.readJson(response);if(!response.ok){if(payload.review)render(payload);throw Error(payload.error||'Não foi possível conferir a jornada.');}return payload;
 }
 function lock(value){busy=value;employee.disabled=value;date.disabled=value;check.disabled=value;result.querySelectorAll('button').forEach(b=>b.disabled=value);}
 function bankText(seconds){const minutes=Math.floor(Math.abs(seconds)/60);return `${seconds>=0?'+':'−'}${String(Math.floor(minutes/60)).padStart(2,'0')}:${String(minutes%60).padStart(2,'0')}`;}
 function render(payload){
  const review=payload.review;current={employeeId:review.employee.id,date:review.date};
  const labels={entry:'Entrada',breakStart:'Início da pausa',breakEnd:'Retorno da pausa',exit:'Saída'};
  const expected=review.expected;
  result.innerHTML=`<div class="journey-review-summary"><strong>${escape(review.employee.name)} · ${escape(review.date.split('-').reverse().join('/'))}</strong><p>Telefones do aviso: ${escape(review.employee.phones.join(' · ')||'sem telefone autorizado')}</p><p>${expected?`Jornada ${escape(expected.source==='pontotel'?'PontoTel':'manual')}: ${escape(expected.entry)} às ${escape(expected.exit)} · Pausa: ${escape(expected.pauseMinutes??'não informada')} min`:'Sem jornada diária confiável.'}</p><p>Batidas consultadas: ${Object.entries(review.markings).map(([field,times])=>`${labels[field]}: ${escape(times.join(', ')||'sem registro')}`).join(' · ')}</p>${review.blockers.map(text=>`<p class="journey-blocker">${escape(text)}</p>`).join('')}${!payload.channel.ready?'<p class="journey-blocker">WhatsApp sem conexão ou envio real desligado. A conferência pode ser feita; conecte para enviar.</p>':''}</div><div class="journey-stage-list">${review.stages.map(stage=>`<article class="journey-stage"><div><strong>${escape(stage.type)}</strong>${Number.isFinite(stage.bankSeconds)?`<small>Saldo diário: ${bankText(stage.bankSeconds)}</small>`:''}${stage.expectedAt?`<small>Previsto: ${escape(stage.expectedAt)}</small>`:''}<p>${escape(stage.reason)}</p>${stage.caseId?`<small>Protocolo: ${escape(stage.caseId)}</small>`:''}</div>${stage.sendable&&payload.channel.ready?`<button type="button" class="btn small primary" data-journey-send="${escape(stage.stage)}">Enviar aviso pendente</button>`:''}</article>`).join('')}</div><p class="helper">Consulta concluída em ${escape(new Date(review.checkedAt).toLocaleString('pt-BR'))}. O botão de envio consulta a PontoTel novamente. Aceito pelo WhatsApp não significa entregue ou lido.</p>`;
 }
 form.addEventListener('change',()=>{current=null;result.innerHTML='';feedback.textContent='Confira novamente após alterar o colaborador ou a data.';});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!form.reportValidity())return;lock(true);current=null;result.innerHTML='';feedback.textContent='Consultando a PontoTel… Nenhuma mensagem será enviada.';
  try{render(await request('conferir',{employeeId:employee.value,date:date.value}));feedback.textContent='Jornada conferida. Escolha abaixo somente o aviso que deseja enviar.';}catch(error){feedback.textContent=error.message;}finally{lock(false);}
 });
 result.addEventListener('click',async event=>{
  const button=event.target.closest('[data-journey-send]');if(!button||busy||!current)return;
  const input={...current,stage:button.dataset.journeySend};lock(true);feedback.textContent='Conferindo novamente e enviando o aviso selecionado…';
  try{
   const delivery=await request('enviar',input);
   const message=delivery.sent?`Aviso aceito pelo WhatsApp. Protocolo ${delivery.caseId}. Confira o recebimento no celular.`:`Envio pendente no protocolo ${delivery.caseId}: ${delivery.delivery.reason||'confira a conexão e tente novamente.'}`;
   try{render(await request('conferir',{employeeId:input.employeeId,date:input.date}));}catch{result.innerHTML='';current=null;}
   feedback.textContent=message;
  }catch(error){feedback.textContent=error.message;}finally{lock(false);}
 });
 async function loadEmployees(){
  try{const response=await fetch('/api/dashboard',{headers:headers()});if(!response.ok)throw Error();const data=await response.json();employee.innerHTML='<option value="">Selecione o colaborador</option>'+data.employees.filter(e=>!e.isTest).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')).map(e=>`<option value="${escape(e.id)}">${escape(e.name)}${e.pontotelId?'':' · Sem vínculo PontoTel'}</option>`).join('');}catch{feedback.textContent='Não foi possível carregar os colaboradores. Atualize a página e tente novamente.';}
 }
 loadEmployees();
})();
