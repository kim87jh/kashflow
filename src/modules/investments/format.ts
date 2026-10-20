export function decimalText(value: string) {
  const negative = value.startsWith('-'),
    [whole, fraction] = value.replace(/^[-+]/, '').split('.'),
    tail = fraction?.replace(/0+$/, '');
  return (
    (negative ? '-' : '') +
    new Intl.NumberFormat('ko-KR').format(BigInt(whole)) +
    (tail ? '.' + tail : '')
  );
}
export function historyWithGaps(
  history: Array<{ date: string; totalKrw: string }>,
): Array<{ date: string; totalKrw: string | null }> {
  if (!history.length) return [];
  const sorted = history.toSorted((a, b) => a.date.localeCompare(b.date)),
    values = new Map(sorted.map((x) => [x.date, x.totalKrw])),
    rows: Array<{ date: string; totalKrw: string | null }> = [];
  const end = sorted.at(-1)!.date;
  for (let date = sorted[0].date; date <= end; ) {
    rows.push({ date, totalKrw: values.get(date) ?? null });
    const next = new Date(date + 'T00:00:00Z');
    next.setUTCDate(next.getUTCDate() + 1);
    date = next.toISOString().slice(0, 10);
  }
  return rows;
}
