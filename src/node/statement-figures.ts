import type { ISODate } from "../engine/types.js";
import { amountOf, datesOf, DEFAULT_CLOSING_LABELS, plain, type Amount, type Cell, type Line, type StatementLayout } from "./statement-rows.js";

/**
 * The summary figures of a bank statement (plan 008): previous balance, debits, credits, closing, minimum, limit,
 * the statement and due dates and the card's last digits. Read by label (Vietnamese and English, no bank-specific
 * code); a figure that isn't found is left out, never guessed. Each bank's own wording goes in sources.yaml
 * (`figure_labels:`), as data.
 */

export type FigureKey = "previous" | "debits" | "credits" | "fees" | "closing" | "minimum" | "limit" | "available" | "advance" | "instalments_due" | "points";

export const FIGURE_KEYS: FigureKey[] = ["previous", "debits", "credits", "fees", "closing", "minimum", "limit", "available", "advance", "instalments_due", "points"];

export const DEFAULT_FIGURE_LABELS: Record<Exclude<FigureKey, "closing">, string[]> = {
  previous: ["du no ky truoc", "du no dau ky", "du no thang truoc", "so du ky truoc", "so du dau ky", "previous balance", "last month balance", "opening balance", "carry over from last month"],
  debits: ["phat sinh no trong ky", "tong ghi no trong ky", "tong phat sinh no", "total debit transaction", "total debit in period", "total debits", "total debit"],
  credits: ["phat sinh co trong ky", "tong ghi co trong ky", "tong phat sinh co", "total credit transaction", "total credit in period", "total credits", "total credit"],
  fees: ["tong phi", "total fees", "fees and charges", "total fee"],
  minimum: ["thanh toan toi thieu", "muc tra no toi thieu", "khoan thanh toan toi thieu", "so tien thanh toan toi thieu", "minimum payment due", "minimum amount due", "minimum payment", "minimum amount"],
  limit: ["han muc tin dung", "tong han muc", "han muc the", "credit limit", "total limit"],
  instalments_due: ["den han/ open amount", "instalments due", "instalment payable"],
  advance: ["advance payment amount", "so tien thanh toan truoc"],
  available: ["han muc kha dung", "available credit limit", "available credit", "available limit"],
  /** the card's points balance after this statement, as the bank counts it */
  points: ["current points", "so diem hien tai"],
};

export const STATEMENT_DATE_LABELS = ["ngay sao ke", "ngay thong bao", "ngay lap bang sao ke", "ngay lap bang", "statement date", "billing date"];
export const DUE_DATE_LABELS = ["ngay den han thanh toan", "thanh toan truoc ngay", "han thanh toan", "vui long thanh toan truoc", "thoi han thanh toan truoc", "payment due date", "due date", "ngay den han"];

export interface StatementFigures {
  period?: { from?: ISODate; close?: ISODate };
  due?: ISODate;
  card?: string;
  figures: Partial<Record<FigureKey, number>>;
  closingLabel?: string;
}

const lineText = (l: Line) => l.map((c) => c.text).join(" ");
const has = (c: Cell, label: string) => plain(c.text).includes(label);
const DATE_CELL = /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|^\d{4}[/.-]\d{1,2}[/.-]\d{1,2}|^\d{1,2}[ -](jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[ -]\d{2,4}/i;
const RANGE = /(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})\s*(?:-|–|~|to|den|đến)\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})/i;

/** An amount in a cell; "VND140,000,000" (no space after the currency) counts, and the currency of the base is fine. */
function amt(text: string, base?: string): Amount | null {
  const a = amountOf(text.replace(/^([A-Za-z]{3})(?=\d)/, "$1 "));
  if (!a) return null;
  if (a.currency && base && a.currency !== base.toUpperCase()) return null;
  return a;
}

const signed = (a: Amount) => (a.sign === -1 ? -a.value : a.value);

const mid = (c: Cell) => (c.end !== undefined ? (c.x + c.end) / 2 : c.x);

/**
 * A label that heads a column: the amount under it, on one of the next three lines (a translation of the headers may sit in between).
 * The line must be made of amounts (and dates), at least two amounts; the closest column wins, and it has to be close.
 */
function underLabel(lines: Line[], i: number, at: number, base?: string): number | null {
  const label = lines[i]![at]!;
  for (const n of lines.slice(i + 1, i + 4)) {
    const amounts = n.filter((c) => amt(c.text, base));
    if (amounts.length < 2 || !n.every((c) => amt(c.text, base) || DATE_CELL.test(c.text))) continue;
    const best = amounts.sort((a, b) => Math.abs(mid(a) - mid(label)) - Math.abs(mid(b) - mid(label)))[0]!;
    return Math.abs(mid(best) - mid(label)) <= Math.max(60, (label.end ?? label.x + 60) - label.x) ? signed(amt(best.text, base)!) : null;
  }
  return null;
}

