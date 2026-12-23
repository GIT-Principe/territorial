'use strict';
const DAY=86400000;
const shift=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
function validDate(d){return typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d}
function monday(date){if(!validDate(date))throw Object.assign(Error('Data inválida.'),{status:400});return shift(date,-((new Date(date+'T00:00:00Z').getUTCDay()+6)%7))}
const minutes=s=>/^([01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(s||'')?Number(s.slice(0,2))*60+Number(s.slice(3,5)):null;
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function classify(row){
 if(!row||row.ambiguous||row.absent)return {kind:'unknown'};
 const type=norm(row.type);
 const start=minutes(row.entry),end=minutes(row.exit);
 if(/feriado|afastamento|ferias|dispensa/.test(type))return {kind:'unknown'};
 if(/folga|descanso|sem jornada|nao trabalh/.test(type))return start!==null||end!==null?{kind:'unknown'}:{kind:'off'};
 if(start===null||end===null||start===end)return {kind:'unknown'};
 const finish=end<start?end+1440:end;
 let p=minutes(row.pause),r=minutes(row.return);
 let interval=0;
 if(row.pause||row.return){
  if(p===null||r===null)return {kind:'unknown'};
  if(p<start)p+=1440;if(r<p)r+=1440;
  if(p<start||r>finish||r<=p)return {kind:'unknown'};
  interval=r-p;
 }
 return {kind:'work',start,end:finish,net:finish-start-interval,interval};
}
function rulesFor(week,custom={}){
 const legal=week>='2027-12-16'?2400:week>='2026-12-16'?2520:2640;
 const numeric=(value,fallback,min,max)=>Number.isInteger(value)&&value>=min&&value<=max?value:fallback;
 return {weekly:numeric(custom.weekly,legal,1,legal),rest:numeric(custom.rest,2,2,7),gap:numeric(custom.gap,660,660,1440),consecutive:numeric(custom.consecutive,6,1,6),daily:numeric(custom.daily,480,60,720),breakMin:numeric(custom.breakMin,60,0,180),sunday:numeric(custom.sunday,0,1,4)};
}
function audit(days,week,custom={}){
 const r=rulesFor(week,custom), issues=[], pending=[], add=(code,detail,date)=>issues.push({code,detail,date}), wait=(code,detail,date)=>pending.push({code,detail,date});
 const lookup=d=>classify(days[d]);let total=0,off=0,unknown=0,worked=0;
 const end=shift(week,6);
 if((week<'2026-12-16'&&end>='2026-12-16')||(week<'2027-12-16'&&end>='2027-12-16'))wait('VIGENCIA','Semana cruza mudança de vigência: requer revisão do RH.');
 for(let n=0;n<7;n++){const date=shift(week,n),d=lookup(date);
  if(d.kind==='unknown'){unknown++;wait('DADOS','Jornada ausente, ambígua ou afastamento.',date);continue}
  if(d.kind==='off'){const prev=lookup(shift(date,-1));if(prev.kind==='work'&&prev.end>1440){wait('REPOUSO','Expediente anterior termina neste dia; confirmar repouso efetivo.',date)}else off++;continue}
  worked++;total+=d.net;
  if(d.net>r.daily)add('DIARIA','Carga diária acima da regra configurada.',date);
  const required=d.net>360?r.breakMin:d.net>240?15:0;
  if(d.interval<required)add('INTERVALO','Intervalo intrajornada abaixo da regra configurada.',date);
 }
 if(total>r.weekly)add('SEMANAL','Carga prevista conhecida excede o limite semanal.');
 if(off+unknown<r.rest)add('FOLGAS','Quantidade insuficiente de repousos registrados.');
 else if(off<r.rest)wait('FOLGAS','Repousos não comprovados.');
 let previous=null,streak=0;
 if(Array.from({length:7},(_,i)=>lookup(shift(week,-7+i)).kind).includes('unknown')&&!Array.from({length:7},(_,i)=>lookup(shift(week,-7+i)).kind).includes('off'))wait('HISTORICO','Histórico anterior incompleto para validar dias consecutivos.');
 for(let n=-7;n<=7;n++){const date=shift(week,n),d=lookup(date),abs=(Date.parse(date+'T00:00:00Z')/DAY)*1440;
  if(d.kind==='unknown'){if(n===-1||n===7)wait('LIMITE','Jornada adjacente ausente: interjornada não comprovada.',date);previous=null;streak=0;continue}
  if(d.kind==='off'){streak=0;continue}
  streak++;
  if(n>=0&&n<7&&streak>r.consecutive)add('CONSECUTIVOS','Excesso de dias consecutivos de trabalho.',date);
  if(previous&&(n>=0&&n<=7)&&(previous.date>=week||date<=end)){
   const gap=abs+d.start-previous.finish;if(gap<r.gap)add('INTERJORNADA','Descanso entre expedientes: '+gap+' min (mínimo '+r.gap+').',date);
  }
  previous={date,finish:abs+d.end};
 }
 // Não presumir que a folga legal dominical foi cumprida sem regra e histórico.
 if(!r.sunday)wait('DOMINGOS','Configure o rodízio de domingos aprovado para a categoria.');
 else{const sundays=Array.from({length:r.sunday},(_,i)=>lookup(shift(end,-7*i)).kind);
  if(sundays.every(x=>x==='work'))add('DOMINGOS','Nenhuma folga nos últimos '+r.sunday+' domingos.');
  else if(!sundays.includes('off'))wait('DOMINGOS','Histórico de domingos incompleto.');
 }
 return {total,off,unknown,worked,issues,pending,status:issues.length?'irregular':pending.length?'pendente':'regular',rules:r};
}
function employeeView(db,week){
 const from=shift(week,-21),to=shift(week,7),source=db.pontotelData||{},jornadas=source.jornadas||{};
 const employees=(db.employees||[]).filter(e=>e.pontotelId&&!e.isTest&&!e.pontotelEmployment?.deleted&&(!e.pontotelEmployment?.termination||e.pontotelEmployment.termination>=week)&&(!e.pontotelEmployment?.admission||e.pontotelEmployment.admission<=shift(week,6))).map(e=>{
 const days={};for(let n=-21;n<=7;n++){let d=shift(week,n),x=jornadas[e.id+':'+d];if(x)days[d]={type:x.type,entry:x.entry,pause:x.pause,return:x.return,exit:x.exit,ambiguous:!!x.ambiguous,absent:!!source.absences?.[e.id+':'+d]};}
 return {id:e.id,externalId:String(e.pontotelId),name:e.name,unit:e.unit||'Sem unidade',role:e.jobTitle||'',days};
 });
 return {week,from,to,employees,syncedAt:source.lastImportAt||null,source:'cache'};
}
async function liveView(db,week,client){
 const view=employeeView(db,week),byId=new Map(view.employees.map(e=>[e.externalId,e]));
 const rows=await client.pages('/jornadas-diarias',{inicio_periodo:'maior-igual.'+view.from,fim_periodo:'menor-igual.'+view.to},{});
 const absences=db.pontotelData?.absences||{};
 for(const e of view.employees)e.days={};
 if(!Array.isArray(rows))throw Error('Resposta de jornadas inválida.');
 for(const row of rows){const e=byId.get(String(row.empregado?.id??row.empregado));if(!e||!Array.isArray(row.jornadas))continue;
  for(const j of row.jornadas){const date=String(j.data||'').slice(0,10);if(!validDate(date)||date<view.from||date>view.to)continue;
   const candidate={absent:!!absences[e.id+':'+date],type:String(j.tipoDeJornada||''),entry:String(j.horarioInicio||''),pause:String(j.horarioPausa||''),return:String(j.horarioRetorno||''),exit:String(j.horarioSaida||'')};
   const prev=e.days[date];if(prev&&(prev.ambiguous||Object.keys(candidate).some(k=>candidate[k]!==prev[k])))candidate.ambiguous=true;
   e.days[date]=candidate;
  }
 }
 return {...view,syncedAt:new Date().toISOString(),source:'pontotel'};
}
if(typeof module!=='undefined')module.exports={shift,validDate,monday,classify,rulesFor,audit,employeeView,liveView};
