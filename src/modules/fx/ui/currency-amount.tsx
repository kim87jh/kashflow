'use client';
import { useEffect, useRef, useState } from 'react';
import { requestJson } from '@/lib/client-request';
import { formatKrw } from '@/modules/ledger/money';
import {
  DEFAULT_FX_FEE_PCT,
  FOREIGN_CURRENCIES,
  currencyLabels,
  estimateKrw,
  formatRate,
  type Currency,
  type ForeignCurrency,
} from '../currency';

export type MoneyValue = {
  /** The KRW amount that is saved and leaves the account. */
  amount: string;
  currency: ForeignCurrency | null;
  foreignAmount: string | null;
  fxRate: string | null;
  fxRateOn: string | null;
};
export function moneyValue(
  v?: Partial<MoneyValue> & { amount?: string | null },
  fallback = '',
): MoneyValue {
  return {
    amount: v?.amount ?? fallback,
    currency: v?.currency ?? null,
    foreignAmount: v?.foreignAmount ?? null,
    fxRate: v?.fxRate ?? null,
    fxRateOn: v?.fxRateOn ?? null,
  };
}
type Rate = { rate: string; rateOn: string };
/** KRW reference rate for a currency on a date (latest on or before it). */
export function useKrwRate(currency: ForeignCurrency | null, date: string) {
  const [state, setState] = useState<{ key: string; rate: Rate | null; error: string | null }>({
    key: '',
    rate: null,
    error: null,
  });
  const key = currency ? `${currency}:${date}` : '';
  useEffect(() => {
    if (!currency) return;
    let live = true;
    requestJson<Rate>(`/api/fx?currency=${currency}&date=${encodeURIComponent(date)}`)
      .then((rate) => live && setState({ key, rate, error: null }))
      .catch(
        (e: Error) =>
          live && setState({ key, rate: null, error: e.message || '환율을 불러오지 못했어요.' }),
      );
    return () => {
      live = false;
    };
  }, [currency, date, key]);
  const current = state.key === key ? state : { rate: null, error: null };
  return { ...current, loading: !!currency && state.key !== key };
}
/**
 * Amount input with a currency picker. For USD/JPY/EUR the KRW amount is estimated as
 * 외화 × 기준환율 × (1 + 수수료%) and stays editable for the actual card statement amount.
 */
export function CurrencyAmount({
  value,
  onChange,
  date,
  label = '금액',
  id,
}: {
  value: MoneyValue;
  onChange: (next: MoneyValue) => void;
  date: string;
  label?: string;
  id?: string;
}) {
  const currency: Currency = value.currency ?? 'KRW';
  const foreign = value.currency;
  const { rate, error, loading } = useKrwRate(foreign, date);
  const [fee, setFee] = useState(DEFAULT_FX_FEE_PCT);
  // Once the KRW amount is typed by hand (e.g. the real statement amount), stop overwriting it.
  const [manual, setManual] = useState(!!value.currency && !!value.amount);
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    const v = latest.current;
    if (!v.currency || !rate) return;
    const rateChanged = v.fxRate !== rate.rate || v.fxRateOn !== rate.rateOn;
    const estimate =
      v.foreignAmount && /^\d+(\.\d{1,2})?$/.test(v.foreignAmount) && Number(v.foreignAmount) > 0
        ? estimateKrw(v.foreignAmount, rate.rate, /^\d{1,2}(\.\d{1,2})?$/.test(fee) ? fee : '0')
        : '';
    if (rateChanged || (!manual && estimate !== v.amount))
      onChange({
        ...v,
        fxRate: rate.rate,
        fxRateOn: rate.rateOn,
        amount: manual ? v.amount : estimate,
      });
  }, [rate, fee, manual, value.foreignAmount, onChange]);
  return (
    <div className="currency-amount">
      <div className="currency-row">
        <label className="grow">
          {label}
          <input
            id={id}
            className="amount-input"
            required
            inputMode={foreign ? 'decimal' : 'numeric'}
            pattern={foreign ? '[0-9]+([.][0-9]{1,2})?' : '[0-9]+'}
            placeholder="0"
            value={(foreign ? value.foreignAmount : value.amount) ?? ''}
            onChange={(e) =>
              onChange(
                foreign
                  ? { ...value, foreignAmount: e.target.value }
                  : { ...value, amount: e.target.value },
              )
            }
          />
        </label>
        <label>
          통화
          <select
            value={currency}
            onChange={(e) => {
              const next = e.target.value as Currency;
              setManual(false);
              onChange(
                next === 'KRW'
                  ? { ...value, currency: null, foreignAmount: null, fxRate: null, fxRateOn: null }
                  : {
                      ...value,
                      currency: next,
                      foreignAmount: value.foreignAmount ?? '',
                      fxRate: null,
                      fxRateOn: null,
                      amount: '',
                    },
              );
            }}
          >
            <option value="KRW">{currencyLabels.KRW}</option>
            {FOREIGN_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {currencyLabels[c]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {foreign && (
        <div className="fx-box">
          <div className="fx-rate-line">
            {loading
              ? '환율 불러오는 중…'
              : rate
                ? `${formatRate(foreign, rate.rate)} · ${rate.rateOn} 기준환율`
                : (error ?? '환율 없음')}
          </div>
          <div className="form-grid">
            <label>
              해외결제 수수료 (%)
              <input
                inputMode="decimal"
                value={fee}
                pattern="[0-9]{1,2}([.][0-9]{1,2})?"
                onChange={(e) => {
                  setFee(e.target.value);
                  setManual(false);
                }}
              />
            </label>
            <label>
              원화 청구 금액
              <input
                required
                inputMode="numeric"
                pattern="[0-9]+"
                value={value.amount}
                onChange={(e) => {
                  setManual(true);
                  onChange({ ...value, amount: e.target.value });
                }}
              />
            </label>
          </div>
          <p className="item-meta">
            예상 = 외화 금액 × 기준환율 × (1 + 수수료%)
            {value.amount && /^\d+$/.test(value.amount) ? ` = ${formatKrw(value.amount)}` : ''}.
            카드사는 결제일이 아니라 가맹점 매출 접수일(보통 1~3일 뒤) 환율에 수수료를 더해
            청구하므로, 청구서가 나오면 실제 원화 금액으로 고쳐 주세요.
          </p>
        </div>
      )}
    </div>
  );
}
