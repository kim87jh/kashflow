import type { OccurrenceRef } from '@/modules/ledger/types';
import { Decimal } from '@/modules/ledger/money';
import type { ForecastItem } from '@/modules/forecast/types';
import type { Schedule, ScheduleRevision, ScheduleException, ScheduleContext } from './types';
export function revisionContext(schedule: Schedule, revision?: ScheduleRevision): ScheduleContext {
  return {
    kind: revision?.kind ?? schedule.kind,
    accountId: revision?.accountId ?? schedule.accountId,
    toAccountId: revision?.toAccountId === undefined ? schedule.toAccountId : revision.toAccountId,
    categoryId: revision?.categoryId === undefined ? schedule.categoryId : revision.categoryId,
    paymentMethodId:
      revision?.paymentMethodId === undefined
        ? (schedule.paymentMethodId ?? null)
        : revision.paymentMethodId,
  };
}
/** The revision whose conditions apply to an occurrence originally due on `on`. */
export function revisionOn(
  revisions: ScheduleRevision[],
  on: string,
): ScheduleRevision | undefined {
  const sorted = revisions.toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return sorted.filter((r) => r.effectiveFrom <= on).at(-1) ?? sorted[0];
}
/**
 * The revision describing the plan in force on `today`. A one-time charge from a plan change is
 * skipped when a later plan exists, so the card shows the plan rather than the one-off charge.
 */
export function currentPlan(revisions: ScheduleRevision[], today: string) {
  const sorted = revisions.toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const index = sorted.findLastIndex((r) => r.effectiveFrom <= today);
  const current = sorted[Math.max(index, 0)];
  if (current?.interval === 'once' && sorted[index + 1] && sorted[index + 1].interval !== 'once')
    return sorted[index + 1];
  return current;
}
export function scheduleContextOn(
  schedule: Schedule,
  revisions: ScheduleRevision[],
  on: string,
): ScheduleContext {
  const frozen = schedule.occurrences?.find((o) => o.scheduledOn === on);
  if (frozen)
    return {
      kind: frozen.kind,
      accountId: frozen.accountId,
      toAccountId: frozen.toAccountId,
      categoryId: frozen.categoryId,
      paymentMethodId: frozen.paymentMethodId ?? null,
    };
  return revisionContext(
    schedule,
    revisions
      .toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
      .filter((r) => r.effectiveFrom <= on)
      .at(-1),
  );
}
export function monthlyEquivalent(
  amount: string,
  interval: ScheduleRevision['interval'],
): string | null {
  return interval === 'once'
    ? null
    : new Decimal(amount).div(interval === 'year' ? 12 : 1).toFixed(0);
}
export function anchoredDate(firstOn: string, offset: number, interval: 'month' | 'year'): string {
  const [year, month, day] = firstOn.split('-').map(Number);
  const target = new Date(
    Date.UTC(year, month - 1 + (interval === 'year' ? offset * 12 : offset), 1),
  );
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}
export function expandSchedule(
  schedule: Schedule,
  revisions: ScheduleRevision[],
  exceptions: ScheduleException[],
  settled: OccurrenceRef[],
  range: { from: string; to: string },
): ForecastItem[] {
  const sorted = revisions.toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)),
    items: ForecastItem[] = [];
  const paid = new Set(
    settled
      .filter((r) => r.source === 'schedule' && r.sourceId === schedule.id)
      .map((r) => r.scheduledOn),
  );
  const maxOriginal = exceptions.reduce(
    (max, e) => (e.originalOn > max ? e.originalOn : max),
    range.to,
  );
  for (let index = 0; index < sorted.length; index++) {
    const revision = sorted[index],
      end = sorted[index + 1]?.effectiveFrom;
    if (revision.status !== 'active') continue;
    const context = revisionContext(schedule, revision);
    // An absolute anchor prevents February clipping from drifting later months.
    for (let n = 0; n < 20000; n++) {
      const original =
        revision.interval === 'once'
          ? revision.firstOn
          : anchoredDate(revision.firstOn, n, revision.interval);
      if (original > maxOriginal || (end && original >= end)) break;
      if (original >= revision.effectiveFrom) {
        const exception = exceptions.find((e) => e.originalOn === original),
          dueOn = exception?.overrideOn ?? original;
        if (dueOn >= range.from && dueOn <= range.to)
          items.push({
            ref: { source: 'schedule', sourceId: schedule.id, scheduledOn: original },
            dueOn,
            kind: context.kind,
            amount: revision.amount,
            paymentMethodId: context.paymentMethodId,
            currency: revision.currency ?? null,
            foreignAmount: revision.foreignAmount ?? null,
            direction:
              context.kind === 'transfer'
                ? 'neutral'
                : ['income', 'refund', 'investment_out'].includes(context.kind)
                  ? 'in'
                  : 'out',
            categoryId: context.categoryId,
            state: paid.has(original) ? 'paid' : exception?.skip ? 'skipped' : 'pending',
          });
      }
      if (revision.interval === 'once') break;
    }
  }
  const preserved = new Map(items.map((item) => [item.ref.scheduledOn, item]));
  for (const occurrence of schedule.occurrences ?? []) {
    const original = occurrence.scheduledOn,
      isPaid = paid.has(original),
      exception = exceptions.find((e) => e.originalOn === original),
      dueOn = isPaid ? occurrence.dueOn : (exception?.overrideOn ?? original);
    preserved.delete(original);
    if (dueOn < range.from || dueOn > range.to) continue;
    preserved.set(original, {
      ref: { source: 'schedule', sourceId: schedule.id, scheduledOn: original },
      dueOn,
      kind: occurrence.kind,
      amount: occurrence.amount,
      paymentMethodId: occurrence.paymentMethodId ?? null,
      direction:
        occurrence.kind === 'transfer'
          ? 'neutral'
          : ['income', 'refund', 'investment_out'].includes(occurrence.kind)
            ? 'in'
            : 'out',
      categoryId: occurrence.categoryId,
      state: isPaid ? 'paid' : exception?.skip ? 'skipped' : 'pending',
    });
  }
  return Array.from(preserved.values()).toSorted((a, b) => a.dueOn.localeCompare(b.dueOn));
}
