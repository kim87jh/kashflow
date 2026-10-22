// Turns a spreadsheet table into expense rows ready to review and save.
import type { CashAccount, Category, PaymentMethod, Transaction } from '@/modules/ledger/types';
import type { Table } from './spreadsheet';

export type ColumnKey = 'date' | 'amount' | 'category' | 'method' | 'account' | 'memo';
const aliases: Record<ColumnKey, string[]> = {
  date: [
    '날짜',
    '일자',
    '이용일',
    '이용일자',
    '이용일시',
    '거래일',
    '거래일자',
    '거래일시',
    '승인일',
    '승인일자',
    '결제일자',
    'date',
  ],
  amount: [
    '금액',
    '이용금액',
    '결제금액',
    '승인금액',
    '출금액',
    '출금',
    '지출',
    '지출금액',
    '거래금액',
    'amount',
  ],
  category: ['카테고리', '분류', '항목', 'category'],
  method: ['결제수단', '카드', '카드명', '결제카드', '이용카드', 'method', 'card'],
  account: ['계좌', '출금계좌', '통장', 'account'],
  memo: [
    '메모',
    '내용',
    '적요',
    '가맹점',
    '가맹점명',
    '이용가맹점',
    '이용처',
    '사용처',
    '거래처',
    'memo',
    'description',
  ],
};
export const TEMPLATE_HEADER = ['날짜', '금액', '카테고리', '결제수단', '계좌', '메모'];
const norm = (s: string) => s.replace(/[\s()·_\-/]/g, '').toLowerCase();

/** Finds the header row within the first rows and maps each known column to its index. */
export function detectColumns(table: Table) {
  for (let r = 0; r < Math.min(table.length, 15); r++) {
    const cols: Partial<Record<ColumnKey, number>> = {};
    table[r].forEach((cell, i) => {
      const c = norm(cell);
      for (const key of Object.keys(aliases) as ColumnKey[])
        if (cols[key] === undefined && aliases[key].some((a) => norm(a) === c)) cols[key] = i;
    });
    if (cols.date !== undefined && cols.amount !== undefined) return { headerRow: r, cols };
  }
  return null;
}
const pad = (n: number) => String(n).padStart(2, '0');
/** Accepts 2026-10-05, 2026.10.5, 2026/10/05 (+ time), 26.10.05, 20261005 and Excel serial days. */
export function parseDate(raw: string): string | null {
  const v = raw.trim();
  if (/^\d{5}(\.\d+)?$/.test(v)) {
    const serial = Math.floor(Number(v));
    if (serial < 20000 || serial > 80000) return null;
    const d = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const full =
    /^(\d{4})[-./년\s]+(\d{1,2})[-./월\s]+(\d{1,2})/.exec(v) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  const short = full ? null : /^(\d{2})[-./](\d{1,2})[-./](\d{1,2})/.exec(v);
  const parts = full
    ? [full[1], full[2], full[3]]
    : short
      ? [`20${short[1]}`, short[2], short[3]]
      : null;
  if (!parts) return null;
  const [y, mo, d] = parts.map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d)
    return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}
/** Whole won; a leading minus or parentheses means a refund. */
export function parseAmount(raw: string): { amount: string; refund: boolean } | null {
  const v = raw.trim();
  const negative = /^-|^\(.*\)$|^−/.test(v);
  const digits = v.replace(/[^\d.]/g, '');
  if (!digits || !/^\d+(\.0+)?$/.test(digits)) return null;
  const amount = digits.replace(/\.0+$/, '').replace(/^0+(?=\d)/, '');
  if (amount === '0' || amount.length > 15) return null;
  return { amount, refund: negative };
}
export type ImportRow = {
  line: number;
  occurredOn: string | null;
  amount: string | null;
  kind: 'expense' | 'refund';
  categoryName: string;
  categoryId: string | null;
  paymentMethodId: string | null;
  accountId: string | null;
  memo: string | null;
  errors: string[];
  duplicate: boolean;
};
export type ImportContext = {
  categories: Category[];
  accounts: CashAccount[];
  paymentMethods: PaymentMethod[];
  transactions: Transaction[];
  today: string;
};
const byName = <T extends { name: string; archived: boolean }>(list: T[], name: string) => {
  const n = norm(name);
  return n ? list.find((x) => !x.archived && norm(x.name) === n) : undefined;
};
export function parseExpenses(table: Table, ctx: ImportContext) {
  const found = detectColumns(table);
  if (!found)
    return {
      error: '‘날짜’와 ‘금액’ 열을 찾지 못했어요. 양식의 첫 줄 제목을 확인해 주세요.',
      rows: [] as ImportRow[],
    };
  const { headerRow, cols } = found;
  const expenseCategories = ctx.categories.filter((c) => c.kind === 'expense');
  const rows: ImportRow[] = [];
  for (let r = headerRow + 1; r < table.length; r++) {
    const cell = (key: ColumnKey) => (cols[key] === undefined ? '' : (table[r][cols[key]!] ?? ''));
    if (!table[r].some((c) => c.trim())) continue;
    const errors: string[] = [];
    const occurredOn = parseDate(cell('date'));
    if (!occurredOn) errors.push('날짜를 읽을 수 없어요');
    else if (occurredOn > ctx.today) errors.push('미래 날짜예요');
    const parsed = parseAmount(cell('amount'));
    if (!parsed) errors.push('금액을 읽을 수 없어요');
    const categoryName = cell('category').trim();
    const category = byName(expenseCategories, categoryName);
    const method = byName(ctx.paymentMethods, cell('method'));
    if (cell('method').trim() && !method) errors.push(`결제수단 ‘${cell('method')}’이 없어요`);
    const account = method
      ? ctx.accounts.find((a) => a.id === method.accountId)
      : byName(ctx.accounts, cell('account'));
    if (!method && cell('account').trim() && !account)
      errors.push(`계좌 ‘${cell('account')}’이 없어요`);
    const memo = cell('memo').trim().slice(0, 1000) || null;
    rows.push({
      line: r + 1,
      occurredOn,
      amount: parsed?.amount ?? null,
      kind: parsed?.refund ? 'refund' : 'expense',
      categoryName,
      categoryId: category?.id ?? null,
      paymentMethodId: method?.id ?? null,
      accountId: account?.id ?? null,
      memo,
      errors,
      duplicate: false,
    });
  }
  // The same date, amount and memo as an existing record is likely already entered.
  const existing = new Set(
    ctx.transactions
      .filter((t) => t.kind === 'expense' || t.kind === 'refund')
      .map((t) => `${t.occurredOn}|${t.amount}|${t.memo ?? ''}`),
  );
  for (const row of rows)
    row.duplicate = existing.has(`${row.occurredOn}|${row.amount}|${row.memo ?? ''}`);
  return { error: null, rows };
}
