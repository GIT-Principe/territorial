(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.OccurrenceMessages=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const definitions={
 header:{label:'Título do menu',text:'📋 *Qual registro deseja justificar?*',variables:[]},
 group:{label:'Pessoa e data',text:'👤 *{{nome}}*\n📅 {{data}}',variables:['nome','data','unidade'],required:['nome','data']},
 option:{label:'Opção numerada',text:'{{numero}} {{tipo}}',variables:['numero','tipo'],required:['numero','tipo']},
 footer:{label:'Instrução para escolher',text:'✍️ Responda com o *número da ocorrência*.\nDepois, vou perguntar o motivo.',variables:[]},
 pagination:{label:'Quando há mais opções',text:'Página {{pagina}} de {{paginas}} · Digite *mais* para continuar.',variables:['pagina','paginas']},
 selection:{label:'Depois de escolher a ocorrência',text:'✅ *{{tipo}} · {{data}}*\n👤 {{nome}}\n\n{{pergunta}}\n\n{{motivos}}\n\n📎 {{protocolo}}\n{{navegacao}}',variables:['nome','data','tipo','protocolo','pergunta','motivos','navegacao'],required:['nome','data','tipo','protocolo','pergunta','motivos']},
 bankBalance:{label:'Justificar saldo do dia',text:'*Jornada prevista:* {{horas_previstas}}\n*Horas trabalhadas:* {{horas_trabalhadas}}\n*Diferença de horas trabalhadas:* {{diferenca}} ({{direcao}})\n*Saldo diário:* {{saldo}}\nJustifique o saldo para análise do banco de horas pelo RH.',variables:['nome','data','protocolo','horas_previstas','horas_trabalhadas','diferenca','direcao','saldo'],required:['horas_previstas','horas_trabalhadas','diferenca','direcao','saldo']},
 response:{label:'Identificação nas próximas respostas',text:'👤 *{{nome}}* · {{tipo}}\n\n{{resposta}}\n\n{{referencia}}\n{{navegacao}}',variables:['nome','data','tipo','protocolo','resposta','referencia','navegacao'],required:['nome','tipo','resposta','referencia']},
 navigation:{label:'Voltar para as pendentes',text:'↩️ Digite *menu* para escolher outra ocorrência.',variables:[]},
 remaining:{label:'Depois de concluir uma justificativa',text:'📋 *Ainda há {{quantidade}} ocorrência(s) em aberto.*',variables:['quantidade'],required:['quantidade']}
};
const types={'Entrada não registrada':'Entrada','Intervalo não registrado':'Pausa','Retorno de intervalo não registrado':'Volta da pausa','Saída não registrada':'Saída'};
function fail(message){throw Object.assign(Error(message),{status:400});}
function defaults(){return Object.fromEntries(Object.entries(definitions).map(([key,item])=>[key,item.text]));}
function schema(){return Object.entries(definitions).map(([id,{label,variables,required=[]}])=>({id,label,variables:[...variables],required:[...required]}));}
function validate(patch,existing={}){
 if(!patch||typeof patch!=='object'||Array.isArray(patch))fail('Informe os textos das mensagens de ocorrências.');const result={};
 for(const [key,value]of Object.entries(patch)){
  const item=Object.hasOwn(definitions,key)?definitions[key]:null;if(!item)fail('Parte da mensagem de ocorrências inválida.');
  if(typeof value!=='string'||!value.trim()||value.length>2000)fail('Cada texto deve conter de 1 a 2000 caracteres.');
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))fail('O texto contém caracteres de controle inválidos.');
  const used=new Set(),rest=value.replace(/{{([\s\S]*?)}}/g,(_,raw)=>{const name=raw.trim();if(!item.variables.includes(name))fail('Variável inválida em '+item.label+'.');used.add(name);return '';});
  if(rest.includes('{{')||rest.includes('}}'))fail('Complete a variável no formato {{nome}}.');
  for(const name of item.required||[])if(!used.has(name))fail('Mantenha {{'+name+'}} em '+item.label+' para identificar e responder a ocorrência.');
  result[key]=value;
 }
 const combined={...defaults(),...existing,...result};
 const worst=Array.from({length:9},(_,i)=>({employeeId:String(i),name:'N'.repeat(80),unit:'U'.repeat(60),date:'2026-11-24',type:'Retorno de intervalo não registrado',number:i+1}));
 const text=render('remaining',{quantidade:'9999'},combined)+'\n\n'+menu(worst,{messages:combined,page:1,pages:99});
 if(text.length>3300)fail('O menu completo ficou muito longo. Encurte os textos para que todas as opções apareçam no WhatsApp.');
 return result;
}
function render(key,values={},overrides={}){const template=overrides[key]??definitions[key]?.text;if(template===undefined)fail('Parte da mensagem inválida.');return template.replace(/{{\s*([a-z_]+)\s*}}/g,(_,name)=>String(Object.hasOwn(values,name)?values[name]??'':''));}
function clean(text){return text.replace(/\n{3,}/g,'\n\n').trim();}
function date(value){return /^\d{4}-\d{2}-\d{2}$/.test(value||'')?value.split('-').reverse().join('/'):String(value||'');}
function type(value){return types[value]||String(value||'');}
function emoji(number){return String(number).split('').map(digit=>digit+'\uFE0F\u20E3').join('');}
function menu(entries,{messages={},page=1,pages=1}={}){
 const parts=[render('header',{},messages)];let groupKey=null;
 for(const entry of entries){const key=entry.employeeId+'|'+entry.date;
  if(key!==groupKey){parts.push(render('group',{nome:entry.name,data:date(entry.date),unidade:entry.unit||''},messages));groupKey=key;}
  const line=render('option',{numero:emoji(entry.number),tipo:entry.closed?'Encerrada — digite menu para atualizar':type(entry.type)},messages);
  parts[parts.length-1]+='\n'+line;
 }
 parts.push(render('footer',{},messages));if(pages>1)parts.push(render('pagination',{pagina:page,paginas:pages},messages));return clean(parts.join('\n\n'));
}
function selection(values,messages={}){return clean(render('selection',{...values,data:date(values.data),tipo:type(values.tipo),navegacao:render('navigation',{},messages)},messages));}
function response(values,messages={}){return clean(render('response',{...values,data:date(values.data),tipo:type(values.tipo),referencia:String(values.resposta||'').includes(values.protocolo)?'':'📎 '+values.protocolo,navegacao:render('navigation',{},messages)},messages));}
return {defaults,schema,validate,render,menu,selection,response,clean,date,type,emoji};
});