/** The amount that belongs to a label: after it in its cell, later on its line, else under it. */
function valueAfter(lines: Line[], i: number, at: number, label: string, base?: string): number | null {
  const l = lines[i]!;
  const own = plain(l[at]!.text).split(label)[1]?.replace(/^[\s:()a-z/]*?(?=[\d(-]|$)/, "") ?? "";
  const tail = own ? amt(l[at]!.text.slice(l[at]!.text.length - own.length), base) : null;
  if (tail) return signed(tail);
  for (const c of l.slice(at + 1)) {
    const a = amt(c.text, base);
    if (a) return signed(a);
    if (DATE_CELL.test(c.text)) continue;
    if (/[A-Za-zÀ-ỹ]{3}/.test(c.text.replace(/^[A-Za-z]{3}(?=\d)/, ""))) break; // the next label
  }
  if (!l.slice(at + 1).some((c) => amt(c.text, base))) {
    const under = underLabel(lines, i, at, base);
    if (under !== null) return under;
  }
  const next = lines[i + 1];
  if (next && !l.slice(at + 1).some((c) => amt(c.text, base))) {
    const cands = next.filter((c) => amt(c.text, base));
    if (cands.length && next.every((c) => amt(c.text, base) || !/[A-Za-zÀ-ỹ]{3}/.test(c.text))) {
      const x = l[at]!.x;
      const best = cands.sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0]!;
      return signed(amt(best.text, base)!);
    }
  }
  return null;
}

/** A date that belongs to a label: in its cell, later on its line, else on the next two lines. */
function dateAfter(lines: Line[], i: number, at: number, label: string, near: ISODate): ISODate | null {
  const l = lines[i]!;
  const own = plain(l[at]!.text).split(label)[1] ?? "";
  const inOwn = datesOf(own, near)[0];
  if (inOwn) return inOwn;
  for (const c of l.slice(at + 1)) if (DATE_CELL.test(c.text)) return datesOf(c.text, near)[0] ?? null;
  for (const n of [lines[i + 1], lines[i + 2]]) {
    const c = n?.find((x) => DATE_CELL.test(x.text));
    if (c && n!.length <= 3) return datesOf(c.text, near)[0] ?? null;
  }
  return null;
}

/**
 * Figures, dates and card digits of one statement. `month` (YYYY-MM) is only used for dates printed without a year.
 * `closing` is what parseStatement found (its label logic skips the minimum payment); `layout.figure_labels`
 * adds a bank's own words per figure.
 */
export function statementFigures(lines: Line[], opts: { month: string; closing?: number | null; closingLabel?: string; layout?: StatementLayout & { figure_labels?: Partial<Record<FigureKey | "statement_date" | "due_date", string | string[]>> }; base?: string }): StatementFigures {
  const near = `${opts.month}-28` as ISODate;
  const extra = opts.layout?.figure_labels ?? {};
  const labelsOf = (k: string, defaults: string[]) => [...[extra[k as FigureKey] ?? []].flat().map(plain), ...defaults];
  const figures: StatementFigures["figures"] = {};

  if (opts.closing !== null && opts.closing !== undefined) figures.closing = opts.closing;
  // a closing figure that heads a column of amounts beats the first amount after the label (which may be another column's)
  const closingLabels = [...[opts.layout?.closing_label ?? []].flat().map(plain), ...DEFAULT_CLOSING_LABELS];
  const columnar = find(lines, closingLabels, (i, at) => {
    const l = lines[i]!;
    return l.slice(at + 1).some((c) => amt(c.text, opts.base)) || l.length === 0 ? null : underLabel(lines, i, at, opts.base);
  });
  if (columnar !== null) figures.closing = columnar;
  for (const key of FIGURE_KEYS) {
    if (key === "closing") {
      if (figures.closing === undefined && extra.closing) {
        const v = find(lines, labelsOf("closing", []), (i, at, label) => valueAfter(lines, i, at, label, opts.base));
        if (v !== null) figures.closing = v;
      }
      continue;
    }
    const labels = labelsOf(key, DEFAULT_FIGURE_LABELS[key]);
    const v = find(lines, labels, (i, at, label) => valueAfter(lines, i, at, label, opts.base));
    if (v !== null) figures[key] = v;
  }

  // a points table (UOB): the "outstanding points balance" column, read from the row under its headers
  if (figures.points === undefined) {
    const v = pointsColumn(lines, opts.base);
    if (v !== null) figures.points = v;
  }

  // some statements print their summary as bare numbers (the labels are pictures): a period line with one amount (the minimum),
  // then a line of amounts (previous balance, closing balance …), the due date, and the limit and what is left of it
  const block = summaryBlock(lines, near, opts.base);
  if (block) {
    if (figures.previous === undefined) figures.previous = block.previous;
    if (figures.closing === undefined) figures.closing = block.closing;
    if (figures.minimum === undefined && block.minimum !== undefined) figures.minimum = block.minimum;
    if (figures.limit === undefined && block.limit !== undefined) figures.limit = block.limit;
    if (figures.available === undefined && block.available !== undefined) figures.available = block.available;
  }

  const out: StatementFigures = { figures };
  if (opts.closingLabel) out.closingLabel = opts.closingLabel;

  // the period line ("21/10/2026 - 20/11/2026"), the statement date and the due date
  let from: ISODate | undefined;
  let rangeEnd: ISODate | undefined;
  for (const l of lines) {
    const m = RANGE.exec(lineText(l));
    if (m) {
      const [a, b] = [datesOf(m[1]!, near)[0], datesOf(m[2]!, near)[0]];
      if (a && b && a < b) {
        from = a;
        rangeEnd = b;
        break;
      }
    }
  }
  const close = find(lines, labelsOf("statement_date", STATEMENT_DATE_LABELS), (i, at, label) => dateAfter(lines, i, at, label, near)) ?? rangeEnd;
  const due = find(lines, labelsOf("due_date", DUE_DATE_LABELS), (i, at, label) => dateAfter(lines, i, at, label, near));
  if (from || close) out.period = { ...(from ? { from } : {}), ...(close ? { close: close as ISODate } : {}) };
  const dueDate = due ?? block?.due;
  if (dueDate && (!close || dueDate >= (close as string))) out.due = dueDate as ISODate;

  const card = /[*xX•]{2,}[ -]?(\d{4})(?!\d)/.exec(lines.map(lineText).join("\n")) ?? /\.{3}(\d{4})(?!\d)/.exec(lines.map(lineText).join("\n"));
  if (card) out.card = `*${card[1]}`;
  return out;
}

