'use client';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip } from 'recharts';
import { formatKrw } from '@/modules/ledger/money';
import { historyWithGaps } from '../format';
export function ValuationChart({
  history,
}: {
  history: Array<{ date: string; totalKrw: string }>;
}) {
  const rows = historyWithGaps(history);
  return (
    <section className="card section-gap">
      <div className="card-head">
        <h2>평가액의 흐름</h2>
        <span className="tag">일별 원화 평가</span>
      </div>
      <div className="card-body">
        {!rows.length ? (
          <p className="muted">완전한 평가를 조회하면 이력이 쌓입니다.</p>
        ) : (
          <>
            <div className="chart-box" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={rows.map((x) => ({
                    ...x,
                    plot: x.totalKrw === null ? null : Number(x.totalKrw),
                  }))}
                >
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(v) => v.slice(5)} />
                  <YAxis hide />
                  <Tooltip
                    formatter={(_v, _name, item) => {
                      const raw = item?.payload?.totalKrw;
                      return raw ? formatKrw(raw) : '기록 없음';
                    }}
                  />
                  <Line
                    dataKey="plot"
                    stroke="#16704e"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <details className="inline-details">
              <summary>날짜별 정확한 금액 보기</summary>
              <ul>
                {rows.map((row) => (
                  <li key={row.date}>
                    {row.date} · {row.totalKrw === null ? '기록 없음' : formatKrw(row.totalKrw)}
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
        <p className="muted">
          기록 없는 날짜는 연결하지 않습니다. 보유 변경과 시세·환율 변동이 함께 반영된 평가액입니다.
        </p>
      </div>
    </section>
  );
}
