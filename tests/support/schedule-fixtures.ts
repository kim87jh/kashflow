import type { Schedule, ScheduleRevision } from '@/modules/schedules/types';
import { ACCOUNT_ID, CATEGORY_ID } from './ledger-fixtures';
export const SCHEDULE_ID = '00000000-0000-4000-8000-000000000004';
export function schedule(overrides: Partial<Schedule> = {}): Schedule {
  return {
    id: SCHEDULE_ID,
    name: '구독',
    kind: 'subscription',
    accountId: ACCOUNT_ID,
    toAccountId: null,
    categoryId: CATEGORY_ID,
    version: 1,
    ...overrides,
  };
}
export function revision(overrides: Partial<ScheduleRevision> = {}): ScheduleRevision {
  return {
    effectiveFrom: '2026-01-31',
    firstOn: '2026-01-31',
    interval: 'month',
    amount: '10000',
    status: 'active',
    ...overrides,
  };
}
