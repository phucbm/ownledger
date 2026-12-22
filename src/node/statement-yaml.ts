import { createHash } from "node:crypto";
import { addDays } from "../engine/dates.js";
import type { ISODate } from "../engine/types.js";
import { yamlText } from "../engine/write.js";
import { printedMcc, STATEMENT_FILE_VERSION, type StatementFile } from "../modules/cards/bank-statements.js";
import { VERSION } from "../worker/version.js";
import { statementFigures, FIGURE_KEYS, type FigureKey } from "./statement-figures.js";
import { parseStatement, pdfLines, plain, type Line, type StatementLayout } from "./statement-rows.js";

/**
 * A statement PDF as YAML the connector and the engine can read (plan 008): the bank's figures and every row,
 * written next to the PDF on the owner's computer. Nobody parses a PDF on the Worker.
 */

export interface ConvertOptions {
  account: string;
  /** YYYY-MM, the month of the statement's close date (the PDF's file name). */
  month: string;
  bank?: string | null;
  /** The ledger's base currency (amounts in another currency are not the billed amount). */
  base?: string;
  layout?: StatementLayout & { figure_labels?: Partial<Record<FigureKey | "statement_date" | "due_date", string | string[]>> };
  /** The day it is made (the YAML says so). */
  today: ISODate;
}

