import { api } from '@/lib/api';
import { DomainError } from '@/lib/errors';
import { transactionSchema, mutationSchema } from '@/modules/ledger/schema';
import { todayInZone } from '@/modules/ledger/dates';
import { saveTransaction } from '@/modules/ledger/server/service';
import { saveSchedule } from '@/modules/schedules/server/service';
export async function POST(request: Request) {
  return api(request, async (ctx) => {
    const body = await request.json(),
      input = transactionSchema.parse(body.input),
      meta = mutationSchema.parse(body.meta);
    if (input.occurredOn > todayInZone(new Date(), ctx.timezone)) {
      if (input.kind === 'debt_payment')
        throw new DomainError('USE_DEBT_PAYMENT', '상환은 부채 관리에서 등록해 주세요.', 422);
      if (input.id || input.refundOfId || input.occurrence)
        throw new DomainError(
          'FUTURE_EDIT',
          '실제 거래의 수정·환불은 실제 날짜로 기록해 주세요. 새 예정 거래는 별도로 추가할 수 있습니다.',
          422,
        );
      const schedule = await saveSchedule(
        ctx,
        {
          schedule: {
            name:
              input.memo ||
              {
                expense: '예정 지출',
                income: '예정 수입',
                refund: '예정 환불',
                transfer: '예정 이체',
                investment_in: '투자 입금 예정',
                investment_out: '투자 출금 예정',
                debt_payment: '상환 예정',
              }[input.kind],
            kind: input.kind,
            accountId: input.accountId,
            toAccountId: input.toAccountId,
            categoryId: input.categoryId,
            paymentMethodId: input.kind === 'expense' ? input.paymentMethodId : null,
          },
          revision: {
            effectiveFrom: input.occurredOn,
            firstOn: input.occurredOn,
            amount: input.amount,
            interval: 'once',
            status: 'active',
            currency: input.currency,
            foreignAmount: input.foreignAmount,
            fxRate: input.fxRate,
            fxRateOn: input.fxRateOn,
          },
          exceptions: [],
        },
        meta,
      );
      return { kind: 'scheduled', scheduleId: schedule.id };
    }
    return { kind: 'actual', transaction: await saveTransaction(ctx, input, meta) };
  });
}
