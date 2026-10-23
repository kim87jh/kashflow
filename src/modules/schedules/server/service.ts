import 'server-only';
import { z } from 'zod';
import type { SessionContext } from '@/lib/auth';
import { checkDatabaseError, toJson } from '@/lib/api';
import { getRawData, transactionRecord } from '@/modules/ledger/server/service';
import { transactionSchema, occurrenceSchema } from '@/modules/ledger/schema';
import type { OccurrenceRef, TransactionInput, MutationMeta } from '@/modules/ledger/types';
import type { ScheduleInput, Schedule } from '../types';
import { planChangeSchema, scheduleInput, scheduleRecord, storedSchedule } from '../schema';
import { derivedKey } from '@/lib/derived-key';
import { expandSchedule } from '../expand';
export async function saveScheduleChanges(
  ctx: SessionContext,
  input: unknown,
  meta: MutationMeta,
): Promise<Schedule> {
  const parsed = scheduleInput.parse(input);
  const { data, error } = await ctx.supabase.rpc('save_schedule', {
    p_schedule: toJson(parsed.schedule),
    p_revision: toJson(parsed.revision),
    p_exceptions: toJson(parsed.exceptions),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
  const saved = scheduleRecord.parse(data);
  if (!parsed.planChange) return saved;
  return changeSchedulePlan(ctx, saved.id, parsed.planChange, {
    key: derivedKey(meta.key, 'plan'),
    expectedVersion: saved.version,
  });
}
/** Records an upgrade/downgrade: an optional one-time charge, then the new plan. */
export async function changeSchedulePlan(
  ctx: SessionContext,
  scheduleId: string,
  input: unknown,
  meta: MutationMeta,
): Promise<Schedule> {
  const change = planChangeSchema.parse(input);
  const { data, error } = await ctx.supabase.rpc('change_schedule_plan', {
    p_schedule_id: scheduleId,
    p_change: toJson(change),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion ?? 0,
  });
  checkDatabaseError(error);
  return scheduleRecord.parse(data);
}
export async function saveSchedule(ctx: SessionContext, input: ScheduleInput, meta: MutationMeta) {
  return saveScheduleChanges(ctx, input, meta);
}
export async function getScheduledItems(ctx: SessionContext, range: { from: string; to: string }) {
  const raw = await getRawData(ctx);
  const schedules = z.array(storedSchedule).parse(raw.schedules ?? []);
  const settled = raw.transactions.flatMap((t) => (t.occurrence ? [t.occurrence] : []));
  return schedules.flatMap((s) => expandSchedule(s, s.revisions, s.exceptions, settled, range));
}
export async function settleSchedule(
  ctx: SessionContext,
  ref: OccurrenceRef,
  entry: TransactionInput,
  meta: MutationMeta,
) {
  const { data, error } = await ctx.supabase.rpc('settle_schedule', {
    p_ref: toJson(occurrenceSchema.parse(ref)),
    p_entry: toJson(transactionSchema.parse(entry)),
    p_key: meta.key,
    p_expected_version: meta.expectedVersion,
  });
  checkDatabaseError(error);
  return transactionRecord.parse(data);
}