export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** The last day of a YYYY-MM. */
function lastDay(month: string): ISODate {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}` as ISODate;
}

/** The YAML text and what the check found, from the statement's lines. */
export function statementFromLines(lines: Line[], pdfSha: string, o: ConvertOptions): { file: StatementFile; text: string } {
  const notes: string[] = [];
  const empty = lines.length === 0;
  // first pass: the printed dates tell the window rows must fall in
  const first = statementFigures(lines, { month: o.month, layout: o.layout, base: o.base });
  const close = first.period?.close ?? lastDay(o.month);
  const from = first.period?.from ?? addDays(close, -31);
  const parsed = empty ? { rows: [], closing: null as number | null } : parseStatement(lines, { from, close }, o.layout, o.base);
  const f = statementFigures(lines, { month: o.month, closing: parsed.closing, closingLabel: "closingLabel" in parsed ? parsed.closingLabel : undefined, layout: o.layout, base: o.base });

  let rowsTotal = parsed.rows.reduce((s, r) => s + r.amount, 0);
  const g = f.figures;
  let expected: number | null = null;
  if (g.advance !== undefined && g.closing !== undefined) {
    // the bank bills the period's charges, less a payment made in advance when it counts; payments (of the previous bill) and
    // cashback are rows too but not part of what is billed, so compare charges and refunds only
    const NOT_BILLED = /payment|thanh toan|tra no|cashback|cash back|hoan tien/i;
    rowsTotal = parsed.rows.filter((r) => !NOT_BILLED.test(plain(r.description))).reduce((s, r) => s + r.amount, 0);
    const plainExpected = -(g.closing - (g.previous ?? 0));
    const withAdvance = -(g.closing - (g.previous ?? 0) + g.advance);
    expected = rowsTotal === withAdvance ? withAdvance : plainExpected;
    notes.push(`rows_total counts charges and refunds only (payments and cashback rows are not billed); ${rowsTotal === withAdvance ? "billed less the advance payment" : "billed as printed"}`);
  } else if (g.closing !== undefined && g.previous !== undefined) {
    expected = -(g.closing - g.previous);
    // what the bank leaves out of, or adds to, the rows: an instalment due in the period is in its closing figure but is not a row;
    // reward credits listed as rows (cashback, "refunded" rewards) are not netted into the balance. Accepted only when it makes the check exact.
    const REWARD = /cashback|cash back|hoan tien|duoc hoan lai/;
    const reward = parsed.rows.filter((r) => REWARD.test(plain(r.description))).reduce((s, r) => s + r.amount, 0);
    const due = g.instalments_due ?? 0;
    // a monthly instalment line the bank prints but has already counted in its balance (HSBC after the first month)
    const INSTALMENT = /instalment at|installment at|principal debit|gd goc tra gop|tra gop ky/;
    const instal = parsed.rows.filter((r) => r.amount < 0 && INSTALMENT.test(plain(r.description))).reduce((s, r) => s + r.amount, 0);
    if (Math.abs(rowsTotal - expected) > 1) {
      const tries: [number, number, string][] = [
        [due, 0, `expected includes ${due} of instalments due in the period (not a row)`],
        [0, instal, `rows_total leaves out ${-instal} of monthly instalment lines: the bank's balance already holds them`],
        [0, reward, `rows_total leaves out ${reward} of cashback/refunded-reward rows: the bank does not net them into the balance`],
        [due, reward, `expected includes ${due} of instalments due (not a row) and rows_total leaves out ${reward} of cashback/refunded-reward rows`],
      ];
      const hit = tries.find(([d, r]) => (d !== 0 || r !== 0) && Math.abs(rowsTotal - r - (expected! + d)) <= 1);
      if (hit) {
        expected += hit[0];
        rowsTotal -= hit[1];
        notes.push(hit[2]);
      }
    }
  } else if (g.debits !== undefined && g.credits !== undefined) {
    expected = -(g.debits - g.credits);
    notes.push("expected from the bank's total debits and credits (no previous balance and closing figure)");
  }
  if (empty) notes.push("no text in the PDF");
  if (!empty && expected === null) notes.push("the statement's figures were not found, so the rows can't be checked");
  const used = new Set(parsed.rows.map((r) => r.line));
  const skipped = empty
    ? []
    : lines
        .map((l, i) => ({ l, i }))
        .filter(({ l, i }) => !used.has(i) && /^(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})/.test(l[0]!.text) && l.some((c) => /\d[.,]\d{3}/.test(c.text)) && l.length >= 3);
  if (skipped.length) notes.push(`${skipped.length} dated line(s) with an amount were not read as rows: ${skipped.slice(0, 3).map(({ l }) => l.map((c) => c.text).join(" ").slice(0, 80)).join(" | ")}${skipped.length > 3 ? " …" : ""}`);
  // the bank prints cents on some figures: a difference of 1 is rounding
  const ok = !empty && expected !== null && Math.abs(rowsTotal - expected) <= 1;
  if (ok && rowsTotal !== expected) notes.push("rows_total is off by 1 from the bank's figures (rounding of cents)");
  if (!empty && expected !== null && !ok) notes.unshift(`the rows add up to ${rowsTotal} but the bank's figures say ${expected} (off by ${rowsTotal - expected})`);

  const period = f.period ? { ...(f.period.from ? { from: f.period.from } : {}), ...(f.period.close ? { close: f.period.close } : {}) } : undefined;
  const file: StatementFile = {
    version: STATEMENT_FILE_VERSION,
    account: o.account,
    source: `${o.month}.pdf`,
    source_sha256: pdfSha,
    converted: o.today,
    ownledger: VERSION,
    ...(o.bank ? { bank: o.bank } : {}),
    ...(f.card ? { card: f.card } : {}),
    ...(period && Object.keys(period).length ? { period } : {}),
    ...(f.due ? { due: f.due } : {}),
    figures: Object.fromEntries(FIGURE_KEYS.filter((k) => g[k] !== undefined).map((k) => [k, g[k]!])),
    ...(f.closingLabel ? { closing_label: f.closingLabel } : {}),
    rows: parsed.rows.map((r) => {
      const mcc = printedMcc(r.description);
      return { date: r.date, ...(r.posted ? { posted: r.posted } : {}), amount: r.amount, description: r.description, ...(mcc ? { mcc } : {}) };
    }),
    check: { rows_total: rowsTotal, ...(expected !== null ? { expected } : {}), ok, notes },
  };
  const header = `# Made by ownledger from ${o.month}.pdf (do not edit; rebuild: ownledger statements convert ${o.account} ${o.month})\n`;
  return { file, text: header + yamlText(file) };
}

/** Reads the PDF and makes its YAML. */
export async function convertPdf(bytes: Uint8Array, o: ConvertOptions): Promise<{ file: StatementFile; text: string }> {
  const lines = await pdfLines(bytes);
  return statementFromLines(lines, sha256(bytes), o);
}
