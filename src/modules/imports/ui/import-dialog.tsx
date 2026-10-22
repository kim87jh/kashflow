'use client';
import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { Modal } from '@/components/modal';
import { requestJson, RequestError } from '@/lib/client-request';
import { formatKrw } from '@/modules/ledger/money';
import { useWorkspace } from '@/modules/ledger/ui/use-ledger';
import { methodKindLabels } from '@/modules/ledger/ui/quick-expense-dialog';
import { readSpreadsheet, writeXlsx } from '../spreadsheet';
import { parseExpenses, TEMPLATE_HEADER, type ImportRow } from '../expenses';
const SKIP = '__skip__';
function downloadTemplate(
  categories: string[],
  methods: string[],
  accounts: string[],
  today: string,
) {
  const bytes = writeXlsx([
    {
      name: '지출',
      widths: [13, 12, 14, 16, 14, 28],
      rows: [
        TEMPLATE_HEADER,
        [
          today,
          '12000',
          categories[0] ?? '식비',
          methods[0] ?? '',
          methods[0] ? '' : (accounts[0] ?? ''),
          '점심',
        ],
        [
          today,
          '-3000',
          categories[0] ?? '식비',
          '',
          accounts[0] ?? '',
          '환불은 금액 앞에 - 를 붙여요',
        ],
      ],
    },
    {
      name: '입력 가능한 값',
      widths: [18, 22, 18],
      rows: [
        ['지출 카테고리', '결제수단 (선택)', '계좌 (선택)'],
        ...Array.from(
          { length: Math.max(categories.length, methods.length, accounts.length) },
          (_, i) => [categories[i] ?? '', methods[i] ?? '', accounts[i] ?? ''],
        ),
      ],
    },
  ]);
  const url = URL.createObjectURL(
    new Blob([bytes.slice().buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'kashflow-expense-template.xlsx';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { data, refresh } = useWorkspace();
  const [fileName, setFileName] = useState(''),
    [rows, setRows] = useState<ImportRow[] | null>(null),
    [error, setError] = useState<string | null>(null),
    [mapping, setMapping] = useState<Record<string, string>>({}),
    [defaultAccount, setDefaultAccount] = useState(''),
    [excluded, setExcluded] = useState<Set<number>>(new Set()),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState<{
      saved: number;
      failed: { line: number; message: string }[];
    } | null>(null),
    [batchId] = useState(() => crypto.randomUUID());
  const categories = (data?.categories ?? []).filter((c) => c.kind === 'expense' && !c.archived);
  const accounts = (data?.accounts ?? []).filter((a) => !a.archived);
  const methods = (data?.paymentMethods ?? []).filter((m) => !m.archived);
  const unknownNames = useMemo(
    () => [...new Set((rows ?? []).filter((r) => !r.categoryId).map((r) => r.categoryName))],
    [rows],
  );
  const resolved = (rows ?? []).map((r) => {
    const mapped =
      r.categoryId ??
      (mapping[r.categoryName] && mapping[r.categoryName] !== SKIP
        ? mapping[r.categoryName]
        : null);
    const accountId = r.accountId ?? (defaultAccount || null);
    const problems = [...r.errors];
    if (!mapped)
      problems.push(
        r.categoryName ? `카테고리 ‘${r.categoryName}’ 선택 필요` : '카테고리 선택 필요',
      );
    if (!accountId) problems.push('계좌 선택 필요');
    return { ...r, categoryId: mapped, accountId, problems };
  });
  const ready = resolved.filter((r) => !r.problems.length && !excluded.has(r.line));
  async function load(file: File) {
    setError(null);
    setResult(null);
    setFileName(file.name);
    if (file.size > 10_000_000) return setError('10MB보다 작은 파일을 올려 주세요.');
    try {
      const table = readSpreadsheet(file.name, new Uint8Array(await file.arrayBuffer()));
      const parsed = parseExpenses(table, {
        categories: data?.categories ?? [],
        accounts: data?.accounts ?? [],
        paymentMethods: data?.paymentMethods ?? [],
        transactions: data?.transactions ?? [],
        today: data?.today ?? '',
      });
      if (parsed.error) return setError(parsed.error);
      if (!parsed.rows.length) return setError('읽을 수 있는 지출 줄이 없어요.');
      setRows(parsed.rows);
      setExcluded(new Set(parsed.rows.filter((r) => r.duplicate).map((r) => r.line)));
      setDefaultAccount(accounts[0]?.id ?? '');
      setMapping({});
    } catch (e) {
      setError(e instanceof Error ? e.message : '파일을 읽지 못했어요.');
    }
  }
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const payload = ready.map((r) => ({
        kind: r.kind,
        amount: r.amount,
        occurredOn: r.occurredOn,
        accountId: r.accountId,
        toAccountId: null,
        categoryId: r.categoryId,
        memo: r.memo,
        refundOfId: null,
        refundReason: null,
        occurrence: null,
        paymentMethodId: r.paymentMethodId,
      }));
      const response = await requestJson<{
        saved: number;
        failed: { index: number; message: string }[];
      }>('/api/entries/import', {
        method: 'POST',
        body: JSON.stringify({ input: { batchId, rows: payload } }),
      });
      setResult({
        saved: response.saved,
        failed: response.failed.map((f) => ({ line: ready[f.index].line, message: f.message })),
      });
      await refresh();
    } catch (e) {
      setError(e instanceof RequestError ? e.message : '저장하지 못했어요. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  const categoryName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? '—';
  return (
    <Modal title="지출 엑셀 업로드" onClose={onClose} wide>
      <div className="form-stack import-dialog">
        {!rows && (
          <>
            <p className="muted">
              양식을 내려받아 채우거나, 카드사·은행에서 받은 엑셀(.xlsx) 또는 CSV를 그대로 올려도
              돼요. 이용일 · 이용금액 · 가맹점 같은 열 이름도 알아서 찾아요.
            </p>
            <button
              type="button"
              className="button secondary"
              onClick={() =>
                downloadTemplate(
                  categories.map((c) => c.name),
                  methods.map((m) => m.name),
                  accounts.map((a) => a.name),
                  data?.today ?? '',
                )
              }
            >
              <Download size={15} />
              양식 내려받기 (.xlsx)
            </button>
            <label className="import-drop">
              <FileSpreadsheet size={26} />
              <strong>{fileName || '엑셀 또는 CSV 파일 선택'}</strong>
              <span className="muted">날짜 · 금액 · 카테고리 · 결제수단 · 계좌 · 메모</span>
              <input
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void load(file);
                }}
              />
            </label>
          </>
        )}
        {rows && !result && (
          <>
            <div className="row between import-summary">
              <span>
                <strong>{fileName}</strong> · {rows.length}줄
              </span>
              <button type="button" className="text-action" onClick={() => setRows(null)}>
                다른 파일
              </button>
            </div>
            {unknownNames.length > 0 && (
              <fieldset className="limit-field">
                <legend>등록되지 않은 카테고리 연결</legend>
                {unknownNames.map((name) => (
                  <label key={name || 'empty'} className="import-map">
                    <span>{name ? `‘${name}’` : '(카테고리 비어 있음)'}</span>
                    <select
                      value={mapping[name] ?? ''}
                      onChange={(e) => setMapping({ ...mapping, [name]: e.target.value })}
                    >
                      <option value="">카테고리 선택</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                      <option value={SKIP}>이 줄들은 건너뛰기</option>
                    </select>
                  </label>
                ))}
              </fieldset>
            )}
            {rows.some((r) => !r.accountId) && (
              <label>
                계좌가 비어 있는 줄의 출금 계좌
                <select value={defaultAccount} onChange={(e) => setDefaultAccount(e.target.value)}>
                  <option value="">계좌 선택</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="table-wrap import-table">
              <table>
                <thead>
                  <tr>
                    <th>저장</th>
                    <th>날짜</th>
                    <th className="amount">금액</th>
                    <th>카테고리</th>
                    <th>결제</th>
                    <th>메모 · 상태</th>
                  </tr>
                </thead>
                <tbody>
                  {resolved.map((r) => {
                    const method = methods.find((m) => m.id === r.paymentMethodId);
                    return (
                      <tr key={r.line} className={r.problems.length ? 'import-bad' : ''}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`${r.line}번째 줄 저장`}
                            disabled={r.problems.length > 0}
                            checked={!r.problems.length && !excluded.has(r.line)}
                            onChange={(e) => {
                              const next = new Set(excluded);
                              if (e.target.checked) next.delete(r.line);
                              else next.add(r.line);
                              setExcluded(next);
                            }}
                          />
                        </td>
                        <td className="mono">{r.occurredOn ?? '—'}</td>
                        <td className={`amount ${r.kind === 'refund' ? 'positive' : ''}`}>
                          {r.amount
                            ? `${r.kind === 'refund' ? '환불 ' : ''}${formatKrw(r.amount)}`
                            : '—'}
                        </td>
                        <td>{categoryName(r.categoryId)}</td>
                        <td>
                          {method
                            ? `${methodKindLabels[method.kind]} ${method.name}`
                            : (accounts.find((a) => a.id === r.accountId)?.name ?? '—')}
                        </td>
                        <td>
                          {r.memo && <div>{r.memo}</div>}
                          {r.problems.length > 0 && (
                            <div className="item-meta negative">{r.problems.join(' · ')}</div>
                          )}
                          {!r.problems.length && r.duplicate && (
                            <div className="item-meta warning-text">
                              이미 있는 기록과 같아 보여요
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        {result && (
          <div className="notice" role="status">
            {result.saved}건을 저장했어요.
            {result.failed.length > 0 && (
              <ul className="import-failed">
                {result.failed.map((f) => (
                  <li key={f.line}>
                    {f.line}번째 줄: {f.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            {result ? '닫기' : '취소'}
          </button>
          {rows && !result && (
            <button
              type="button"
              className="button primary"
              disabled={busy || !ready.length || ready.length > 500}
              onClick={() => void save()}
            >
              <Upload size={15} />
              {busy ? '저장 중…' : ready.length > 500 ? '500건까지 가능' : `${ready.length}건 저장`}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
