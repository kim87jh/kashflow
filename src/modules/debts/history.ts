// Installments that already fell due, with what was actually paid for each.
import { Decimal } from '@/modules/ledger/money';
import { anchoredDate } from '@/modules/schedules/expand';
import { projectDebt } from './project';
import type { Debt, DebtPayment, DebtTerms, InstallmentOverride, StoredDebt } from './types';

type DebtBasis = Pick<Debt, 'principal' | 'basisOn'> & { firstDueOn?: string | null };
function lastDayOf(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
/** Every pay day from the basis date through `until`, numbered from 1, with its terms. */
export function dueDates(debt: DebtBasis, terms: DebtTerms[], until: string) {
  const revisions = terms.toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const dates: { no: number; due: string; term: DebtTerms }[] = [];
  if (!revisions.length || until < debt.basisOn) return dates;
  const start = debt.firstDueOn && debt.firstDueOn > debt.basisOn ? debt.firstDueOn : debt.basisOn;
  for (let n = 0; n < 1200; n++) {
    const month = anchoredDate(debt.basisOn.slice(0, 7) + '-01', n, 'month').slice(0, 7);
    if (`${month}-01` > until) break;
    revisions.forEach((term, index) => {
      const due = `${month}-${String(Math.min(lastDayOf(month), term.payDay)).padStart(2, '0')}`;
      const next = revisions[index + 1];
      // The first terms also cover dates before their effective day (the loan's start).
      const from = index === 0 ? debt.basisOn : term.effectiveFrom;
      if (due >= start && due <= until && due >= from && (!next || due < next.effectiveFrom))
        dates.push({ no: 0, due, term });
    });
  }
  return dates.toSorted((a, b) => a.due.localeCompare(b.due)).map((d, i) => ({ ...d, no: i + 1 }));
}
export type HistoryRow = {
  no: number;
  scheduledOn: string;
  /** Amount the terms call for: interest on the balance plus principal, up to the monthly payment. */
  expected: string;
  amount: string;
  principal: string;
  interest: string;
  fee: string;
  paid: boolean;
  balanceAfter: string;
  /** Recorded payment for this installment, if any. */
  payment?: DebtPayment & { version?: number };
  /** True when the row differs from what is recorded. */
  changed: boolean;
};
export type HistoryOverride = InstallmentOverride;
/**
 * Past installments from the basis date through `until`. Interest each month is
 * balance × annual rate ÷ 12, rounded to the won; a payment covers interest first, then principal.
 * Rows without a recorded payment default to `defaultPaid`.
 */
export function installmentHistory(
  debt: DebtBasis,
  terms: DebtTerms[],
  payments: (DebtPayment & { version?: number })[],
  until: string,
  overrides: Record<string, HistoryOverride> = {},
  defaultPaid = false,
): HistoryRow[] {
  let balance = new Decimal(debt.principal || '0');
  const extraBefore = (on: string, after: string) =>
    payments
      .filter((p) => p.kind === 'extra' && p.paidOn > after && p.paidOn <= on)
      .reduce((s, p) => s.plus(p.principal), new Decimal(0));
  const rows: HistoryRow[] = [];
  let previous = debt.basisOn;
  for (const { no, due, term } of dueDates(debt, terms, until)) {
    balance = Decimal.max(0, balance.minus(extraBefore(due, previous)));
    previous = due;
    if (balance.isZero()) break;
    const interest = balance
      .mul(term.annualRatePct || '0')
      .div(1200)
      .toDecimalPlaces(0);
    const expected = Decimal.min(new Decimal(term.monthlyPayment || '0'), balance.plus(interest));
    const payment = payments.find((p) => p.kind === 'regular' && p.scheduledOn === due);
    const recorded = payment
      ? new Decimal(payment.principal).plus(payment.interest).plus(payment.fee)
      : null;
    const override = overrides[due] ?? {};
    const paid = override.paid ?? (payment ? true : defaultPaid);
    const amountText = override.amount ?? (recorded ?? expected).toFixed(0);
    const amount = /^\d+$/.test(amountText) ? new Decimal(amountText) : new Decimal(0);
    let principal = new Decimal(0),
      paidInterest = new Decimal(0),
      fee = new Decimal(0);
    if (paid) {
      if (payment && recorded!.eq(amount)) {
        principal = new Decimal(payment.principal);
        paidInterest = new Decimal(payment.interest);
        fee = new Decimal(payment.fee);
      } else {
        paidInterest = Decimal.min(amount, interest);
        principal = Decimal.min(balance, amount.minus(paidInterest));
        // Anything beyond interest and the remaining balance is kept as interest.
        paidInterest = amount.minus(principal);
      }
      balance = balance.minus(principal);
    }
    const changed = payment
      ? !paid ||
        !recorded!.eq(amount) ||
        !principal.eq(payment.principal) ||
        !paidInterest.eq(payment.interest)
      : paid;
    rows.push({
      no,
      scheduledOn: due,
      expected: expected.toFixed(0),
      amount: amount.toFixed(0),
      principal: principal.toFixed(0),
      interest: paidInterest.toFixed(0),
      fee: fee.toFixed(0),
      paid,
      balanceAfter: balance.toFixed(0),
      payment,
      changed,
    });
  }
  return rows;
}
/** 현재 회차: installments due through today, and the next one. */
export function installmentProgress(
  debt: DebtBasis,
  terms: DebtTerms[],
  today: string,
  totalEstimate: number | null,
) {
  const past = dueDates(debt, terms, today);
  const upcoming = dueDates(debt, terms, anchoredDate(today, 2, 'month')).find(
    (d) => d.due > today,
  );
  return {
    passed: past.length,
    nextNo: past.length + 1,
    nextOn: upcoming?.due ?? null,
    total: totalEstimate,
  };
}

/** 월 납입액: 무이자는 원금 ÷ 개월 수(올림), 유이자는 원리금균등 = P·r ÷ (1 − (1 + r)^−n). */
export function installmentPayment(principal: string, ratePct: string, months: number) {
  if (!/^\d+$/.test(principal) || !months) return '';
  const p = new Decimal(principal),
    r = new Decimal(ratePct || '0').div(1200);
  if (r.isZero()) return p.div(months).ceil().toFixed(0);
  return p
    .mul(r)
    .div(new Decimal(1).minus(r.plus(1).pow(-months)))
    .ceil()
    .toFixed(0);
}

/**
 * Repayments are not recorded as separate transactions (the real money shows up in 지출 as a
 * card bill or bank transfer). Every installment due through today counts as paid at its
 * calculated amount, except the ones marked otherwise.
 */
export function debtPayments(
  debt: DebtBasis & { id: string; terms: DebtTerms[]; installments?: Debt['installments'] },
  today: string,
): DebtPayment[] {
  return installmentHistory(debt, debt.terms, [], today, debt.installments ?? {}, true)
    .filter((r) => r.paid && r.amount !== '0')
    .map((r) => ({
      id: `${debt.id}:${r.scheduledOn}`,
      transactionId: '',
      paidOn: r.scheduledOn,
      principal: r.principal,
      interest: r.interest,
      fee: '0',
      kind: 'regular' as const,
      scheduledOn: r.scheduledOn,
    }));
}
/** Repayment projection of a saved debt, using the installments taken as paid. */
export function projectStoredDebt(debt: StoredDebt, today: string) {
  return projectDebt(debt, debt.terms, debtPayments(debt, today), today);
}
/** Installments due through today, as shown in 실제 상환 내역. */
export function pastInstallments(debt: StoredDebt, today: string) {
  return installmentHistory(debt, debt.terms, [], today, debt.installments ?? {}, true);
}
