import type { TransactionKind, Money, LocalDate } from '@/modules/ledger/types';
export type Schedule = {
  id: string;
  name: string;
  kind: Exclude<TransactionKind, 'debt_payment'> | 'subscription';
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  version: number;
  occurrences?: ScheduleOccurrence[];
};
export type ScheduleContext = Pick<Schedule, 'kind' | 'accountId' | 'toAccountId' | 'categoryId'>;
export type ScheduleOccurrence = ScheduleContext & {
  scheduledOn: LocalDate;
  dueOn: LocalDate;
  amount: Money;
};
export type ScheduleRevision = Partial<ScheduleContext> & {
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
export type ScheduleInput = {
  schedule: Omit<Schedule, 'id' | 'version'> & { id?: string };
  revision: ScheduleRevision;
  exceptions: ScheduleException[];
};
export type StoredSchedule = Schedule & {
  revisions: ScheduleRevision[];
  exceptions: ScheduleException[];
};
