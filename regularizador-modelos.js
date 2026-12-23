'use strict';
const jornadaModelos=(()=>{
 const off=()=>({type:'folga'}), work=(entry,exit,pause='',ret='')=>({type:'trabalho',entry,exit,pause,return:ret});
 const normal=work('08:00','18:00','12:00','13:36'), tarde=work('16:00','22:00'), lucas=work('08:00','19:00','12:00','13:00'), douglas=work('08:00','19:00','13:00','14:00'), marcio=work('09:00','20:00','14:00','15:30');
 const a=(fim,quarta=false)=>quarta?[off(),tarde,tarde,tarde,tarde,fim,off()]:[off(),off(),tarde,tarde,tarde,fim,fim];
 return [
 ['tere1','Motorista Teresópolis 1',2520,[normal,normal,normal,normal,normal,off(),off()]],
 ['tere2','Motorista Teresópolis 2',2520,[normal,off(),normal,normal,normal,normal,off()]],
 ['manut','Manutenção',2520,[normal,normal,normal,normal,normal,off(),off()]],
 ['lucas1','Lucas – escala 1',2280,a(lucas)],['lucas2','Lucas – escala 2 (4ª semana)',2040,a(lucas,true)],
 ['douglas1','Douglas – escala 1',2280,a(douglas)],['douglas2','Douglas – escala 2',2040,a(douglas,true)],
 ['marcio1','Márcio – semanas 1 a 3',2220,a(marcio)],['marcio2','Márcio – semana 4',2220,[off(),marcio,tarde,tarde,tarde,marcio,off()]]
 ].map(([id,name,target,days])=>({id,name,target,days}));
})();
if(typeof module!=='undefined')module.exports=jornadaModelos;
