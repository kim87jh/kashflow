import type {OccurrenceRef} from '@/modules/ledger/types';
import {Decimal} from '@/modules/ledger/money';
import type {ForecastItem} from '@/modules/forecast/types';
import type {Schedule,ScheduleRevision,ScheduleException} from './types';
export function monthlyEquivalent(amount:string,interval:ScheduleRevision['interval']):string|null{return interval==='once'?null:new Decimal(amount).div(interval==='year'?12:1).toFixed(0);}
export function anchoredDate(firstOn:string,offset:number,interval:'month'|'year'):string{
 const [year,month,day]=firstOn.split('-').map(Number);
 const target=new Date(Date.UTC(year,month-1+(interval==='year'?offset*12:offset),1));
 const last=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();
 return `${target.getUTCFullYear()}-${String(target.getUTCMonth()+1).padStart(2,'0')}-${String(Math.min(day,last)).padStart(2,'0')}`;
}
export function expandSchedule(schedule:Schedule,revisions:ScheduleRevision[],exceptions:ScheduleException[],settled:OccurrenceRef[],range:{from:string;to:string}):ForecastItem[]{
 const sorted=revisions.toSorted((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom)),items:ForecastItem[]=[];
 const paid=new Set(settled.filter(r=>r.source==='schedule'&&r.sourceId===schedule.id).map(r=>r.scheduledOn));
 const maxOriginal=exceptions.reduce((max,e)=>e.originalOn>max?e.originalOn:max,range.to);
 for(let index=0;index<sorted.length;index++){
  const revision=sorted[index],end=sorted[index+1]?.effectiveFrom;
  if(revision.status!=='active')continue;
  // An absolute anchor prevents February clipping from drifting later months.
  for(let n=0;n<20000;n++){
   const original=revision.interval==='once'?revision.firstOn:anchoredDate(revision.firstOn,n,revision.interval);
   if(original>maxOriginal||(end&&original>=end))break;
   if(original>=revision.effectiveFrom){
    const exception=exceptions.find(e=>e.originalOn===original),dueOn=exception?.overrideOn??original;
    if(dueOn>=range.from&&dueOn<=range.to)items.push({ref:{source:'schedule',sourceId:schedule.id,scheduledOn:original},dueOn,kind:schedule.kind,amount:revision.amount,direction:schedule.kind==='transfer'?'neutral':['income','refund','investment_out'].includes(schedule.kind)?'in':'out',categoryId:schedule.categoryId,state:paid.has(original)?'paid':exception?.skip?'skipped':'pending'});
   }
   if(revision.interval==='once')break;
  }
 }
 return items.toSorted((a,b)=>a.dueOn.localeCompare(b.dueOn));
}
