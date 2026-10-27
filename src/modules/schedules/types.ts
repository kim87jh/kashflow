import type { TransactionKind, Money, LocalDate } from '@/modules/ledger/types';
import type { FxFields } from '@/modules/fx/currency';
export type Schedule = {
  id: string;
  name: string;
  kind: Exclude<TransactionKind, 'debt_payment'> | 'subscription';
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  /** Check or credit card the schedule is paid with; its account is `accountId`. */
  paymentMethodId?: string | null;
  version: number;
  occurrences?: ScheduleOccurrence[];
};
export type ScheduleContext = Pick<
  Schedule,
  'kind' | 'accountId' | 'toAccountId' | 'categoryId'
> & {
  paymentMethodId: string | null;
};
export type ScheduleOccurrence = Omit<ScheduleContext, 'paymentMethodId'> & {
  paymentMethodId?: string | null;
  scheduledOn: LocalDate;
  dueOn: LocalDate;
  amount: Money;
};
export type ScheduleRevision = Partial<ScheduleContext> &
  FxFields & {
    effectiveFrom: LocalDate;
    firstOn: LocalDate;
    interval: 'once' | 'month' | 'year';
    amount: Money;
    status: 'active' | 'paused' | 'cancelled';
  };
export type ScheduleException = {
  originalOn: LocalDate;
  overrideOn: LocalDate | null;
  skip: boolean;
};
export type PlanChange = {
  changedOn: LocalDate;
  charge: ({ amount: Money } & FxFields) | null;
  next: { firstOn: LocalDate; interval: 'month' | 'year'; amount: Money } & FxFields;
};
export type ScheduleInput = {
  schedule: Omit<Schedule, 'id' | 'version'> & { id?: string };
  revision: ScheduleRevision;
  exceptions: ScheduleException[];
  planChange?: PlanChange | null;
};
/** One recorded plan change (upgrade, downgrade, billing cycle change). */
export type PlanChangeRecord = {
  id: string;
  changedOn: LocalDate;
  fromInterval: ScheduleRevision['interval'] | null;
  fromAmount: Money | null;
  fromCurrency: FxFields['currency'];
  fromForeignAmount: string | null;
  chargeAmount: Money | null;
  chargeCurrency: FxFields['currency'];
  chargeForeignAmount: string | null;
  toInterval: 'month' | 'year';
  toAmount: Money;
  toCurrency: FxFields['currency'];
  toForeignAmount: string | null;
  toFirstOn: LocalDate;
};
export type StoredSchedule = Schedule & {
  revisions: ScheduleRevision[];
  exceptions: ScheduleException[];
  planChanges?: PlanChangeRecord[];
};
