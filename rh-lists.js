(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.RHLists=factory();
})(globalThis,function(){
  'use strict';
  const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
  function employees(records,{query='',unit=''}={}){
    const text=fold(query.trim()),digits=/^[\d\s()+.-]+$/.test(query)?query.replace(/\D/g,''):'';
    return records.filter(e=>(!unit||e.unit===unit)&&(!text||fold(`${e.name} ${e.unit} ${e.id} ${e.phone||''}`).includes(text)||(digits&&String(e.phone||'').includes(digits)))).sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR')||String(a.id).localeCompare(String(b.id)));
  }
  function cases(records,{query='',stage='',type='',unit='',date='',employeeId=''}={}){
    const text=fold(query.trim()),priority={complemento:0,aguardando:1,recebida:2,revisada:3,cancelada:4};
    return records.filter(c=>(!employeeId||c.employeeId===employeeId)&&(!unit||c.unit===unit)&&(!date||c.date===date)&&(!stage||(stage==='pending'?['aguardando','complemento'].includes(c.status):stage===c.status))&&(!type||c.type===type)&&(!text||fold(`${c.employeeName} ${c.unit} ${c.id} ${c.rhReview?.reason??c.reason??''} ${c.rhReview?.detail??c.detail??''}`).includes(text))).sort((a,b)=>(priority[a.status]??4)-(priority[b.status]??4)||String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||''))||String(a.id).localeCompare(String(b.id)));
  }
  function page(records,number=1,size=15){
    size=Math.max(1,Math.floor(Number(size)||15));
    const total=records.length,pages=Math.max(1,Math.ceil(total/size));
    number=Math.max(1,Math.min(pages,Math.floor(Number(number)||1)));
    const offset=(number-1)*size;
    return {items:records.slice(offset,offset+size),number,pages,total,start:total?offset+1:0,end:Math.min(total,offset+size)};
  }
  return {employees,cases,page};
});
