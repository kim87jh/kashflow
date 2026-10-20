import {Decimal} from '@/modules/ledger/money';
import {anchoredDate} from '@/modules/schedules/expand';
import type {Debt,DebtTerms,DebtPayment,DebtProjection,DebtInstallment} from './types';
import type {ForecastItem} from '@/modules/forecast/types';
function monthEnd(day:string){const date=new Date(`${day.slice(0,7)}-01T00:00:00Z`);date.setUTCMonth(date.getUTCMonth()+1);date.setUTCDate(0);return date.toISOString().slice(0,10);}
export function projectDebt(debt:Debt,terms:DebtTerms[],payments:DebtPayment[],asOf:string):DebtProjection{
 const valid=payments.filter(p=>p.paidOn>=debt.basisOn&&p.paidOn<=asOf);
 const outstanding=Decimal.max(0,new Decimal(debt.principal).minus(valid.reduce((sum,p)=>sum.plus(p.principal),new Decimal(0))));
 const base={outstanding:outstanding.toFixed(0),estimatedEndOn:null,items:[] as ForecastItem[],schedule:[] as DebtInstallment[]};
 if(outstanding.isZero())return{...base,status:'paid'};
 const revisions=terms.toSorted((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));
 if(!revisions.length)return{...base,status:'beyond_horizon'};
 const paid=new Set(valid.filter(p=>p.kind==='regular').map(p=>p.scheduledOn));
 const candidates:{due:string;term:DebtTerms}[]=[];
 // Revisions select dates within their effective segment, retaining older paid dates.
 for(let month=0;month<2400;month++){
  const first=anchoredDate(debt.basisOn.slice(0,7)+'-01',month,'month'),last=Number(monthEnd(first).slice(8));
  revisions.forEach((term,index)=>{const due=first.slice(0,8)+String(Math.min(last,term.payDay)).padStart(2,'0');if(due>=debt.basisOn&&due>=term.effectiveFrom&&(!revisions[index+1]||due<revisions[index+1].effectiveFrom))candidates.push({due,term});});
 }
 candidates.sort((a,b)=>a.due.localeCompare(b.due));
 const makeItem=(due:string,amount:string):ForecastItem=>({ref:{source:'debt',sourceId:debt.id,scheduledOn:due},dueOn:due,kind:'debt_payment',amount,direction:'out',categoryId:debt.categoryId,state:'pending'});
 let reserved=new Decimal(0),cycleStart=debt.basisOn;
 for(let i=0;i<candidates.length;i++){
  const {due,term}=candidates[i],start=cycleStart;cycleStart=due;
  if(paid.has(due))continue;
  if(base.schedule.length>=1200)break;
  const available=outstanding.minus(reserved);
  const historical=new Decimal(debt.principal).minus(valid.filter(p=>p.paidOn<=start).reduce((sum,p)=>sum.plus(p.principal),new Decimal(0))).minus(reserved);
  const interest=Decimal.max(0,historical).mul(term.annualRatePct).div(1200).toDecimalPlaces(0);
  const monthly=new Decimal(term.monthlyPayment);
  if(monthly.lte(interest)&&!revisions.some(r=>r.effectiveFrom>due)){
   // Cash obligations still exist when this payment cannot amortize the loan.
   const limit=monthEnd(anchoredDate(asOf,1,'month'));
   base.items.push(...candidates.slice(i).filter(c=>c.due<=limit&&!paid.has(c.due)).map(c=>makeItem(c.due,c.term.monthlyPayment)));
   return{...base,status:'unpayable'};
  }
  const principal=Decimal.min(available,Decimal.max(0,monthly.minus(interest)));
  const total=principal.plus(interest).toFixed(0);
  base.schedule.push({scheduledOn:due,principal:principal.toFixed(0),interest:interest.toFixed(0),total});base.items.push(makeItem(due,total));reserved=reserved.plus(principal);
  if(reserved.gte(outstanding))return{...base,status:'amortizing',estimatedEndOn:due<asOf?monthEnd(asOf):due};
 }
 return{...base,status:'beyond_horizon'};
}
