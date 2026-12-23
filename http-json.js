(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.HCHttp=factory();})(globalThis,function(){
 'use strict';
 async function readJson(response){
  if(response.redirected||[401,403].includes(response.status)){
   if(response.redirected)throw Error('A sessão foi redirecionada. Entre novamente no RH e repita a consulta.');
   // Se houver JSON, conservar a mensagem específica de autenticação do servidor.
  }
  let text;try{text=await response.text();}catch{throw Error(`A conexão foi interrompida ao ler a resposta [HTTP ${response.status}]. Tente consultar novamente.`);}
  try{const value=JSON.parse(text);if(value&&typeof value==='object'&&!Array.isArray(value))return value;}catch{}
  if([401,403].includes(response.status))throw Error(`Sessão expirada ou acesso recusado [HTTP ${response.status}]. Entre novamente no RH.`);
  const format=!text.trim()?'vazia':/^\s*</.test(text)?'HTML':'inválida';
  const advice=[502,503,504,524].includes(response.status)?'O domínio não concluiu a comunicação com o servidor. Verifique o terminal do RH e tente consultar novamente.':response.status===404?'Atualize os arquivos do RH, reinicie o aplicativo e recarregue a página.':'O servidor não retornou os dados esperados. Recarregue a página e confira a versão em execução.';
  throw Error(`Resposta ${format} do servidor [HTTP ${response.status}]. ${advice}`);
 }
 async function fetchPrepared(url,options={}, {fetchImpl=globalThis.fetch,wait=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>Date.now(),onPending=()=>{},maxWaitMs=330000}={}){
  if(options.method&&options.method.toUpperCase()!=='GET')throw Error('Acompanhamento automático permitido somente para GET.');
  const started=now();
  for(;;){
   const response=await fetchImpl(url,options);if(response.status!==202)return response;
   const state=await readJson(response);if(state.pending!==true)throw Error('O servidor não retornou um estado válido de preparação do relatório.');
   onPending(state);
   if(now()-started>=maxWaitMs)throw Error('A preparação continua no servidor. Confira a integração PontoTel e tente consultar o relatório novamente.');
   await wait(Math.min(5000,Math.max(500,Number(state.retryAfterMs)||2000)));
  }
 }
 async function requireSpreadsheet(response){
  const mime=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
  if(response.ok&&!response.redirected&&mime==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')return response;
  const payload=await readJson(response);
  throw Error(payload.error||payload.reason||`O servidor não retornou um arquivo Excel válido [HTTP ${response.status}].`);
 }
 return {readJson,fetchPrepared,requireSpreadsheet};
});
