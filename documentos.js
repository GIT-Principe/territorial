'use strict';
const $=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const when=s=>new Date(s).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}),day=s=>s?.split('-').reverse().join('/');
const button=(key,text,id='',green=false)=>`<button type="button" data-act="${key}" data-id="${esc(id)}" class="${green?'green':''}">${esc(text)}</button>`;
const opt=(k,v,sel)=>`<option value="${esc(k)}" ${k===sel?'selected':''}>${esc(v)}</option>`;
const options=(obj,sel)=>Object.entries(obj).map(([k,v])=>opt(k,v,sel)).join('');
const input=(label,id,type='text',value='',extra='')=>`<label>${esc(label)}<input type="${type}" id="${id}" value="${esc(value)}" ${extra}></label>`;
const select=(label,id,opts)=>`<label>${esc(label)}<select id="${id}">${opts}</select></label>`;
const check=(label,id)=>`<label class="check"><input type="checkbox" id="${id}">${esc(label)}</label>`;
const badge=(s,cls='')=>`<span class="badge ${cls}">${esc(s)}</span>`;
const openLink=m=>`<a class="open" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Abrir modelo ↗</a>`;
const table=(head,body)=>`<div class="scroll"><table><thead><tr>${head.map(x=>'<th>'+esc(x)+'</th>').join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
const get=id=>$('#'+id)?.value||'',checked=id=>!!$('#'+id)?.checked;
const fmt=m=>m.title+' · '+m.company+' · v'+m.version;
let data,section='start',draft,preview,filters={},custom={},working=false,currentCompany='',historyBefore;
const model=id=>data.models.find(m=>m.id===id),person=id=>data.people.find(e=>e.id===id),batch=id=>data.batches.find(b=>b.id===id);
const admin=()=>data.role==='admin',canWrite=()=>data.role!=='auditoria';
function notice(text='',bad=false){
 const el=$('#notice-doc');el.textContent=text;el.hidden=!text;el.classList.toggle('bad',bad);
}
function modal(title,body){
 $('#modal-title').textContent=title;$('#content').innerHTML='<div class="stack">'+body+'</div>';$('#error').hidden=true;
 if(!$('#modal').open)$('#modal').showModal();$('#modal').scrollTop=0;
}
function close(){ $('#modal').close();$('#content').replaceChildren();draft=null; }
async function call(action,payload){
 const r=await fetch('/api/documentos/'+action,{method:payload?'POST':'GET',cache:'no-store',headers:payload?{'Content-Type':'application/json'}:{},body:payload?JSON.stringify(payload):undefined});
 if(!r.ok){const response=await r.json().catch(()=>({}));throw Error(response.error||'Não foi possível concluir. Recarregue e confira o histórico.');}
 if(r.headers.has('content-disposition')){
  const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');
  a.href=url;a.download=r.headers.get('content-disposition').split('"')[1];a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);return {};
 }
 return r.json();
}
async function upload(id,max){
 const file=$('#'+id).files[0];if(!file||!file.size||file.size>max)throw Error('Escolha um arquivo dentro do limite indicado.');
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('Falha ao ler o arquivo.'));reader.readAsDataURL(file);});
}
async function refresh(tab=section){data=await call('list');section=tab;render();}
function companies(){
 const list={};for(const e of data.people)if(e.cnpj)list[e.cnpj]=(e.supplement?.company||'Empresa')+' · '+e.cnpj;
 for(const m of data.models)list[m.cnpj]=m.company+' · '+m.cnpj;return list;
}
const startKinds=['ciencia','conferencia'];
let initial={company:'',leader:'',status:'',query:''};
const candidates=()=>data.people.filter(e=>e.active!==false);
function initialPage(view){
 const cs=companies();
 if(!initial.company&&Object.keys(cs).length===1)initial.company=Object.keys(cs)[0];
 view.innerHTML=`<div class="box stack"><div class="bar"><div><h2>Primeira assinatura</h2><p>Uma ciência de ponto e um termo de banco por pessoa e empresa.</p></div>${button('refresh','Atualizar')}</div>
 <div class="grid">${select('Empresa e CNPJ','start-co',opt('','Todas')+options(cs,initial.company)+opt('missing','Sem vínculo',initial.company))}${select('Liderança','start-team',opt('','Todas')+data.leaders.map(e=>opt(e.id,e.name,initial.leader)).join(''))}${select('Etapa','start-step',options({'':'Todas',missing:'Falta preparar',ready:'Confirmar envio',sent:'Aguardar assinatura ou PDF',done:'Concluído'},initial.status))}${input('Buscar colaborador','start-q','search',initial.query)}</div>
 <div id="start-results" class="stack"></div></div>`;
 drawInitial();
}
function drawInitial(){
 const c=get('start-co'),leader=get('start-team'),step=get('start-step'),query=get('start-q');
 initial={company:c,leader,status:step,query};
 const companiesCache=companies();const members=new Set(data.leaders.find(l=>l.id===leader)?.members||[]);
 const index=new Map(data.documents.filter(d=>startKinds.includes(d.kind)).map(d=>[JSON.stringify([d.cnpj,d.employee,d.kind]),d]));
 const rows=candidates().filter(e=>(!c||(e.cnpj||'missing')===c)&&(!leader||members.has(e.id))&&e.name.toLowerCase().includes(query.trim().toLowerCase())).map(e=>{
  const docs=startKinds.map(k=>index.get(JSON.stringify([e.cnpj,e.id,k])));
  const stage=docs.some(d=>!d)?'missing':docs.some(d=>['exportado','preparado'].includes(d.status))?'ready':docs.every(d=>d.status==='assinado')?'done':'sent';
  return {e,docs,stage};
 }).sort((a,b)=>a.e.name.localeCompare(b.e.name,'pt-BR'));
 const count=k=>rows.filter(x=>x.stage===k).length;
 const models=data.models.filter(m=>m.current&&m.approved&&m.cnpj===c);
 const missing=startKinds.filter(k=>!models.some(m=>m.kind===k));
 const ready=c&&c!=='missing'&&!missing.length,subset=rows.filter(x=>!step||x.stage===step);
 const status=d=>d?button('details',({enviado:'Anexar PDF',preparado:'Ver ficha',exportado:'Ver lote',assinado:'✓ Assinado'})[d.status],d.id):badge('Falta preparar','wait');
 const tip=!c?'Escolha uma empresa para preparar a equipe.':c==='missing'?'Confira os vínculos nos cadastros.':missing.length?'Falta homologar nesta empresa — '+missing.map(k=>data.kinds[k]).join(' e '):'A prévia da equipe considera a empresa e a liderança. A busca e a etapa filtram só esta tabela.';
 $('#start-results').innerHTML=`<div class="stats">${[['Falta preparar','missing'],['Confirmar envio','ready'],['Assinatura ou PDF','sent'],['Concluídos','done']].map(([label,k])=>'<div class="stat">'+label+'<b>'+count(k)+'</b></div>').join('')}</div>
 <div><div class="bar"><strong>${count('done')} de ${rows.length} com os dois termos assinados</strong><span>${rows.length?Math.floor(count('done')*100/rows.length):0}%</span></div><progress max="${rows.length||1}" value="${count('done')}"></progress></div>
 <div class="bar"><p>${esc(tip)}</p><div class="actions">${ready&&canWrite()?button('begin','Preparar equipe', '',true):c?button('tab',c==='missing'?'Cadastros':'Ver modelos',c==='missing'?'people':'models'):''}</div></div>
 ${subset.length?table(['Colaborador','Ciência de ponto','Banco de horas','Próxima ação'],subset.map(({e,docs,stage})=>'<tr><td><strong>'+esc(e.name)+'</strong><small>'+esc(companiesCache[e.cnpj]||'Sem empresa')+'</small></td>'+docs.map(d=>'<td>'+status(d)+(d?'<small>'+esc(d.status)+' · '+esc(d.reference||d.batch.slice(0,8))+'</small>':'')+'</td>').join('')+'<td><div class="actions">'+(stage==='done'?badge('Concluído','ok'):stage==='missing'&&canWrite()&&e.cnpj?((startKinds.every(k=>data.models.some(m=>m.current&&m.approved&&m.cnpj===e.cnpj&&m.kind===k))?button('begin','Preparar',e.id):'')+button('associate','Já enviado',e.id)):stage==='ready'?button('resume','Retomar',docs.find(d=>['preparado','exportado'].includes(d.status)).batch):stage==='sent'?'Conferir na ZapSign':'Ver cadastro')+'</div></td></tr>').join('')):'<p>Nenhum colaborador nesta seleção.</p>'}`;
}
function signerNote(b){
 if(!b?.signer)return '';
 return '<div class="note"><strong>Assinatura pela empresa</strong> · '+esc(b.signer.name)+' · '+esc(b.signer.job)+' '+button('copySigner','Copiar nome',b.id)+'</div>';
}
function resume(id){
 const b=batch(id),lots=b.group?data.batches.filter(x=>x.group===b.group):[b];
 const rows=lots.map(l=>{
  const docs=data.documents.filter(d=>d.batch===l.id);
  const sent=docs.filter(d=>d.reference).length;
  return '<div class="bar sep"><div><h3>'+esc(model(l.model).title)+' · '+esc(l.id.slice(0,8))+'</h3><small>'+sent+' de '+docs.length+' envios confirmados · '+docs.filter(d=>d.status==='assinado').length+' assinados</small>'+signerNote(l)+'</div><div class="actions">'+batchButtons(l)+openLink(model(l.model))+button('batchIds',sent===docs.length?'Ver documentos':'Conferir envios',l.id)+'</div></div>';
 });
 const pending=lots.filter(l=>l.mode==='individual'&&data.documents.some(d=>d.batch===l.id&&d.status==='preparado'));
 const next=canWrite()&&b.group&&pending.length?'<div class="actions">'+button('resumeSheets','Retomar fichas pendentes · '+pending.length,b.group,true)+'</div>':'';
 modal('Retomar preparação','<p>'+esc(model(b.model).company)+' · '+when(b.at)+'</p>'+bundleButton(lots)+next+rows.join(''));
}
function bundleButton(lots){
 const csv=lots.filter(b=>b.mode==='csv'&&!b.downloads);
 return canWrite()&&csv.length>1&&csv[0].group&&csv.length<=150?'<div>'+button('bundle','Baixar '+csv.length+' CSVs novos em ZIP',csv[0].group,true)+'<small>Extraia o ZIP e importe cada arquivo no modelo indicado. Confira o representante antes do envio.</small></div>':'';
}
function confirmPanel(id){
 const b=batch(id),m=model(b.model),docs=data.documents.filter(d=>d.batch===id),edit=canWrite()&&b.downloads&&docs.some(d=>!d.reference);
 modal('Conferir envios do lote',`<h3>${esc(fmt(m))}</h3><small>${esc(b.id)}</small>${signerNote(b)}<div class="actions">${batchButtons(b)} ${openLink(m)}</div>
 <p>${edit?'Informe o ID da ZapSign junto ao nome correto. Deixe em branco os pendentes.':'Abra o documento para conferir os detalhes e anexar o PDF final.'}</p>
 ${table(['Colaborador','ID ZapSign','Documento'],docs.map(d=>'<tr><td>'+esc(person(d.employee)?.name)+'<small>'+esc(d.caseId)+'</small></td><td>'+(d.reference?esc(d.reference):edit?'<input aria-label="ID ZapSign de '+esc(person(d.employee)?.name)+'" class="ref-id" data-key="'+esc(d.id)+'" maxlength="120">':badge(d.status))+'</td><td>'+button('details','Abrir',d.id)+'</td></tr>').join(''))}
 ${edit?(m.kind!=='ciencia'?check('Conferi o representante da empresa e o empregado em cada documento informado.','representativeChecked'):'')+check('Conferi cada ID, destinatário e envio no portal.','confirmed')+'<div>'+button('commitBatch','Confirmar IDs preenchidos',id,true)+'</div>':''}`);
}
function associatePanel(id){
 const e=person(id),ms=data.models.filter(m=>m.approved&&m.cnpj===e.cnpj&&startKinds.includes(m.kind)&&!data.documents.some(d=>d.cnpj===m.cnpj&&d.kind===m.kind&&d.employee===id));
 if(!ms.length)throw Error('Confira os modelos homologados e os termos já existentes.');
 modal('Vincular termo já enviado',`<h3>${esc(e.name)} · ${esc(e.cnpj)}</h3><p>Use somente para a versão correspondente na ZapSign. Após vincular, anexe o PDF final e o relatório para registrar a assinatura.</p>${select('Modelo e versão','external-model',opt('','Selecione')+ms.map(m=>opt(m.id,fmt(m))).join(''))}${input('ID do documento na ZapSign','reference')}${input('Data do envio','external-date','date')}${check('Conferi a empresa, o empregado, a versão e o envio no portal.','confirmed')}${check('No termo do banco, conferi também o representante da empresa.','representativeChecked')}<div>${button('linkExisting','Vincular envio',id,true)}</div>`);
}

function modelsPanel(){
 const cs=companies(),kinds=['ciencia','conferencia','retificacao','ocorrencia','balancete'];
 const current=data.models.filter(m=>m.current),old=data.models.filter(m=>!m.current);
 const ready=current.filter(m=>m.approved).length,missing=Object.keys(cs).reduce((n,c)=>n+kinds.filter(k=>!current.some(m=>m.cnpj===c&&m.kind===k)).length,0);
 const label=m=>m.approved?'Liberado'+(m.mode==='csv'?' · lote até '+m.limit:' · individual'):'Homologação pendente';
 const body=Object.entries(cs).sort((a,b)=>a[1].localeCompare(b[1],'pt-BR')).map(([c,name])=>'<tr><td><strong>'+esc(name.replace(' · '+c,''))+'</strong><small>'+esc(c)+'</small></td>'+kinds.map(k=>{
  const m=current.find(x=>x.cnpj===c&&x.kind===k);
  return '<td>'+(m?badge(label(m),m.approved?'ok':'wait')+'<div>'+button('modelInfo','Ver modelo',m.id)+'</div>':badge('Sem modelo','wait')+(admin()?'<div>'+button('companyModel','Cadastrar',c+'-'+k)+'</div>':''))+'</td>';
 }).join('')+'</tr>').join('');
 return '<div class="box stack"><h2>Modelos por empresa</h2><p>'+current.length+' modelos atuais · '+ready+' liberado(s) · '+(current.length-ready)+' pendente(s) · '+missing+' sem cadastro</p>'+
 '<p>Envie a ciência de ponto e o termo geral do banco uma vez por colaborador. Use retificação e reconhecimento de ocorrência quando houver erro conferido pelo RH. Use o balancete no fechamento do período.</p>'+
 (data.catalog?.length?'<div>'+button('catalog','Conferir modelos prontos · '+data.catalog.length,'',true)+'</div>':'')+
 '<small>Abra cada modelo para conferir o conteúdo e os signatários. Modelos pendentes precisam do teste no portal antes da liberação.</small>'+
 table(['Empresa e CNPJ','Ciência de ponto · uma vez','Termo geral do banco · uma vez','Retificação','Reconhecimento de ocorrência','Balancete'],body)+
 (old.length?'<details><summary>Versões anteriores · '+old.length+'</summary><p>Histórico para consulta dos documentos e lotes já preparados.</p>'+table(['Empresa','Modelo','Versão',''],old.map(m=>'<tr><td>'+esc(m.company)+'<small>'+esc(m.cnpj)+'</small></td><td>'+esc(m.title)+'</td><td>'+esc(m.version)+'</td><td>'+button('modelInfo','Consultar',m.id)+'</td></tr>').join(''))+'</details>':'')+
 (data.presets?.length?'<details><summary>Configurações de anexos disponíveis</summary>'+data.presets.map(v=>button('preset','Configurar '+data.kinds[v.kind],v.kind)).join('')+'</details>':'')+'</div>';
}

function render(){
 $('#role').textContent={admin:'Administração',rh:'Operação do RH',auditoria:'Auditoria'}[data.role];
 $('#tabs').innerHTML=Object.entries({start:'Primeira assinatura',docs:'Todos os documentos',lots:'Lotes',models:'Modelos',people:'Cadastros',history:'Histórico'}).map(([k,v])=>`<button type="button" data-act="tab" aria-pressed="${k===section}" data-id="${k}">${v}</button>`).join('');
 $('#primary').innerHTML=section==='models'&&admin()?button('newModel','+ Cadastrar modelo','',true):section==='people'&&admin()?button('pontotel','Buscar na PontoTel','',true):['docs','start','lots'].includes(section)&&canWrite()?button('prepare','+ Preparar documentos em lote','',true):button('refresh','Atualizar');
 const view=$('#view');
 if(section==='start')return initialPage(view);
 if(section==='lots'){
  const groups=new Map();
  for(const b of data.batches)if(b.mode!=='externo'){
   const key=b.group||b.id;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(b);
  }
  view.innerHTML='<div class="box stack"><h2>Lotes e fichas</h2><p>Retome uma preparação sem gerar os documentos novamente.</p>'+([...groups.values()].reverse().map(lots=>{
   const b=lots[0],ids=new Set(lots.map(l=>l.id)),ds=data.documents.filter(d=>ids.has(d.batch));
   return '<div class="bar sep"><div><h3>'+esc(model(b.model).company)+' · '+when(b.at)+'</h3><p>'+esc([...new Set(lots.map(l=>model(l.model).title))].join(' + '))+'</p><small>'+ds.length+' documentos · '+ds.filter(d=>d.reference).length+' envios confirmados · '+ds.filter(d=>d.status==='assinado').length+' assinados</small></div>'+button('resume','Retomar',b.id,true)+'</div>';
  }).join('')||'<p>Nenhuma preparação registrada.</p>')+'</div>';return;
 }
 if(section==='models'){view.innerHTML=modelsPanel();return;}
 if(section==='people'){
  view.innerHTML=`<div class="box stack"><div><h2>Vínculos de colaboradores</h2><p>Dados complementares ficam somente nesta Central. A consulta usa os IDs da PontoTel e do empregador.</p></div>
  <div class="grid">${input('Buscar colaborador','query','search')}${select('Empresa','filter-company',opt('','Todas')+options(companies())+opt('missing','Sem vínculo'))}</div><div id="people-list"></div></div>`;showPeople();return;
 }
 if(section==='history'){
  view.innerHTML=`<div class="box stack"><h2>Auditoria por empresa</h2><div class="grid">${select('Empresa e CNPJ','log-company',opt('','Selecione')+options(companies(),currentCompany))}</div><div>${button('history','Consultar histórico')}</div><div id="log"></div></div>`;return;
 }
 const docs=data.documents;
 view.innerHTML=`<div class="stats">${[['Preparados',d=>d.status==='preparado'],['Exportados',d=>d.status==='exportado'],['Enviados',d=>d.status==='enviado'],['Assinados',d=>d.status==='assinado']].map(([label,match])=>`<div class="stat">${label}<b>${docs.filter(match).length}</b></div>`).join('')}</div>
 <div class="box stack"><div class="bar"><div><h2>Acompanhamento</h2><p>O download não confirma o envio. Guarde o ID que aparece no portal.</p></div>${button('refresh','Atualizar')}</div>
 ${docs.length?`<div class="grid">${input('Buscar por nome, protocolo, ID ou lote','query','search')}${select('Empresa','filter-company',opt('','Todas')+options(companies()))}${select('Situação','filter-status',options({'':'Todas',preparado:'Preparado',exportado:'Exportado',enviado:'Enviado',assinado:'Assinado',contestado:'Contestado'}))}</div><div id="doc-list"></div>`:
 `<div class="empty-doc"><h3>Prepare os documentos da equipe</h3><p>Escolha a empresa, a equipe e os termos em Preparar documentos em lote. Os envios confirmados aparecerão aqui.</p><div class="actions">${button('tab','Conferir cadastros','people')}${button('tab','Ver modelos','models',true)}</div></div>`}</div>`;
 if(docs.length)showDocs();
}
function matchSearch(values){return values.join(' ').toLowerCase().includes(get('query').trim().toLowerCase());}
function showPeople(){
 const rows=data.people.filter(e=>matchSearch([e.name,e.id])&&(!get('filter-company')||get('filter-company')===(e.cnpj||'missing')));
 $('#people-list').innerHTML=table(['Colaborador','CNPJ','Cadastro complementar',''],rows.map(e=>`<tr><td>${esc(e.name)}</td><td>${esc(e.cnpj||'Não vinculado')}</td><td>${e.supplement?.conflict?badge('CNPJ divergente','bad'):e.supplement?.importedAt?badge('PontoTel','ok'):e.cnpj?badge('Vinculado','ok'):badge('Pendente','wait')}</td><td>${admin()?button('person','Conferir',e.id):''}</td></tr>`).join(''))+'<small>'+rows.length+' colaboradores</small>';
}
function showDocs(){
 const rows=data.documents.filter(d=>(!get('filter-status')||[d.status,d.choice].includes(get('filter-status')))&&(!get('filter-company')||d.cnpj===get('filter-company'))&&matchSearch([d.id,d.caseId,d.reference,d.batch,person(d.employee)?.name])).reverse();
 $('#doc-list').innerHTML=table(['Colaborador','Documento e empresa','Período','Situação',''],rows.map(d=>{
  const m=model(d.model),b=batch(d.batch);
  return `<tr><td><strong>${esc(person(d.employee)?.name||'Cadastro indisponível')}</strong><small>${esc(d.caseId||'')}</small></td><td>${esc(m.title)} · v${m.version}<small>${esc(m.company)} · ${esc(b.id.slice(0,8))}</small></td><td>${day(b.from)} a ${day(b.to)}</td><td>${badge(d.status,d.status==='assinado'?'ok':'wait')}${d.choice?badge(d.choice,d.choice==='contestado'?'bad':''):''}</td><td>${button('details','Abrir',d.id)}</td></tr>`;
 }).join(''))+'<small>'+rows.length+' documentos</small>';
}
function newModel(kind){
 const companiesMap=companies();
 modal('Cadastrar modelo',`<div class="grid">${select('Tipo de termo','kind',options(data.kinds,kind))}${select('Usar empresa cadastrada','known',opt('','Informar empresa')+options(companiesMap))}${input('Empresa / razão social','company')}${input('CNPJ','cnpj')}${input('URL administrativa do modelo','url','url')}${input('Signatários e funções','signers')}${input('Máximo por lote do plano','limit','number',50,'min="1" max="50"')}${input('Exemplo original de até 512 KB','sample','file','','accept=".csv"')}</div>
 <div class="grid">${select('Codificação','encoding',options({'':'Detectar','utf8':'UTF-8','windows-1252':'Windows-1252','iso-8859-1':'ISO-8859-1','utf16le':'UTF-16 LE','utf16be':'UTF-16 BE'}))}${select('Separador','delimiter',options({'':'Detectar',';':'Ponto e vírgula',',':'Vírgula','tab':'Tabulação','|':'Barra vertical'}))}${select('Quebra se o exemplo tiver só o cabeçalho','newline',options({'':'Detectar',crlf:'Windows (CRLF)',lf:'LF',cr:'CR'}))}</div>
 <div>${button('inspect','Ler cabeçalho','',true)}</div><div id="map-box" class="stack"></div>`);
}
async function inspect(preset){
 const sample=preset?.sample||await upload('sample',524288),settings={sample,cnpj:get('cnpj'),encoding:get('encoding'),delimiter:get('delimiter')==='tab'?'\t':get('delimiter'),newline:({lf:'\n',crlf:'\r\n',cr:'\r'})[get('newline')]};
 const f=await call('inspect',settings);
 if(f.confirmEncoding||f.confirmNewline)throw Error('O exemplo não permite detectar '+[f.confirmEncoding?'a codificação':'',f.confirmNewline?'a quebra de linha':''].filter(Boolean).join(' e ')+'. Selecione a opção do arquivo e leia novamente.');
 draft=settings;
 $('#map-box').innerHTML=`<div class="note">${esc(f.encoding)} · ${f.bom?'com BOM':'sem BOM'} · ${f.headers.length} colunas. Não preencha escolhas pelo empregado. Classifique esses campos como exclusivos dele.</div>`+table(['Ordem e cabeçalho original','Origem no HC RH','Datas'],f.headers.map((h,i)=>`<tr><td class="preserve">${i+1}. ${esc(h)}</td><td>${select('','source-'+i,f.reserved[i]?opt('employeeChoice',data.fields.employeeChoice):opt('','Selecione a origem')+options(data.fields))}</td><td>${select('','format-'+i,options({br:'DD/MM/AAAA',iso:'AAAA-MM-DD'}))}</td></tr>`).join(''))+check('Conferi a ordem, os formatos, os signatários e os campos exclusivos do empregado.','reviewed')+'<div>'+button('saveModel','Salvar nova versão','',true)+'</div>';
}
function modelInfo(m){
 const individual=m.kind!=='ciencia'||m.map.includes('employeeChoice'),enabled=m.current&&!m.approved&&admin(),isAnnex=['ocorrencia','balancete'].includes(m.kind);
 modal(m.title,`<p>${esc(fmt(m))} · ${esc(m.cnpj)}<br>Signatários previstos — ${esc(m.signers)}</p><div class="actions">${openLink(m)}${enabled?button('trial','Baixar CSV fictício',m.id,true):''}</div>
 ${table(['Cabeçalho original','Dados'],m.fmt.headers.map((h,i)=>`<tr><td>${esc(h)}</td><td>${esc(data.fields[m.map[i]])}</td></tr>`).join(''))}
 <small class="mono">SHA-256 do exemplo · ${m.fmt.sampleDigest}</small>
 ${enabled?`<p class="note">${individual?'Use o preenchimento individual. O RH escolhe o representante em cada envio. Confira os campos do exemplo fictício no formulário da ZapSign. Deixe toda manifestação do empregado em branco.':'Confira a importação e o conteúdo com dados fictícios, sem enviar a funcionários.'}</p>
 ${input('Referência da homologação, sem dados pessoais','proof')}${check(individual?'Conferi o exemplo fictício e os campos do formulário individual no portal.':'Conferi a importação do CSV fictício e o conteúdo gerado.','verified')}${check('O plano comporta o limite configurado.','plan')}${check('Conferi o modelo, os signatários e a empresa.','permission')}
 ${isAnnex?check('A direção aprovou a separação deste anexo.','direction'):''}
 ${individual?check('Conferi a edição dos signatários e o preenchimento individual. As decisões cabem ao empregado.','individual'):''}
 <div>${button('approve','Registrar homologação',m.id,true)}</div>`:`<p>${m.approved?'Homologação registrada em '+when(m.approval.at)+' · '+esc(m.approval.proof):'Versão arquivada'}</p>`}`);
}
function prepare(first){
 const list=data.models.filter(m=>m.current&&m.approved);
 if(!list.length)return modal('Preparar documentos em lote','<p>Nenhum modelo homologado para sua empresa. Comece pelo CSV original e pelo teste fictício.</p><div>'+button('tab','Ver modelos','models',true)+'</div>');
 const date=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}),month=date.slice(0,7);
 filters={};custom={};preview=null;
 modal('Preparar documentos em lote',`<div class="grid">${select('Empresa e CNPJ','company-filter',opt('','Selecione')+options(companies()))}${select('Modelo homologado','chosen','')}${select('Colaborador','worker','')}${select('Liderança','leader',opt('','Todas')+data.leaders.map(e=>opt(e.id,e.name)).join(''))}${input('De','from','date',month+'-01')}${input('Até','to','date',date)}</div><small>O anexo de ocorrência inclui apenas protocolos revisados pelo RH. O balancete termina no último mês completo por padrão.</small><div id="shared" class="stack"></div><div>${button('preview','Conferir prévia','',true)}</div><div class="stack" id="preview"></div>`);
 if(new Set(list.map(m=>m.cnpj)).size===1)$('#company-filter').value=list[0].cnpj;
 if(first)$('#company-filter').value=first.company;
 updateCompany();
 if(first){
  if(!first.general&&![...$('#chosen').options].some(o=>o.value==='kit'))throw Error('Homologue os dois termos desta empresa.');
  if(!first.general)$('#chosen').value='kit';$('#worker').value=first.worker||'';$('#leader').value=first.leader||'';configureSelection();
 }
}
function activeModels(){
 return data.models.filter(m=>m.cnpj===get('company-filter')&&m.current&&m.approved);
}
function chosenModels(){
 return ['kit','fix'].includes(get('chosen'))?(get('chosen')==='kit'?['ciencia','conferencia']:['ocorrencia','retificacao']).map(k=>activeModels().find(m=>m.kind===k)):[model(get('chosen'))].filter(Boolean);
}
function updateCompany(){
 const c=get('company-filter'),list=activeModels();
 const fix=['ocorrencia','retificacao'].every(k=>list.some(m=>m.kind===k));
 const kit=['ciencia','conferencia'].every(k=>list.some(m=>m.kind===k));
 $('#chosen').innerHTML=(kit?opt('kit','Uma vez · ciência de ponto e termo geral do banco'):'')+(fix?opt('fix','Erro no ponto · retificação e anexo da ocorrência'):'')+(list.map(m=>opt(m.id,m.title+' · v'+m.version)).join('')||opt('',c?'Sem modelos homologados neste CNPJ':'Selecione a empresa'));
 $('#worker').innerHTML=opt('','Todos da seleção')+candidates().filter(e=>e.cnpj===c).map(e=>opt(e.id,e.name)).join('');
 $('#leader').value='';configureSelection();
}
function pickSigner(){
 const options=data.signingCompanies?.[get('company-filter')]?.signers||[];
 const chosen=options[get('signer-pick')];
 $('#shared-representative').value=chosen?.name||'';
 $('#shared-representativeJob').value=chosen?.job||'';
 $('#shared-representativeEmail').value='';
 if($('#fixedChecked'))$('#fixedChecked').checked=false;
}
function configureSelection(){
 const ms=chosenModels(),m=ms[0],box=$('#shared');
 if(!m){box.innerHTML=get('company-filter')?'<p class="note">Não há modelos homologados para esta empresa. Confira a aba Modelos.</p>':'';return;}
 const month=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7);
 const last=new Date(Date.parse(month+'-01T00:00:00Z')-86400000).toISOString().slice(0,10);
 if(m.kind==='balancete'){$('#from').value=last.slice(0,7)+'-01';$('#to').value=last;}
 const keys=data.commonFields.filter(k=>ms.some(x=>x.map.includes(k)));
 const general=ms.filter(x=>['retificacao','conferencia'].includes(x.kind));
 const bulk=m.kind!=='ocorrencia'&&general.length&&general.every(x=>x.map[0]==='name'&&x.map[1]==='email'&&x.fmt.headers[0]==='signer_name'&&x.fmt.headers[1]==='signer_email'&&!x.map.includes('employeeChoice'));
 const rep=ms.some(x=>x.kind!=='ciencia');
 const company=data.signingCompanies?.[m.cnpj];
 if(rep)for(const k of ['representative','representativeJob','representativeEmail'])if(!keys.includes(k))keys.push(k);
 box.innerHTML=(ms.length>1?'<p class="note">Uma seleção por equipe. '+(m.kind==='ciencia'?'Ciência e termo geral do banco apenas para quem ainda não tem o documento na Central. Confira assinaturas anteriores externas.':'Retificação e anexo apenas para ocorrências revisadas. O ajuste exige reconhecimento expresso e conferência do RH.')+'</p>':'')+
 (m.map.includes('periodStart')?'<div class="grid">'+select('Periodicidade do balancete','cycle',options({1:'Mensal',2:'Bimestral',3:'Trimestral',6:'Semestral'},'3'))+input('Último mês da apuração','end-month','month',last.slice(0,7))+'</div><small>Confira a data-limite de cada crédito no acordo aplicável. A periodicidade não altera os vencimentos.</small>':'')+
 (company?'<div class="note"><strong>Empresa no termo</strong> · '+esc(company.legal)+' · '+esc(m.cnpj)+(rep?select('Quem assina pela empresa','signer-pick',company.signers.map((r,i)=>opt(String(i),r.name+' · '+r.job)).join('')+opt('manual','Outro representante autorizado')):'<small>Somente o empregado assina a ciência de ponto.</small>')+'</div>':'')+
 (keys.length?'<h3>Preencha uma vez para a seleção</h3><div class="grid">'+keys.map(k=>input(data.fields[k]+(k==='representativeEmail'?' · para conferir no portal':''),'shared-'+k,['noticeDate','agreementDate','deadline'].includes(k)?'date':k==='representativeEmail'?'email':'text')).join('')+'</div>':'')+
 (rep?'<small>Na ZapSign, confira o empregado e o representante. Adicione o segundo signatário apenas se estiver ausente. Posicione cada assinatura acima da linha correspondente. Para envio individual por link, o e-mail do representante é opcional se o modelo permitir.</small>':'')+
 (ms.some(x=>x.fmt.headers[1]==='signer_email'&&x.map[1]==='email')?check('Usar fichas individuais por link, sem e-mail do empregado','byLink'):'')+
 (bulk?'<div class="box stack">'+check('Preparar os termos gerais em CSV por equipe','bulk')+'<div id="fixed-panel" hidden><p>Antes de gerar, configure o representante como segundo signatário fixo no portal. Teste as duas assinaturas com dados fictícios. Não troque o responsável até concluir a importação.</p><div class="actions">'+general.map(x=>'<span>'+esc(x.title)+' '+openLink(x)+'</span>').join('')+'</div>'+check('Testei as duas assinaturas e confirmei este representante nos modelos acima.','fixedChecked')+'</div></div>':'')+
 (['ocorrencia','balancete'].includes(m.kind)?'<p class="note">O RH prepara todas as fichas de uma vez. Para permitir a resposta do empregado, conclua cada anexo pelo formulário individual.</p>':'');
 if(rep&&company)pickSigner();
 const fixed=ms.find(x=>x.fixedSigner)?.fixedSigner;
 if(fixed){
  $('#signer-pick').disabled=true;
  $('#shared-representative').readOnly=$('#shared-representativeJob').readOnly=true;
  $('#shared-representative').value=fixed.name;$('#shared-representativeJob').value=fixed.job;
  box.insertAdjacentHTML('beforeend','<p class="note">O segundo signatário já está fixo neste modelo. Confira o contato na ZapSign antes de enviar. Evite adicionar o mesmo representante novamente.</p>');
 }
 $('#from').disabled=$('#to').disabled=!!$('#cycle');
 for(const id of ['from','to'])$('#'+id).closest('label').style.display=['ciencia','conferencia'].includes(m.kind)?'none':'';
 if(['ciencia','conferencia'].includes(m.kind)){$('#from').value=month+'-01';$('#to').value=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});}
 syncCycle();
}
function syncCycle(){
 if(!$('#cycle'))return;
 const end=get('end-month');
 if(!end){$('#from').value=$('#to').value='';return;}
 const [y,m]=end.split('-').map(Number);
 $('#from').value=new Date(Date.UTC(y,m-Number(get('cycle')),1)).toISOString().slice(0,10);
 $('#to').value=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
}
const valuesHtml=(m,values)=>values.map((v,j)=>'<div class="preserve"><b>'+esc(m.fmt.headers[j])+'</b> · '+esc(m.map[j]==='employeeChoice'?'Resposta exclusiva do empregado':v||'—')+'</div>').join('');
async function showPreview(){
 const ms=chosenModels(),m=ms[0];if(!m)throw Error('Selecione a empresa e o modelo.');
 const common=Object.fromEntries(all('[id^="shared-"]').map(e=>[e.id.slice(7),e.value.trim()]));
 filters={model:m.id,kit:ms.length>1,employee:get('worker'),leader:get('leader'),from:get('from'),to:get('to'),common,byLink:checked('byLink'),bulk:checked('bulk'),fixedChecked:checked('fixedChecked')};
 const snapshot=JSON.stringify(all('#shared input,#shared select,#chosen,#worker,#leader,#from,#to,.complement').map(e=>[e.value,e.checked]));
 const view=await call('preview',{...filters,custom});
 if(snapshot!==JSON.stringify(all('#shared input,#shared select,#chosen,#worker,#leader,#from,#to,.complement').map(e=>[e.value,e.checked])))throw Error('Filtros alterados. Confira novamente.');
 if(get('chosen')!==(filters.kit?(m.kind==='ciencia'?'kit':'fix'):m.id)||get('company-filter')!==m.cnpj)return;
 preview=view;
 const extra=[...new Set(ms.flatMap(x=>x.map).filter(k=>data.extraFields.includes(k)&&!data.commonFields.includes(k)))],list=ms.length>1?view.rows.filter(r=>r.parts.length):view.rows;
 const ready=list.filter(r=>!r.errors.length).length;
 $('#preview').innerHTML=list.length?`<div class="note">${ready} de ${list.length} aptos · ${list.length-ready} bloqueados · ${view.rows.length-list.length} já preparados · ${ms.length} modelo(s) por seleção. Cada CSV respeita o limite do modelo.</div>
 ${extra.length?'<small>Revise os campos já preenchidos e complete os dados individuais. Use horas como +02:30 ou -01:15. Valide os complementos antes de gerar.</small>':''}
 ${check('Selecionar todos os registros completos','all-rows')}
 ${table(['Colaborador','Conteúdo para revisão','Validação'],list.map(r=>`<tr><td><label class="check"><input type="checkbox" class="row-pick" value="${r.key}" ${r.errors.length?'disabled':''}>${esc(r.name)}</label><small>${esc(r.caseId)} ${r.date?day(r.date):''}</small></td>
 <td>${(r.parts||[{model:m.id,values:r.values}]).map(part=>'<details><summary>'+esc(model(part.model).title)+'</summary>'+valuesHtml(model(part.model),part.values)+'</details>').join('')}
 ${extra.map(k=>`<label>${esc(data.fields[k])}<input class="complement" data-row="${r.key}" data-key="${k}" value="${esc(custom[r.key]?.[k]??(r.parts?.find(part=>part.model===m.id)?.values||r.values)[m.map.indexOf(k)])}"></label>`).join('')}</td>
 <td>${r.errors.length?'<span class="error-text">'+r.errors.map(esc).join('<br>')+'</span>':badge('Pronto','ok')}</td></tr>`).join(''))}
 ${extra.length?'<div>'+button('preview','Validar complementos')+'</div>':''}
 ${check('Conferi o conteúdo e a seleção. Confirmarei o envio na ZapSign.','review-batch')}
 <div class="actions">${button('export','Preparar seleção','',true)}<span id="count-selection"></span></div>`:view.rows.length?'<p>Todos os documentos desta seleção já foram preparados. Consulte os lotes.</p>':'<p>Nenhum registro elegível. Confira o vínculo, as datas e a revisão pelo RH.</p>';
 $('#preview').scrollIntoView({block:'start'});
}
function showResults(result){
 const csv=result.batches.filter(b=>b.mode==='csv'),sheets=result.sheets;
 const content=bundleButton(csv)+csv.map(b=>'<div class="bar sep"><div><h3>'+esc(model(b.model).title)+'</h3><small>'+b.count+' documentos · '+esc(b.id)+'</small>'+signerNote(b)+'</div><div class="actions">'+batchButtons(b)+openLink(model(b.model))+button('resume','Retomar',b.id)+'</div></div>').join('');
 modal(result.resumed?'Fichas pendentes':'Seleção preparada',`<p class="note">${result.resumed?'Confira se já houve envio na ZapSign antes de continuar.':'A Central não enviou mensagens. '+(csv.length?'Importe cada CSV no modelo indicado. ':'')+'Confirme os IDs depois do envio no portal.'}</p>
 ${result.batches.some(b=>b.fixed)?'<p>Confira o segundo signatário fixo em cada modelo antes da importação.</p>':''}${content}
 ${sheets.length?'<h3>Preenchimento individual · '+sheets.length+' fichas</h3><p>Abra o modelo e escolha preencher antes do envio. Nos termos com duas assinaturas, confira o representante escolhido pelo RH. As respostas do empregado permanecem em branco.</p>'+select('Ir para a ficha','sheet-select',sheets.map((s,i)=>opt(i,s.name+' · '+model(s.model).title+' '+(s.caseId||''))).join(''))+'<div id="sheet-body" class="stack"></div>':''}`);
 if(!sheets.length)return;
 const selectSheet=$('#sheet-select');
 const draw=()=>{
  const i=selectSheet.selectedIndex,s=sheets[i],m=model(s.model);
  $('#sheet-body').innerHTML='<div class="bar"><h3>'+esc(s.name)+' · '+(i+1)+' de '+sheets.length+'</h3>'+openLink(m)+'</div>'+signerNote(batch(s.id))+table(['Campo','Conteúdo',''],s.values.map((v,j)=>'<tr><td>'+esc(m.fmt.headers[j])+'</td><td class="preserve">'+esc(m.map[j]==='employeeChoice'?'Exclusivo do empregado':v||'Usar link individual')+'</td><td>'+(m.map[j]==='employeeChoice'||!v?'':button('copyValue','Copiar',j))+'</td></tr>').join(''))+'<div class="actions">'+(i?button('stepSheet','Anterior',-1):'')+(i<sheets.length-1?button('stepSheet','Próxima ficha',1,true):'')+'</div>';
 };
 selectSheet.onchange=draw;draw();
}
function duration(seconds){
 const n=Math.abs(seconds);
 return (seconds<0?'−':seconds>0?'+':'')+[Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');
}
function batchButtons(b){
 if(!canWrite())return '';
 const blocked=data.documents.some(d=>d.batch===b.id&&!['preparado','exportado'].includes(d.status));
 if(blocked)return badge('Lote com envio confirmado');
 return button('getBatch',b.mode==='individual'?'Ver ficha individual':(b.downloads?'Reexportar':'Baixar CSV')+' · '+b.count,b.id,true);
}
function details(d){
 const m=model(d.model),b=batch(d.batch),isAnnex=['ocorrencia','balancete'].includes(m.kind),write=canWrite(),sent=d.status==='enviado',signed=d.status==='assinado';
 modal('Documento e assinatura',`<div><h3>${esc(person(d.employee)?.name||'Cadastro indisponível')}</h3><p>${esc(fmt(m))} · ${esc(d.cnpj)}<br>${day(b.from)} a ${day(b.to)} · ${esc(d.caseId||'Termo por período')}</p></div>
 <div class="actions">${badge(d.status,signed?'ok':'wait')}${d.choice?badge(d.choice,d.choice==='contestado'?'bad':'ok'):''}${openLink(m)}${batchButtons(b)}</div>
 <small class="mono">ID · ${d.id}<br>Lote · ${b.id}<br>${b.digest?'SHA-256 · '+esc(b.digest):'Vínculo externo · envio em '+day(d.externalDate)}</small>
 ${signerNote(b)}
 ${d.reference?'<p>ZapSign · '+esc(d.reference)+' · envio confirmado em '+when(d.sentAt)+'</p>':''}
 ${write&&!sent&&!signed?`<p class="note">${b.mode==='csv'?'Importe o arquivo original no modelo indicado, sem abri-lo nem salvá-lo pelo Excel.':'Na ZapSign, escolha o preenchimento antes do envio. Nos termos com duas assinaturas, confira o representante escolhido pelo RH. Deixe a escolha do empregado em branco.'} Confirme cada documento apenas após o envio no portal.</p>${input('ID do documento enviado na ZapSign','reference')}${d.kind!=='ciencia'?check('Conferi o empregado e o representante da empresa entre os signatários deste envio.','representativeChecked'):''}${check('Conferi no portal que este documento foi enviado ao destinatário correto.','confirmed')}<div>${button('sent','Confirmar envio',d.id,true)}</div>`:''}
 ${write&&sent?`<h3>Anexar originais da ZapSign</h3>${input('Documento final em PDF, até 10 MB','final','file','','accept=".pdf"')}${check('O relatório de assinatura está no próprio PDF final.','embedded')}${input('Relatório de assinatura original em PDF, até 10 MB','report','file','','accept=".pdf"')}${check('Verifiquei o ID, os signatários, a conclusão e a correspondência dos arquivos no portal.','confirmed')}<div>${button('signed','Registrar assinatura',d.id,true)}</div>`:''}
 ${signed?`<div class="actions">${button('final','Baixar original',d.id)}${button('report',d.embedded?'PDF com relatório':'Relatório da assinatura',d.id)}</div><small>Conferência manual em ${when(d.signedAt)}. A assinatura por si só não reconhece um ajuste.</small>`:''}
 ${d.choice?`<p>Manifestação registrada na página ${d.page} · ${when(d.decisionAt)}</p>`:''}
 ${write&&signed&&isAnnex&&d.choice!=='contestado'?`<div class="stack sep"><h3>Manifestação expressa no documento</h3>${select('Escolha registrada pelo empregado','choice',opt('','Sem manifestação')+(!d.choice?(d.kind==='ocorrencia'?opt('reconhecido','Reconheceu expressamente o ajuste'):opt('conferido','Conferiu o saldo')):'')+opt('contestado','Contestou ou discordou'))}${input('Página do documento assinado (1 a '+d.pages+')','page','number','','min="1"')}${check('Li a manifestação expressa do empregado nesta página.','explicit')}<div>${button('decision','Registrar manifestação',d.id)}</div></div>`:''}
 ${d.choice==='contestado'?badge('Contestado · ajuste bloqueado','bad'):d.eligible?badge('Reconhecimento e conferência registrados · sem alteração no ponto','ok'):write&&d.choice==='reconhecido'&&!d.reviewedAt?`<div class="stack sep">${check('Conferi o protocolo, a marcação e o ajuste específico reconhecido pelo empregado.','review-confirm')}<div>${button('review','Concluir conferência do RH',d.id,true)}</div></div>`:d.reviewedAt?badge('Dados mudaram · ajuste bloqueado','bad'):''}`);
}
const labels={resumeSheets:'Fichas retomadas',associate:'Envio vinculado',bundle:'ZIP baixado',confirmBatch:'Envio confirmado em lote',model:'Modelo criado',trial:'Teste baixado',approve:'Homologação',export:'Documento preparado',sent:'Envio confirmado',signed:'Assinatura registrada',decision:'Manifestação',review:'Conferência do RH',person:'Vínculo editado',importPeople:'Cadastro PontoTel',download:'Download do CSV',individual:'Ficha consultada',file:'PDF consultado'};
async function history(before){
 currentCompany=get('log-company');if(!currentCompany)throw Error('Selecione uma empresa.');
 const {events}=await call('history',{cnpj:currentCompany,before});
 historyBefore=events.at(-1)?.seq;
 $('#log').innerHTML=events.length?table(['Quando','Operador','Ação','Referência','Detalhes'],events.map(e=>`<tr><td>${when(e.at)}</td><td>${esc(e.actor)}</td><td>${esc(labels[e.action])}</td><td class="mono">${esc(e.entity)}</td><td class="mono">${esc(e.detail)}</td></tr>`).join(''))+(events.length===100?button('older','Eventos anteriores'):''):'Nenhuma movimentação.';
}
async function perform(action,id){
 if(action==='close')return close();
 if(action==='tab'){close();notice();section=id;render();return;}
 if(action==='refresh')return refresh();
 if(action==='history'||action==='older')return history(action==='older'?historyBefore:undefined);
 if(action==='pontotel')return modal('Conferir cadastros da PontoTel',`<p>Consulta de leitura para os colaboradores já vinculados. A Central guarda os campos necessários para documentos e preserva os complementos manuais. Confira divergências de CNPJ antes de exportar.</p><div>${button('import','Buscar e atualizar a Central','',true)}</div>`);
 if(action==='import'){
  const r=await call('pontotel',{confirmed:true});close();await refresh();
  return notice(`${r.imported} vínculos atualizados · ${r.incomplete} incompletos · ${r.conflicts} divergências · ${r.unresolved} vínculos não confirmados.`);
 }
 if(action==='person'){
  const e=person(id),s=e.supplement||{};
  return modal('Conferir cadastro',`<h3>${esc(e.name)}</h3><p>Complemente os campos ausentes. Os valores existentes no HC RH têm prioridade. Este formulário não modifica o cadastro original.</p><div class="grid">${input('CNPJ','cnpj','text',e.cnpj,e.cnpj?'readonly':'')}${['cpf','job','email','phone','code'].map(k=>input(data.fields[k],k,'text',s[k])).join('')}</div><div>${button('savePerson','Salvar complementos',id,true)}</div>`);
 }
 if(action==='savePerson'){
  await call('person',{employee:id,...Object.fromEntries(['cnpj','cpf','job','email','phone','code'].map(k=>[k,get(k)]))});close();await refresh();return notice('Cadastro complementar salvo.');
 }
 if(action==='companyModel'){
  const split=id.indexOf('-'),cnpj=id.slice(0,split),kind=id.slice(split+1);
  if(!companies()[cnpj]||!Object.hasOwn(data.kinds,kind))throw Error('Empresa ou tipo indisponível.');
  newModel(kind);$('#known').value=cnpj;$('#cnpj').value=cnpj;
  $('#company').value=data.models.find(m=>m.cnpj===cnpj)?.company||data.people.find(e=>e.cnpj===cnpj)?.supplement?.company||'';
  return;
 }
 if(action==='catalog'){
  const rows=data.catalog.map((c,i)=>'<div class="box">'+check(data.kinds[c.kind]+' · '+c.company+' · '+c.cnpj,'catalog-'+i)+'<p>'+esc(c.signers)+' · '+openLink(c)+'</p>'+table(['Coluna original','Dado do RH'],c.map.map((k,j)=>'<tr><td>'+esc(c.headers[j])+'</td><td>'+esc(data.fields[k])+'</td></tr>').join(''))+'</div>').join('');
  return modal('Vincular modelos da ZapSign','<p>Selecione os modelos conferidos. Eles ficarão pendentes de homologação. Nenhum documento será enviado.</p>'+check('Selecionar todos os modelos disponíveis','catalog-all')+rows+check('Conferi as empresas, os signatários e a ordem das colunas.','catalog-reviewed')+'<div>'+button('saveCatalog','Cadastrar selecionados','',true)+'</div>');
 }
 if(action==='saveCatalog'){
  const catalog=data.catalog.filter((c,i)=>checked('catalog-'+i)).map(c=>c.url);
  const r=await call('model',{catalog,reviewed:checked('catalog-reviewed')});
  close();await refresh('models');return notice(r.count+' modelos cadastrados. Abra cada modelo para conferir o teste fictício.');
 }
 if(action==='preset'){
  const p=data.presets.find(v=>v.kind===id);newModel(p.kind);
  $('#known').value=p.cnpj;$('#cnpj').value=p.cnpj;$('#company').value=data.models.find(m=>m.cnpj===p.cnpj).company;
  $('#url').value=p.url;$('#signers').value='Empregado e representante escolhido pelo RH a cada envio';
  await inspect(p);
  p.map.forEach((k,i)=>{$('#source-'+i).value=k;$('#source-'+i).disabled=true;});
  for(const key of ['kind','known','cnpj','company','url','signers','encoding','newline','delimiter','sample'])$('#'+key).disabled=true;
  $('#sample').closest('label').textContent='CSV original da ZapSign incluído · 21/12/2026';
  $('[data-act="inspect"]').remove();return;
 }
 if(action==='copyValue'){
  const row=all('#sheet-body tbody tr')[Number(id)];
  if(!row?.querySelector('[data-act="copyValue"]'))return;
  await navigator.clipboard.writeText(row.cells[1].textContent);
  row.querySelector('button').textContent='Copiado';return;
 }
 if(action==='stepSheet'){
  const el=$('#sheet-select');el.selectedIndex+=Number(id);el.onchange();el.scrollIntoView({block:'start'});return;
 }
 if(action==='newModel')return newModel(id);
 if(action==='inspect')return inspect();
 if(action==='saveModel'){
  const result=await call('model',{...draft,kind:get('kind'),company:get('company'),url:get('url'),signers:get('signers'),limit:Number(get('limit')),map:all('[id^="source-"]').map(el=>el.value),formats:all('[id^="format-"]').map(el=>el.value),reviewed:checked('reviewed')});
  close();await refresh('models');return modelInfo(result);
 }
 if(action==='modelInfo')return modelInfo(model(id));
 if(action==='trial'){await call('trial',{id});return;}
 if(action==='approve'){
  await call('approve',{id,proof:get('proof'),verified:checked('verified'),permission:checked('permission'),plan:checked('plan'),direction:checked('direction'),individual:checked('individual')});close();await refresh();return notice('Homologação registrada para esta versão.');
 }
 if(action==='begin')return prepare({company:id?person(id).cnpj:initial.company,worker:id,leader:id?'':initial.leader});
 if(action==='resume')return resume(id);
 if(action==='resumeSheets')return modal('Recuperar fichas pendentes','<p>As fichas com envio confirmado ficam de fora. Confira a ZapSign antes de enviar qualquer documento novamente.</p>'+select('Motivo','copy-reason',options({'':'Selecione',perda:'Perda da cópia',interrupcao:'Continuar trabalho interrompido',rejeicao:'Portal rejeitou a importação'}))+'<div>'+button('continueSheets','Continuar',id,true)+'</div>');
 if(action==='continueSheets'){
  const result=await call('resumeSheets',{group:id,reason:get('copy-reason')});
  for(const b of result.batches)batch(b.id).downloads=b.downloads;
  return showResults(result);
 }
 if(action==='batchIds')return confirmPanel(id);
 if(action==='associate')return associatePanel(id);
 if(action==='linkExisting'){
  const r=await call('associate',{employee:id,model:get('external-model'),date:get('external-date'),reference:get('reference').trim(),confirmed:checked('confirmed'),representativeChecked:checked('representativeChecked')});
  close();await refresh();return details(data.documents.find(d=>d.id===r.id));
 }
 if(action==='commitBatch'){
  const entries=all('.ref-id').filter(el=>el.value.trim()).map(el=>({id:el.dataset.key,reference:el.value.trim()}));
  await call('confirmBatch',{id,entries,confirmed:checked('confirmed'),representativeChecked:checked('representativeChecked')});
  close();await refresh();return confirmPanel(id);
 }
 if(action==='bundle'){
  const ids=data.batches.filter(b=>b.group===id&&b.mode==='csv'&&!b.downloads).map(b=>b.id);
  await call('bundle',{ids});for(const key of ids)batch(key).downloads++;
  all('[data-act="bundle"]').forEach(el=>el.remove());
  all('[data-act="getBatch"]').filter(el=>ids.includes(el.dataset.id)).forEach(el=>el.textContent='Reexportar · '+batch(el.dataset.id).count);
  return;
 }
 if(action==='prepare')return prepare(section==='start'&&initial.company&&initial.company!=='missing'?{company:initial.company,leader:initial.leader,general:true}:null);
 if(action==='preview')return showPreview();
 if(action==='export'){
  if(!preview)throw Error('Confira a prévia após as alterações.');
  const result=await call('export',{...filters,custom,collect:true,token:preview.token,selected:all('.row-pick:checked').map(e=>e.value),reviewed:checked('review-batch')});
  close();try{await refresh('docs');}catch{data.batches.push(...result.batches);notice('Seleção já preparada. Atualize o histórico antes de tentar novamente.',true);}return showResults(result);

 }
 if(action==='copySigner'){
  await navigator.clipboard.writeText(batch(id).signer.name);
  return;
 }
 if(action==='details')return details(data.documents.find(d=>d.id===id));
 if(action==='getBatch'&&batch(id).downloads)return modal('Obter o mesmo lote',`<p>Esta operação recupera o conteúdo original, sem criar novos documentos. Antes de importar, confira se o envio já ocorreu no portal.</p>${select('Motivo','copy-reason',options({'':'Selecione',perda:'Perda da cópia',interrupcao:'Download interrompido',rejeicao:'Portal rejeitou a importação'}))}<div>${button('copy','Recuperar original',id,true)}</div>`);
 if(['getBatch','copy'].includes(action)){
  const b=batch(id),m=model(b.model),individual=b.mode==='individual';
  const result=await call(individual?'individual':'download',{id,reason:get('copy-reason')});
  b.downloads++;
  if($('#modal-title').textContent==='Conferir envios do lote'&&!individual)return confirmPanel(id);
  if(individual)return modal('Ficha para preenchimento individual',openLink(m)+signerNote(b)+'<p>Escolha “Quero preencher o documento antes do envio”. Preencha os dados abaixo e nos termos com duas assinaturas, confira o representante da empresa. Deixe as respostas do empregado em branco.</p>'+table(['Campo','Conteúdo'],result.values.map((v,i)=>`<tr><td>${esc(m.fmt.headers[i])}</td><td class="preserve">${esc(m.map[i]==='employeeChoice'?'Deixar em branco':v)}</td></tr>`).join('')));
  if(action==='copy')close();
  all('[data-act="getBatch"]').filter(el=>el.dataset.id===id).forEach(el=>el.textContent='Reexportar · '+b.count);
  return notice('Arquivo gerado. Importe o CSV diretamente na ZapSign, sem abrir em planilhas.');
 }
 if(['final','report'].includes(action))return call('file',{id,part:action});
 if(['sent','signed','decision','review'].includes(action)){
  const payload={id,confirmed:checked(action==='decision'?'explicit':action==='review'?'review-confirm':'confirmed')};
  if(action==='sent')Object.assign(payload,{reference:get('reference'),representativeChecked:checked('representativeChecked')});
  if(action==='signed'){payload.embedded=checked('embedded');payload.final=await upload('final',10485760);if(!payload.embedded)payload.report=await upload('report',10485760);}
  if(action==='decision')Object.assign(payload,{choice:get('choice'),page:Number(get('page'))});
  await call(action,payload);await refresh();return details(data.documents.find(d=>d.id===id));
 }
}
$('#central').addEventListener('click',async event=>{
 const b=event.target.closest('[data-act]');if(!b||working)return;
 const label=b.textContent;working=true;b.disabled=true;
 if(!['tab','close','newModel','person','details','prepare','modelInfo','pontotel'].includes(b.dataset.act))b.textContent='Aguarde…';
 $('#error').hidden=true;
 try{await perform(b.dataset.act,b.dataset.id);}
 catch(error){if($('#modal').open){$('#error').textContent=error.message;$('#error').hidden=false;}else notice(error.message,true);}
 finally{working=false;b.disabled=false;if(b.textContent==='Aguarde…')b.textContent=label;}
});
$('#central').addEventListener('input',event=>{
 const el=event.target;
 if(['query','filter-status','filter-company'].includes(el.id))section==='docs'?showDocs():showPeople();
 if(el.id.startsWith('start-'))drawInitial();
 if(el.id==='byLink'&&$('#bulk')){
  $('#bulk').disabled=el.checked;
  if(el.checked){$('#bulk').checked=false;$('#fixed-panel').hidden=true;$('#fixedChecked').checked=false;}
 }
 if(el.id==='known'){
  $('#cnpj').value=el.value;$('#company').value=data.models.find(m=>m.cnpj===el.value)?.company||data.people.find(e=>e.cnpj===el.value&&e.supplement?.company)?.supplement?.company||'';
 }
 if(['known','sample','cnpj','encoding','delimiter','newline','kind'].includes(el.id)&&$('#map-box')){$('#map-box').replaceChildren();draft=null;}
 if(el.id==='company-filter')updateCompany();
 if(el.id==='chosen')configureSelection();
 if(el.id==='catalog-all'){
  data.catalog.forEach((c,i)=>$('#catalog-'+i).checked=el.checked);
  $('#catalog-reviewed').checked=false;
 }
 if(/^catalog-\d+$/.test(el.id)){
  $('#catalog-all').checked=data.catalog.every((c,i)=>checked('catalog-'+i));
  $('#catalog-reviewed').checked=false;
 }
 if(el.id==='signer-pick')pickSigner();
 if(['shared-representative','shared-representativeJob'].includes(el.id)&&$('#signer-pick')){
  if($('#signer-pick').value!=='manual'||el.id==='shared-representative')$('#shared-representativeEmail').value='';
  $('#signer-pick').value='manual';
 }
 if(['cycle','end-month'].includes(el.id))syncCycle();
 if(el.id==='bulk'){$('#fixed-panel').hidden=!el.checked;$('#fixedChecked').checked=false;}
 if(el.id.startsWith('shared-')&&$('#fixedChecked'))$('#fixedChecked').checked=false;
 if(el.closest('#shared')&&$('#preview')){$('#preview').replaceChildren();preview=null;}
 if(['company-filter','chosen','leader','worker','from','to'].includes(el.id)&&$('#preview')){$('#preview').replaceChildren();preview=null;custom={};}
 if(el.id==='all-rows')all('.row-pick:enabled').forEach(row=>row.checked=el.checked);
 if(el.id==='all-rows'||el.classList.contains('row-pick')){
  $('#review-batch').checked=false;
  $('#count-selection').textContent=all('.row-pick:checked').reduce((n,el)=>n+(preview?.rows.find(r=>r.key===el.value)?.parts?.length??1),0)+' documentos selecionados';
  const selected=new Set(all('.row-pick:checked').map(e=>e.value));
  const adjustments=preview?.rows.filter(r=>selected.has(r.key)&&Number.isFinite(r.adjustmentSeconds)).map(r=>r.adjustmentSeconds)||[];
  if(adjustments.length)$('#count-selection').textContent+=' · Ajustes positivos '+duration(adjustments.reduce((n,x)=>n+Math.max(x,0),0))+' · Negativos '+duration(adjustments.reduce((n,x)=>n+Math.min(x,0),0));
  $('#all-rows').checked=all('.row-pick:enabled').length>0&&!all('.row-pick:enabled:not(:checked)').length;
 }
 if(el.classList.contains('complement')){preview=null;$('#count-selection').textContent='Valide as alterações antes de continuar.';(custom[el.dataset.row]??={})[el.dataset.key]=el.value;$('#review-batch').checked=false;}
 if(el.id==='embedded')$('#report').disabled=el.checked;
});
$('#modal').addEventListener('cancel',e=>{e.preventDefault();if(!working)close();});
refresh().catch(error=>{$('#role').textContent='Acesso restrito';$('#view').innerHTML='<div class="box stack"><h2>Não foi possível abrir os documentos</h2><p>'+esc(error.message)+'</p><small>Confirme se sua sessão no HC RH está ativa.</small><div>'+button('refresh','Tentar novamente')+'</div></div>';});
