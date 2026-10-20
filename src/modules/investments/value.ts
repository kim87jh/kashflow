import { Decimal } from '@/modules/ledger/money';
import type { Holding, Instrument, PortfolioValuation, PositionValuation } from './types';
import type { Quote, Fx } from '@/modules/market/types';
// Quantity, price and FX can each carry up to 38 significant digits.
const D = Decimal.clone({ precision: 120, rounding: Decimal.ROUND_HALF_UP });
export function valuePortfolio(
  holdings: Holding[],
  instruments: Instrument[],
  quotes: Quote[],
  fx: Fx | null,
): PortfolioValuation {
  const assets = new Map(instruments.map((i) => [i.id, i])),
    prices = new Map(quotes.map((q) => [q.instrumentId, q])),
    missing = new Set<string>(),
    rows: PositionValuation[] = [];
  let partial = new D(0);
  for (const holding of holdings) {
    const quantity = new D(holding.quantity);
    if (quantity.isZero()) {
      rows.push({
        holdingId: holding.id,
        valueLocal: '0',
        pnlLocal: '0',
        valueKrw: '0',
        pnlKrw: '0',
      });
      continue;
    }
    const asset = assets.get(holding.instrumentId),
      quote = prices.get(holding.instrumentId);
    let price: InstanceType<typeof D> | null = null;
    try {
      if (quote) price = new D(quote.price);
    } catch {}
    if (
      !asset ||
      !quote ||
      quote.currency !== asset.currency ||
      !price?.isFinite() ||
      price.isNegative() ||
      quantity.isNegative()
    ) {
      missing.add(holding.instrumentId);
      rows.push({
        holdingId: holding.id,
        valueLocal: null,
        pnlLocal: null,
        valueKrw: null,
        pnlKrw: null,
      });
      continue;
    }
    const value = quantity.mul(price),
      pnl = quantity.mul(price.minus(holding.averageCost));
    let rate: InstanceType<typeof D> | null = asset.currency === 'KRW' ? new D(1) : null;
    try {
      if (asset.currency === 'USD' && fx?.base === 'USD' && fx.quote === 'KRW') {
        const candidate = new D(fx.rate);
        if (candidate.isFinite() && candidate.gt(0)) rate = candidate;
      }
    } catch {}
    if (!rate) {
      missing.add(holding.instrumentId);
      rows.push({
        holdingId: holding.id,
        valueLocal: value.toFixed(),
        pnlLocal: pnl.toFixed(),
        valueKrw: null,
        pnlKrw: null,
      });
      continue;
    }
    const valueKrw = value.mul(rate);
    partial = partial.plus(valueKrw);
    rows.push({
      holdingId: holding.id,
      valueLocal: value.toFixed(),
      pnlLocal: pnl.toFixed(),
      valueKrw: valueKrw.toFixed(0),
      pnlKrw: pnl.mul(rate).toFixed(0),
    });
  }
  return {
    complete: missing.size === 0,
    totalKrw: missing.size === 0 ? partial.toFixed(0) : null,
    partialKrw: partial.toFixed(0),
    missing: Array.from(missing),
    rows,
  };
}
