import { describe, it, expect } from 'vitest';
import { expandSchedule, monthlyEquivalent } from '@/modules/schedules/expand';
import { schedule, revision, SCHEDULE_ID } from '../support/schedule-fixtures';
describe('청구 회차와 월 환산', () => {
  it('연간 구독은 월 환산과 실제 결제월을 구분한다', () => {
    expect(monthlyEquivalent('120000', 'year')).toBe('10000');
    expect(monthlyEquivalent('1000', 'once')).toBeNull();
    const rev = revision({
      firstOn: '2026-12-15',
      effectiveFrom: '2026-12-15',
      interval: 'year',
      amount: '120000',
    });
    expect(
      expandSchedule(schedule(), [rev], [], [], { from: '2026-11-01', to: '2026-11-30' }),
    ).toEqual([]);
    expect(
      expandSchedule(schedule(), [rev], [], [], { from: '2026-12-01', to: '2026-12-31' }),
    ).toHaveLength(1);
  });
  it('31일 기준 월말을 다음 달에도 보존한다', () => {
    expect(
      expandSchedule(schedule(), [revision()], [], [], {
        from: '2026-02-01',
        to: '2026-03-31',
      }).map((x) => x.dueOn),
    ).toEqual(['2026-02-28', '2026-03-31']);
  });
  it('2월 29일 연간 회차는 윤년에 복원한다', () => {
    expect(
      expandSchedule(
        schedule(),
        [revision({ firstOn: '2024-02-29', effectiveFrom: '2024-02-29', interval: 'year' })],
        [],
        [],
        { from: '2027-01-01', to: '2028-12-31' },
      ).map((x) => x.dueOn),
    ).toEqual(['2027-02-28', '2028-02-29']);
  });
  it('중지·재개는 원래 기준일을 유지하고 회차 이동은 ref를 보존한다', () => {
    const revisions = [
      revision(),
      revision({ effectiveFrom: '2026-02-01', status: 'paused' }),
      revision({ effectiveFrom: '2026-03-01' }),
    ];
    const items = expandSchedule(
      schedule(),
      revisions,
      [{ originalOn: '2026-03-31', overrideOn: '2026-04-02', skip: false }],
      [],
      { from: '2026-02-01', to: '2026-04-02' },
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ dueOn: '2026-04-02', ref: { scheduledOn: '2026-03-31' } });
  });
  it('미리 납부한 회차는 실제 날짜와 관계없이 paid로 표시한다', () => {
    const items = expandSchedule(
      schedule(),
      [revision()],
      [],
      [{ source: 'schedule', sourceId: SCHEDULE_ID, scheduledOn: '2026-11-30' }],
      { from: '2026-11-01', to: '2026-11-30' },
    );
    expect(items[0].state).toBe('paid');
  });
  it('건너뛴 회차는 skipped이고 취소는 이후 새 회차를 만들지 않는다', () => {
    const items = expandSchedule(
      schedule(),
      [revision(), revision({ effectiveFrom: '2026-03-01', status: 'cancelled' })],
      [{ originalOn: '2026-02-28', overrideOn: null, skip: true }],
      [],
      { from: '2026-02-01', to: '2026-12-31' },
    );
    expect(items).toHaveLength(1);
    expect(items[0].state).toBe('skipped');
  });
});
