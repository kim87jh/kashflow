import { z } from 'zod';
import { api } from '@/lib/api';
import { DomainError } from '@/lib/errors';
import { todayInZone } from '@/modules/ledger/dates';
import { dateSchema } from '@/modules/ledger/schema';
import { FOREIGN_CURRENCIES } from '@/modules/fx/currency';
import { getKrwRate } from '@/modules/fx/server/rates';
const query = z.object({
  currency: z.enum(FOREIGN_CURRENCIES),
  date: dateSchema.nullable(),
});
export async function GET(request: Request) {
  return api(request, async (ctx) => {
    const url = new URL(request.url);
    const { currency, date } = query.parse({
      currency: url.searchParams.get('currency'),
      date: url.searchParams.get('date') || null,
    });
    try {
      return await getKrwRate(currency, date, todayInZone(new Date(), ctx.timezone));
    } catch {
      throw new DomainError(
        'FX_UNAVAILABLE',
        '환율을 불러오지 못했어요. 원화 금액을 직접 입력해 주세요.',
        503,
      );
    }
  });
}
