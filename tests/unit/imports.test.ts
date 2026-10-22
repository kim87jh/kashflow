import { describe, it, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readCsv, readXlsx, readSpreadsheet, writeXlsx } from '@/modules/imports/spreadsheet';
import { detectColumns, parseAmount, parseDate, parseExpenses } from '@/modules/imports/expenses';
import type { Category, PaymentMethod } from '@/modules/ledger/types';
import { ACCOUNT_ID, account, tx } from '../support/ledger-fixtures';

const food: Category = {
  id: 'cat-food',
  name: '식비',
  kind: 'expense',
  favorite: false,
  essential: true,
  archived: false,
  version: 1,
};
const card: PaymentMethod = {
  id: 'card-1',
  name: '신한카드',
  kind: 'credit',
  accountId: ACCOUNT_ID,
  closingDay: 31,
  payDay: 14,
  archived: false,
  version: 1,
};
const ctx = {
  categories: [food],
  accounts: [account()],
  paymentMethods: [card],
  transactions: [tx({ occurredOn: '2026-10-01', amount: '5000', memo: '커피' })],
  today: '2026-10-22',
};

describe('spreadsheet files', () => {
  it('round-trips the template through the xlsx writer and reader', () => {
    const bytes = writeXlsx([
      {
        name: '지출',
        widths: [10, 10],
        rows: [
          ['날짜', '메모'],
          ['2026-10-05', 'A & <B> "C"'],
        ],
      },
    ]);
    expect(readXlsx(bytes)).toEqual([
      ['날짜', '메모'],
      ['2026-10-05', 'A & <B> "C"'],
    ]);
  });
  it('reads shared strings, numbers, gaps and the first sheet of a typical export', () => {
    const sheet = `<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>
      <row r="2"><c r="A2" s="3"><v>46300</v></c><c r="C2"><v>12000</v></c></row>
    </sheetData></worksheet>`;
    const bytes = zipSync({
      'xl/workbook.xml': strToU8(
        '<workbook xmlns:r="r"><sheets><sheet name="내역" sheetId="1" r:id="rId7"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<Relationships><Relationship Id="rId7" Type="ws" Target="worksheets/sheet3.xml"/></Relationships>',
      ),
      'xl/sharedStrings.xml': strToU8(
        '<sst><si><t>이용일</t></si><si><r><t>이용</t></r><r><t>금액</t></r></si></sst>',
      ),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData/></worksheet>'),
      'xl/worksheets/sheet3.xml': strToU8(sheet),
    });
    expect(readXlsx(bytes)).toEqual([
      ['이용일', '', '이용금액'],
      ['46300', '', '12000'],
    ]);
  });
  it('reads quoted CSV in UTF-8 and EUC-KR', () => {
    expect(readCsv(strToU8('날짜,금액,메모\r\n2026-10-05,"12,000","a ""b"""\n'))).toEqual([
      ['날짜', '금액', '메모'],
      ['2026-10-05', '12,000', 'a "b"'],
    ]);
    // "날짜,금액" encoded as EUC-KR.
    const euc = new Uint8Array([0xb3, 0xaf, 0xc2, 0xa5, 0x2c, 0xb1, 0xdd, 0xbe, 0xd7, 0x0a]);
    expect(readCsv(euc)).toEqual([['날짜', '금액']]);
  });
  it('rejects old .xls files and broken archives with a clear message', () => {
    expect(() => readSpreadsheet('a.xls', new Uint8Array([1]))).toThrow('.xlsx');
    expect(() => readSpreadsheet('a.xlsx', new Uint8Array([1, 2, 3]))).toThrow('엑셀 파일');
  });
});

describe('expense rows', () => {
  it('parses common date and amount formats', () => {
    expect(
      ['2026-10-05', '2026.10.5', '2026/10/05 13:20', '26.10.05', '20261005', '46300'].map(
        parseDate,
      ),
    ).toEqual(['2026-10-05', '2026-10-05', '2026-10-05', '2026-10-05', '2026-10-05', '2026-10-05']);
    expect(parseDate('2026-02-30')).toBeNull();
    expect(parseAmount('12,000원')).toEqual({ amount: '12000', refund: false });
    expect(parseAmount('-3,000')).toEqual({ amount: '3000', refund: true });
    expect(parseAmount('(3000)')).toEqual({ amount: '3000', refund: true });
    expect(parseAmount('12.50')).toBeNull();
    expect(parseAmount('0')).toBeNull();
  });
  it('finds the header row even below a title, using card statement column names', () => {
    expect(detectColumns([['10월 이용내역'], ['이용일자', '이용 가맹점', '이용금액']])).toEqual({
      headerRow: 1,
      cols: { date: 0, memo: 1, amount: 2 },
    });
  });
  it('matches categories, cards and accounts by name and flags problems per row', () => {
    const { rows, error } = parseExpenses(
      [
        ['날짜', '금액', '카테고리', '결제수단', '계좌', '메모'],
        ['2026-10-05', '12000', '식비', '신한카드', '', '점심'],
        ['2026-10-01', '5000', '식비', '', '생활비', '커피'],
        ['2026-10-30', '1000', '교통', '', '', ''],
        ['2026-10-06', '-2000', '식비', '없는카드', '', ''],
      ],
      ctx,
    );
    expect(error).toBeNull();
    expect(rows[0]).toMatchObject({
      occurredOn: '2026-10-05',
      amount: '12000',
      kind: 'expense',
      categoryId: 'cat-food',
      paymentMethodId: 'card-1',
      accountId: ACCOUNT_ID,
      errors: [],
      duplicate: false,
    });
    expect(rows[1]).toMatchObject({ accountId: ACCOUNT_ID, duplicate: true });
    expect(rows[2]).toMatchObject({
      categoryId: null,
      categoryName: '교통',
      errors: ['미래 날짜예요'],
    });
    expect(rows[3]).toMatchObject({ kind: 'refund', errors: ['결제수단 ‘없는카드’이 없어요'] });
  });
  it('explains a file without date and amount columns', () => {
    expect(parseExpenses([['이름', '값']], ctx).error).toContain('날짜');
  });
});
