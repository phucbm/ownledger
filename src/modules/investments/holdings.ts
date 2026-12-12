import { holdingsAt, PriceBook, valueAccount, type AccountValue } from "../../engine/balances.js";
import { addDays } from "../../engine/dates.js";
import type { ISODate, Ledger } from "../../engine/types.js";

/** A price older than this many days is flagged: the owner enters prices by hand. */
export const STALE_PRICE_DAYS = 7;

export interface HoldingStats {
  avg_cost: number | null; // net cost / qty, base currency per unit
  gain: number | null; // value - cost; null when there is no price
  gain_pct: number | null; // gain / cost, one decimal; null with no price or no cost
  price_date: ISODate | null;
  stale_price: boolean;
}

/** Profit and loss of one holding line (an AccountValue with a qty). */
export function holdingStats(v: AccountValue, asOf: ISODate): HoldingStats {
  const qty = v.qty ?? 0;
  const gain = v.priced && v.price ? v.value - v.cost : null;
  return {
    avg_cost: qty !== 0 ? Math.round(v.cost / qty) : null,
    gain,
    gain_pct: gain !== null && v.cost > 0 ? Math.round((gain / v.cost) * 1000) / 10 : null,
    price_date: v.price?.date ?? null,
    stale_price: v.price ? v.price.date < addDays(asOf, -STALE_PRICE_DAYS) : false,
  };
}

export interface HoldingRow extends HoldingStats {
  account: string;
  name: string;
  type: string;
  asset: string;
  unit: string | null;
  qty: number;
  cost: number;
  price: number | null;
  value: number;
  priced: boolean;
}

/** Every open account that holds a non-base asset with something in it, biggest value first. */
export function holdingRows(l: Ledger, asOf: ISODate): HoldingRow[] {
  const hs = holdingsAt(l, asOf);
  const prices = new PriceBook(l.prices);
  const unit = new Map(l.assets.map((a) => [a.id, typeof a.unit === "string" ? a.unit : null]));
  const rows: HoldingRow[] = [];
  for (const a of l.accounts) {
    if (!a.asset || a.asset === l.meta.base) continue;
    if (a.closed && a.closed <= asOf) continue;
    const v = valueAccount(l, a, hs.get(a.id) ?? { amount: 0, qty: 0 }, prices, asOf);
    if ((v.qty ?? 0) === 0 && v.cost === 0) continue;
    rows.push({ account: a.id, name: a.name, type: a.type, asset: v.asset, unit: unit.get(v.asset) ?? null, qty: v.qty ?? 0, cost: v.cost, price: v.price?.price ?? null, value: v.value, priced: v.priced, ...holdingStats(v, asOf) });
  }
  return rows.sort((x, y) => y.value - x.value);
}

export interface PriceRow {
  date: ISODate;
  price: number;
  change: number | null;
  change_pct: number | null;
}

/** One asset's price history, latest first, each with its change from the previous price. */
export function priceHistory(l: Ledger, asset: string, limit = 30): PriceRow[] {
  const all = l.prices.filter((p) => p.asset === asset).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const rows = all.map((p, i) => {
    const prev = all[i - 1];
    return { date: p.date, price: p.price, change: prev ? p.price - prev.price : null, change_pct: prev && prev.price !== 0 ? Math.round(((p.price - prev.price) / prev.price) * 1000) / 10 : null };
  });
  return rows.reverse().slice(0, limit);
}

/** Total gain over the priced rows. */
export function totalGain(rows: HoldingRow[]): { cost: number; value: number; gain: number } {
  const priced = rows.filter((r) => r.priced && r.gain !== null);
  const cost = priced.reduce((s, r) => s + r.cost, 0);
  const value = priced.reduce((s, r) => s + r.value, 0);
  return { cost, value, gain: value - cost };
}