/** The first label (in the order given) found in a cell whose lookup gives a value. */
function find<T>(lines: Line[], labels: string[], look: (i: number, at: number, label: string) => T | null): T | null {
  for (const label of labels) {
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]!;
      for (let at = 0; at < l.length; at++) {
        if (!has(l[at]!, label)) continue;
        const v = look(i, at, label);
        if (v !== null) return v;
      }
    }
  }
  return null;
}

interface SummaryBlock {
  previous: number;
  closing: number;
  minimum?: number;
  due?: ISODate;
  limit?: number;
  available?: number;
}

/** The bare-number summary (see statementFigures), found by its shape: a date range + one amount, then a line of 4 or more amounts. */
function summaryBlock(lines: Line[], near: ISODate, base?: string): SummaryBlock | null {
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!RANGE.test(lineText(lines[i]!))) continue;
    const head = lines[i]!.map((c) => amt(c.text, base)).filter((a): a is Amount => !!a);
    const nums = lines[i + 1]!.map((c) => amt(c.text, base));
    if (head.length !== 1 || nums.length < 4 || nums.some((a) => !a)) continue;
    // previous balance first, the amount due last (MSB: previous, new charges, fees, paid, …, amount due = next statement's previous)
    const out: SummaryBlock = { previous: signed(nums[0]!), closing: signed(nums[nums.length - 1]!), minimum: signed(head[0]!) };
    const due = lines[i + 2]?.length === 1 ? datesOf(lines[i + 2]![0]!.text, near)[0] : undefined;
    if (due) out.due = due;
    const lim = lines[i + 3]?.map((c) => amt(c.text, base));
    if (lim && lim.length === 2 && lim.every((a) => a)) (out.limit = signed(lim[0]!)), (out.available = signed(lim[1]!));
    return out;
  }
  return null;
}

/**
 * The points balance in a points table: a header cell "Outstanding" (or "Hiện Có") with "Points" in the header lines
 * around it, and the first row below (within 6 lines) with 3 or more amounts; the amount under that header wins.
 */
function pointsColumn(lines: Line[], base?: string): number | null {
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i]!.find((c) => /^(outstanding|thuong hien)/.test(plain(c.text)));
    if (!head) continue;
    const around = lines.slice(Math.max(0, i - 4), i + 3).map(lineText).join(" ");
    if (!/points|diem/i.test(plain(around))) continue;
    for (const n of lines.slice(i + 1, i + 7)) {
      const amounts = n.filter((c) => amt(c.text, base));
      if (amounts.length < 3) continue;
      const best = amounts.sort((a, b) => Math.abs(mid(a) - mid(head)) - Math.abs(mid(b) - mid(head)))[0]!;
      return Math.abs(mid(best) - mid(head)) <= 40 ? signed(amt(best.text, base)!) : null;
    }
  }
  return null;
}
