import { api } from '@/lib/api';
import { DomainError } from '@/lib/errors';
import { mutationSchema, idSchema, occurrenceSchema } from '@/modules/ledger/schema';
import { settleSchedule } from '@/modules/schedules/server/service';
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return api(request, async (ctx) => {
    const body = await request.json(),
      id = idSchema.parse((await params).id),
      ref = occurrenceSchema.parse(body.input.ref);
    if (ref.sourceId !== id || ref.source !== 'schedule')
      throw new DomainError('INVALID_REF', '결제할 일정을 확인해 주세요.', 422);
    return settleSchedule(ctx, ref, body.input.entry, mutationSchema.parse(body.meta));
  });
}
