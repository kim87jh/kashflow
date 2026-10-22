import { createHash } from 'node:crypto';
import { z } from 'zod';
import { api } from '@/lib/api';
import { DomainError } from '@/lib/errors';
import { idSchema, transactionSchema } from '@/modules/ledger/schema';
import { todayInZone } from '@/modules/ledger/dates';
import { saveTransaction } from '@/modules/ledger/server/service';
export const maxDuration = 120;
const MAX_ROWS = 500;
const bodySchema = z.object({
  batchId: idSchema,
  rows: z.array(z.unknown()).min(1).max(MAX_ROWS, `한 번에 ${MAX_ROWS}건까지 올릴 수 있어요.`),
});
// Each row gets a stable request key, so re-sending the same batch never duplicates records.
function rowKey(userId: string, batchId: string, index: number) {
  const h = createHash('sha256').update(`import:${userId}:${batchId}:${index}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export async function POST(request: Request) {
  return api(request, async (ctx) => {
    const { batchId, rows } = bodySchema.parse((await request.json()).input);
    const today = todayInZone(new Date(), ctx.timezone);
    let saved = 0;
    const failed: { index: number; message: string }[] = [];
    for (const [index, raw] of rows.entries()) {
      try {
        const input = transactionSchema.parse(raw);
        if (!['expense', 'refund'].includes(input.kind) || input.id || input.occurrence)
          throw new DomainError('INVALID_IMPORT', '지출 또는 환불만 올릴 수 있어요.', 422);
        if (input.occurredOn > today)
          throw new DomainError('FUTURE_DATE', '미래 날짜는 올릴 수 없어요.', 422);
        await saveTransaction(ctx, input, { key: rowKey(ctx.userId, batchId, index) });
        saved++;
      } catch (error) {
        failed.push({
          index,
          message:
            error instanceof DomainError
              ? error.message
              : error instanceof z.ZodError
                ? (error.issues[0]?.message ?? '입력 내용을 확인해 주세요.')
                : '저장하지 못했어요.',
        });
      }
    }
    return { saved, failed };
  });
}
