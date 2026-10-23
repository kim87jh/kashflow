import { Decimal } from '@/modules/ledger/money';
import type { PaymentMethod, Transaction } from '@/modules/ledger/types';
import type { ForecastItem } from '@/modules/forecast/types';

function lastDay(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
function dateIn(year: number, month: number, day: number) {
  // month is 1-based; days beyond the month end clamp to its last day.
  const y = year + Math.floor((month - 1) / 12),
    m = ((((month - 1) % 12) + 12) % 12) + 1;
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, lastDay(y, m))).padStart(2, '0')}`;
}
/** Statement closing date and the bank withdrawal date for a credit card purchase. */
export function cardCycle(purchasedOn: string, closingDay: number, payDay: number) {
  const [y, m] = purchasedOn.split('-').map(Number);
  let closeOn = dateIn(y, m, closingDay);
  let closeYear = y,
    closeMonth = m;
  if (purchasedOn > closeOn) {
    closeMonth = m + 1;
    closeOn = dateIn(y, closeMonth, closingDay);
    closeYear = Number(closeOn.slice(0, 4));
    closeMonth = Number(closeOn.slice(5, 7));
  }
  // The bill is paid on the first pay day strictly after the statement closes.
  let billOn = dateIn(closeYear, closeMonth, payDay);
  if (billOn <= closeOn) billOn = dateIn(closeYear, closeMonth + 1, payDay);
  return { closeOn, billOn };
}
export type CardBill = {
  methodId: string;
  accountId: string;
  billOn: string;
  closeOn: string;
  amount: string;
  count: number;
};
const signed = (t: Transaction) => new Decimal(t.amount).mul(t.kind === 'refund' ? -1 : 1);
/** Credit card purchases grouped into the bills that leave the settlement account. */
export function cardBills(methods: PaymentMethod[], transactions: Transaction[]): CardBill[] {
  const credit = new Map(methods.filter((m) => m.kind === 'credit').map((m) => [m.id, m]));
  const bills = new Map<string, CardBill & { total: Decimal }>();
  for (const t of transactions) {
    const method = t.paymentMethodId ? credit.get(t.paymentMethodId) : undefined;
    if (!method || !['expense', 'refund'].includes(t.kind)) continue;
    const { closeOn, billOn } = cardCycle(t.occurredOn, method.closingDay!, method.payDay!);
    const key = `${method.id}:${billOn}`;
    const bill = bills.get(key) ?? {
      methodId: method.id,
      accountId: method.accountId,
      billOn,
      closeOn,
      amount: '0',
      count: 0,
      total: new Decimal(0),
    };
    bill.total = bill.total.plus(signed(t));
    bill.count += 1;
    bills.set(key, bill);
  }
  return Array.from(bills.values())
    .map(({ total, ...bill }) => ({ ...bill, amount: total.toFixed(0) }))
    .toSorted((a, b) => a.billOn.localeCompare(b.billOn));
}
export function isDeferred(t: Transaction, methods: PaymentMethod[]) {
  return (
    !!t.paymentMethodId &&
    ['expense', 'refund'].includes(t.kind) &&
    methods.some((m) => m.id === t.paymentMethodId && m.kind === 'credit')
  );
}
/** The day money leaves the bank: a credit card's bill date, otherwise the day itself. */
export function cashDate(on: string, method: PaymentMethod | undefined | null): string {
  return method?.kind === 'credit' && method.closingDay && method.payDay
    ? cardCycle(on, method.closingDay, method.payDay).billOn
    : on;
}
/**
 * Planned spending paid by credit card still counts as spending on its due date, but the cash
 * leaves on the card's bill date. Debt installments on a card are already due on that bill date.
 */
export function withCardTiming(items: ForecastItem[], methods: PaymentMethod[]): ForecastItem[] {
  if (!methods.length) return items;
  const byId = new Map(methods.map((m) => [m.id, m]));
  return items.map((item) =>
    item.paymentMethodId && item.ref.source === 'schedule'
      ? { ...item, cashOn: cashDate(item.dueOn, byId.get(item.paymentMethodId)) }
      : item,
  );
}
