import 'server-only';
import type {SessionContext} from './auth';
import {requireSessionContext} from './auth';
import {DomainError,errorResponse} from './errors';
import type {Json} from './supabase/database.types';
export function toJson(value:unknown):Json{return JSON.parse(JSON.stringify(value)) as Json;}
export function checkDatabaseError(error:{message:string;code?:string}|null):void{
 if(!error)return;
 const m=error.message;
 if(m.includes('CONFLICT')||error.code==='23505')throw new DomainError('CONFLICT','다른 변경이 반영되었습니다. 최신 상태를 확인해 주세요.',409);
 if(m.includes('NOT_FOUND'))throw new DomainError('NOT_FOUND','항목을 찾을 수 없습니다.',404);
 if(error.code==='42501'||error.code==='23503')throw new DomainError('FORBIDDEN','연결할 수 없는 계좌 또는 항목입니다.',403);
 if(m.includes('FUTURE_DATE'))throw new DomainError('FUTURE_DATE','미래 거래는 예정 거래로 등록해 주세요.',422);
 if(m.includes('REFUND_REASON'))throw new DomainError('REFUND_REASON_REQUIRED','원래 지출을 초과하는 환불은 사유를 입력해 주세요.',422);
 throw new DomainError('INVALID_DATA','입력 내용이나 항목 간 연결을 확인해 주세요.',422);
}
export async function api(request:Request,run:(ctx:SessionContext)=>Promise<unknown>):Promise<Response>{
 try{
  if(!['GET','HEAD','OPTIONS'].includes(request.method)){
   const origin=request.headers.get('origin');
   if(origin&&origin!==new URL(request.url).origin)throw new DomainError('INVALID_ORIGIN','허용되지 않은 요청입니다.',403);
  }
  const ctx=await requireSessionContext();
  return Response.json(await run(ctx),{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return errorResponse(error);}
}
