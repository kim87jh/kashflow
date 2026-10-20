import {api} from '@/lib/api';
import {transactionSchema,mutationSchema} from '@/modules/ledger/schema';
import {saveTransaction} from '@/modules/ledger/server/service';
export async function POST(request:Request){return api(request,async ctx=>{const body=await request.json();return {kind:'actual',transaction:await saveTransaction(ctx,transactionSchema.parse(body.input),mutationSchema.parse(body.meta))};});}
