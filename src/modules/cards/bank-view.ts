import type { ISODate, Ledger } from "../../engine/types.js";
import { bankStatementFor, type BankStatementFile } from "./bank-statements.js";
import { reconcile, type FiledStatement } from "./reconcile.js";
import type { Statement } from "./statements.js";
import { cardsData } from "./terms.js";

/** The month before / after a YYYY-MM. */
const shift = (month: string, by: number): string => {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

const filed = (f: BankStatementFile): FiledStatement => ({ month: f.month, path: f.path, rows: f.rows, closing: typeof f.figures.closing === "number" ? f.figures.closing : null });

/**
 * What the converted bank statement says about one ledger statement (plan 008): where the bank's amount comes from, the figures,
 * and, when the file's rows add up to its figures, the rows each side has and the other doesn't (same matching as `statements reconcile`:
 * the neighbouring months' rows are included so a row near the close date isn't reported on the wrong side).
 */
export function bankStatementView(l: Ledger, account: string, st: Statement, asOf: ISODate) {
  const all = cardsData(l).bankStatements ?? [];
  const file = bankStatementFor(all, account, st.close);
  if (!file && st.bankSource !== "typed") return null;
  const base = { source: st.bankSource ?? "file", amount: st.bank };
  if (!file) return base;
  const out: Record<string, unknown> = {
    ...base,
    path: file.path,
    figures: file.figures,
    ...(file.period ? { period: file.period } : {}),
    ...(file.due ? { due: file.due } : {}),
    check_ok: file.check.ok,
    ...(file.check.ok ? {} : { check_notes: file.check.notes }),
    rows_count: file.rows.length,
  };
  if (file.check.ok) {
    const near = all.filter((f) => f.account === account && [shift(file.month, -1), file.month, shift(file.month, 1)].includes(f.month)).map(filed);
    const r = reconcile(l, account, near, asOf);
    if (!r.months.some((m) => m.month === file.month && m.error)) {
      out.bank_rows_not_in_ledger = r.missing.filter((x) => x.month === file.month).map((x) => ({ date: x.date, amount: x.amount, description: x.description }));
      out.ledger_rows_not_on_bank = [...r.notOnStatement, ...r.adjustments]
        .filter((x) => (x.post ?? x.date) >= st.from && (x.post ?? x.date) <= st.close)
        .map((x) => ({ id: x.id, date: x.date, amount: x.amount, note: x.note }));
      out.matched_rows = r.matched;
      const codes = r.codes.filter((x) => x.statement.month === file.month);
      if (codes.length) out.mcc_to_save = codes.map((x) => ({ ...x.hint, ...(x.was ? { was: x.was } : {}), date: x.ledger.date, amount: x.ledger.amount, note: x.ledger.note, description: x.statement.description }));
    }
  }
  return out;
}
