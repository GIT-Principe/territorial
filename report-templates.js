(function(){
  'use strict';
  const pick=selector=>document.querySelector(selector);
  const monthNow=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7);
  let current=null,activeReport='ponto',selectedSheet='',draft=new Map(),editing=null,requestId=0,saving=false,fetching=false,downloading=false;
  let period={mode:'month',from:monthNow,to:monthNow,includeTests:false};
  const locked=()=>saving||fetching||downloading;
  const cellKey=(sheet,cell)=>`${sheet}/${cell.key||cell.ref}`;
  function feedback(message,error=false){pick('#template-feedback').textContent=message;pick('#template-feedback').classList.toggle('error',error);}
  function updateControls(){
    const busy=locked();
    document.querySelectorAll('#report-catalog button, #template-period-mode, #template-month, #template-month-end, #template-tests').forEach(control=>control.disabled=busy);
    pick('#template-panel').setAttribute('aria-busy',String(busy));
    pick('#template-save').disabled=busy||!current||!draft.size;
    pick('#template-save').textContent=saving?'Enviando alterações…':draft.size?`Salvar (${draft.size})`:'Salvar alterações';
    pick('#template-download').disabled=busy||!current;
    pick('#template-download').textContent=downloading?'Gerando Excel…':'↓ Baixar Excel';
    pick('#template-reload').disabled=busy||activeReport==='ponto';
    pick('#template-sheet').disabled=busy||!current?.sheets?.length;
    document.querySelectorAll('#template-edit-form button, #template-edit-value, #template-edit-close').forEach(control=>control.disabled=busy);
  }
  function syncPeriod(){
    pick('#template-period-mode').value=period.mode;pick('#template-month').value=period.from;pick('#template-month-end').value=period.to;
    pick('#template-month-label').textContent=period.mode==='range'?'Mês inicial':'Mês';
    pick('#template-month-end-label').hidden=period.mode!=='range';pick('#template-month-end').required=period.mode==='range';
    pick('#template-tests').checked=period.includeTests;
  }
  function rangeForPeriod(value){
    const from=value.from,to=value.mode==='range'?value.to:value.from;
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(from)||!/^\d{4}-(0[1-9]|1[0-2])$/.test(to)||Number(from.slice(0,4))<1900||Number(to.slice(0,4))<1900)throw Error('Escolha um mês válido.');
    const [fy,fm]=from.split('-').map(Number),[ty,tm]=to.split('-').map(Number),count=(ty-fy)*12+tm-fm+1;
    if(count<1)throw Error('O mês final deve ser igual ou posterior ao mês inicial.');
    if(count>24)throw Error('Selecione no máximo 24 meses por consulta.');
    const lastDay=new Date(Date.UTC(ty,tm,0)).getUTCDate();
    return {from:`${from}-01`,to:`${to}-${String(lastDay).padStart(2,'0')}`,includeTests:value.includeTests};
  }
  function queryForRange(range){
    if(!range?.from||!range?.to)throw Error('Recarregue o relatório para definir o período.');
    return new URLSearchParams({inicio:range.from,fim:range.to,testes:range.includeTests?'1':'0'});
  }
  function sheet(){return current?.sheets.find(item=>item.id===selectedSheet);}
  function findCell(ref){return sheet()?.rows.flatMap(row=>row.cells).find(cell=>cell.ref===ref);}
  function updateSummary(){
    const range=current.range,format=iso=>new Date(`${iso.slice(0,7)}-01T12:00:00Z`).toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'America/Sao_Paulo'});
    const months=range.from.slice(0,7)===range.to.slice(0,7)?format(range.from):`${format(range.from)} a ${format(range.to)}`;
    const count=current.employeeCount??0;
    pick('#template-version').textContent=`${months} · ${count} ${count===1?'colaborador':'colaboradores'}${range.includeTests?' · PRÉVIA COM CONTAS DE TESTE':''}`;
    const box=pick('#template-empty');box.hidden=count!==0;
    box.textContent=current.excludedTestCount>0&&!range.includeTests?`Nenhum colaborador disponível neste filtro. ${current.excludedTestCount} conta(s) de teste ficaram fora da consulta. Marque “Incluir contas de teste” para conferir a prévia ou cadastre os colaboradores do RH. Você pode baixar o modelo vazio.`:'Nenhum colaborador disponível nos cadastros do RH para este relatório. Cadastre os colaboradores para preencher seus dados. Você pode baixar o modelo vazio.';
  }
  function draw(){
    const selected=sheet(),grid=pick('#template-grid');grid.replaceChildren();if(!selected){updateControls();return;}
    grid.className=`template-grid template-${current.id}`;
    const cols=document.createElement('colgroup');
    for(const column of selected.columns){const node=document.createElement('col');node.style.width=`${column.hidden?0:column.width}px`;cols.append(node);}grid.append(cols);
    grid.style.width=`${selected.columns.reduce((sum,column)=>sum+(column.hidden?0:column.width),0)}px`;
    const covered=new Set(),merges=new Map();
    for(const merge of selected.merges||[]){merges.set(`${merge.row}/${merge.col}`,merge);for(let row=merge.row;row<merge.row+merge.rows;row++)for(let col=merge.col;col<merge.col+merge.cols;col++)if(row!==merge.row||col!==merge.col)covered.add(`${row}/${col}`);}
    const body=document.createElement('tbody');
    for(const row of selected.rows){
      if(row.hidden)continue;const line=document.createElement('tr');line.style.height=`${row.height}px`;
      const cells=new Map(row.cells.map(cell=>[cell.col,cell]));
      for(let col=selected.minCol;col<=selected.maxCol;col++){
        if(covered.has(`${row.index}/${col}`))continue;
        const cell=cells.get(col),td=document.createElement('td'),merge=merges.get(`${row.index}/${col}`);
        if(merge){td.colSpan=merge.cols;td.rowSpan=merge.rows;}
        td.className=`cell-style-${cell?.style||0}`;
        if(cell){
          const key=cellKey(selected.id,cell);td.textContent=draft.has(key)?(draft.get(key).display??draft.get(key).value):cell.display;td.dataset.ref=cell.ref;td.title=td.textContent;
          if(cell.editable){td.classList.add('editable-cell');td.tabIndex=0;td.setAttribute('aria-label',`Preencher ${cell.ref}: ${td.textContent||'vazio'}`);}
          if(draft.has(key))td.classList.add('draft-cell');else if(cell.revised)td.classList.add('revised-cell');
          if(cell.formula)td.title=`Fórmula: ${cell.formula}`;
        }
        line.append(td);
      }
      body.append(line);
    }
    grid.append(body);updateControls();
  }
  function applyModel(result){
    if(result.source!=='system')throw Error('Os relatórios mensais aguardam a atualização do sistema. Recarregue a página após a atualização.');
    if(!result.range)throw Error('O relatório não informou o período. Recarregue a página.');
    current=result;selectedSheet=result.sheets.some(item=>item.id===selectedSheet)?selectedSheet:result.sheets[0]?.id||'';
    pick('#template-title').textContent=result.title;
    const select=pick('#template-sheet');select.replaceChildren();for(const item of result.sheets){const option=document.createElement('option');option.value=item.id;option.textContent=item.name;select.append(option);}select.value=selectedSheet;
    period={...period,from:result.range.from.slice(0,7),to:result.range.to.slice(0,7),includeTests:!!result.range.includeTests};syncPeriod();updateSummary();draw();
  }
  async function selectReport(id,{reload=false,nextPeriod=period}={}){
    if(locked())return false;
    let range;try{range=rangeForPeriod(nextPeriod);}catch(error){feedback(error.message,true);syncPeriod();return false;}
    if(draft.size&&!confirm('Descartar as alterações que ainda não foram salvas?')){syncPeriod();return false;}
    const request=++requestId;period={...nextPeriod};activeReport=id;draft.clear();current=null;editing=null;syncPeriod();
    pick('#template-edit-dialog').close();
    document.querySelectorAll('[data-report]').forEach(card=>{const active=card.dataset.report===id;card.classList.toggle('selected',active);card.setAttribute('aria-pressed',String(active));});
    pick('#report-point').hidden=id!=='ponto';pick('#report-weekly').hidden=id!=='ponto-semanal';pick('#template-panel').hidden=['ponto','ponto-semanal'].includes(id);
    if(id==='ponto'||id==='ponto-semanal'){updateControls();if(id==='ponto-semanal')window.dispatchEvent(new Event('weekly-report-selected'));return true;}
    fetching=true;pick('#template-title').textContent='Carregando relatório…';pick('#template-version').textContent='';pick('#template-grid').replaceChildren();pick('#template-empty').hidden=true;pick('#template-sheet').replaceChildren();feedback('Buscando os cadastros e os valores preenchidos para o período.');updateControls();
    try{
      const result=await api(`/api/relatorios/modelos/${encodeURIComponent(id)}?${queryForRange(range)}`);if(request!==requestId)return false;
      applyModel(result);feedback(reload?'Relatório recarregado com os cadastros e valores do período.':'Clique em um campo disponível para preencher os dados do mês.');return true;
    }catch(error){if(request!==requestId)return false;current=null;pick('#template-title').textContent='Relatório indisponível';feedback(error.message,true);return false;
    }finally{if(request===requestId){fetching=false;updateControls();}}
  }
  function edit(ref){
    if(locked())return;
    const cell=findCell(ref);if(!cell?.editable)return;
    editing={cell,sheet:selectedSheet};const change=draft.get(cellKey(selectedSheet,cell));
    pick('#template-edit-title').textContent=`Preencher ${ref}`;
    pick('#template-edit-label').textContent=['duration','time'].includes(cell.kind)?'Horas (HH:mm ou HH:mm:ss)':cell.kind==='date'?'Data (DD/MM/AAAA)':'Valor';
    pick('#template-edit-value').value=change?change.value:['duration','time','date'].includes(cell.kind)?cell.display:cell.value??'';
    pick('#template-reset-cell').textContent=cell.originalValue==null||cell.originalValue===''?'Limpar campo':'Repor valor do sistema';
    pick('#template-edit-dialog').showModal();pick('#template-edit-value').focus();
  }
  async function save(){
    if(locked())throw Error('Aguarde a operação em andamento.');if(!current||!draft.size)return;
    saving=true;let savedCount=0;updateControls();
    try{
      while(draft.size){
        const batch=[...draft.entries()].slice(0,500);
        const changes=batch.map(([,change])=>{const {sheet,ref,key,value}=change;return {sheet,ref,key,value};});
        const result=await api(`/api/relatorios/modelos/${encodeURIComponent(current.id)}`,'PATCH',{revision:current.revision,dataVersion:current.dataVersion,range:current.range,changes});
        applyModel(result);
        for(const [key] of batch)draft.delete(key);
        savedCount+=batch.length;draw();
        feedback(`${savedCount} campo(s) salvo(s).${draft.size?` ${draft.size} restante(s) em envio…`:''}`);
      }
    }catch(error){
      if(savedCount)throw Error(`${savedCount} campo(s) já foram salvos. ${draft.size} campo(s) continuam pendentes. ${error.message}`);
      throw error;
    }finally{saving=false;updateControls();}
  }
  async function download(){
    if(locked()||!current)return;if(draft.size)await save();
    const model=current;downloading=true;updateControls();
    try{
      const token=sessionStorage.getItem('hc_admin_token');const result=await HCHttp.fetchPrepared(`/api/relatorios/modelos/${encodeURIComponent(model.id)}/excel?${queryForRange(model.range)}`,{headers:token?{authorization:`Bearer ${token}`}:{}});
      await HCHttp.requireSpreadsheet(result);
      const blob=await result.blob(),url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=model.filename;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
      feedback(`Excel do período exibido gerado${model.range.includeTests?' como prévia com contas de teste':''}.`);
    }finally{downloading=false;updateControls();}
  }
  function changePeriod(){
    if(locked()){syncPeriod();return;}
    const mode=pick('#template-period-mode').value,from=pick('#template-month').value;
    const next={mode,from,to:mode==='range'?(period.mode==='month'?from:pick('#template-month-end').value):from,includeTests:pick('#template-tests').checked};
    selectReport(activeReport,{nextPeriod:next});
  }
  pick('#report-catalog').addEventListener('click',event=>{const card=event.target.closest('[data-report]');if(!card||locked())return;selectReport(card.dataset.report);});
  for(const selector of ['#template-period-mode','#template-month','#template-month-end','#template-tests'])pick(selector).addEventListener('change',changePeriod);
  pick('#template-sheet').addEventListener('change',()=>{if(locked()){pick('#template-sheet').value=selectedSheet;return;}selectedSheet=pick('#template-sheet').value;draw();});
  pick('#template-grid').addEventListener('click',event=>{const cell=event.target.closest('.editable-cell');if(cell)edit(cell.dataset.ref);});
  pick('#template-grid').addEventListener('keydown',event=>{if(!['Enter',' '].includes(event.key))return;const cell=event.target.closest('.editable-cell');if(cell){event.preventDefault();edit(cell.dataset.ref);}});
  pick('#template-edit-close').addEventListener('click',()=>pick('#template-edit-dialog').close());
  pick('#template-edit-dialog').addEventListener('cancel',event=>{if(locked())event.preventDefault();});
  pick('#template-edit-form').addEventListener('submit',event=>{
    event.preventDefault();if(!editing||locked())return;const {cell,sheet}=editing;
    draft.set(cellKey(sheet,cell),{sheet,ref:cell.ref,key:cell.key,value:pick('#template-edit-value').value});pick('#template-edit-dialog').close();draw();feedback(`${draft.size} campo(s) preenchido(s) aguardando salvamento.`);
  });
  pick('#template-reset-cell').addEventListener('click',()=>{
    if(!editing||locked())return;const {cell,sheet}=editing,cleared=cell.originalValue==null||cell.originalValue==='';
    draft.set(cellKey(sheet,cell),{sheet,ref:cell.ref,key:cell.key,value:cell.originalValue??'',display:cell.originalDisplay??''});pick('#template-edit-dialog').close();draw();feedback(cleared?'Campo limpo. Salve para confirmar.':'Valor do sistema reposto. Salve para confirmar.');
  });
  pick('#template-save').addEventListener('click',()=>save().catch(error=>feedback(error.message,true)));
  pick('#template-download').addEventListener('click',()=>download().catch(error=>feedback(error.message,true)));
  pick('#template-reload').addEventListener('click',()=>selectReport(activeReport,{reload:true}));
  window.addEventListener('beforeunload',event=>{if(draft.size||saving){event.preventDefault();event.returnValue='';}});
  syncPeriod();updateControls();
  api('/api/relatorios/modelos').then(result=>{
    for(const [index,model] of result.models.entries()){
      const button=document.createElement('button');button.type='button';button.className='report-model-card';button.dataset.report=model.id;button.setAttribute('aria-pressed','false');
      const icon=document.createElement('span');icon.className='model-icon';icon.textContent=String(index+3).padStart(2,'0');
      const title=document.createElement('strong');title.textContent=model.title;const description=document.createElement('small');description.textContent='Conferência e ajustes por mês';
      button.append(icon,title,description);pick('#report-catalog').append(button);
    }
    updateControls();
  }).catch(error=>info(error.message,true));
})();
