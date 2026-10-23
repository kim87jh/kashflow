import { anchoredDate } from '@/modules/schedules/expand';

const pad = (n: number) => String(n).padStart(2, '0');
function lastDay(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
/** The day-of-month date in `month`, clamped to the month's last day (e.g. 31일 → 2월 28일). */
export function dayIn(month: string, day: number) {
  return `${month}-${pad(Math.min(day, lastDay(month)))}`;
}
/** First monthly payday on or after today. */
export function nextMonthly(today: string, day: number) {
  const thisMonth = dayIn(today.slice(0, 7), day);
  return thisMonth >= today
    ? thisMonth
    : dayIn(anchoredDate(today.slice(0, 7) + '-01', 1, 'month').slice(0, 7), day);
}
