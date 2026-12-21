import { parse as parseYaml } from "yaml";
import type { ISODate, Issue } from "../../engine/types.js";

/**
 * Bank statements converted to YAML (plan 008): imports/statements/<account>/<YYYY-MM>.yaml next to the PDF.
 * Made on the owner's computer by `ownledger statements convert`; read here (also on the Worker): no Node APIs.
 */
export const STATEMENT_FILE_VERSION = 1;
export const STATEMENT_YAML_RE = /^imports\/statements\/([^/]+)\/(\d{4}-(0[1-9]|1[0-2]))\.yaml$/;

export interface StatementFile {
  version: number;
  account: string;
  source: string;
  source_sha256: string;
  converted: string;
  ownledger: string;
  bank?: string;
  card?: string;
  period?: { from?: ISODate; close?: ISODate };
  due?: ISODate;
  figures: Partial<Record<"previous" | "debits" | "credits" | "fees" | "closing" | "minimum" | "limit" | "available" | "advance" | "instalments_due" | "points", number>>;
  closing_label?: string;
  rows: { date: ISODate; posted?: ISODate; amount: number; description: string; original?: string }[];
  check: { rows_total: number; expected?: number; ok: boolean; notes: string[] };
}

/** A converted statement as the engine keeps it: its path and month beside the file's content. */
export interface BankStatementFile extends StatementFile {
  path: string;
  month: string;
  /** Whether the PDF it was made from is filed beside it. */
  pdf: boolean;
}

/** Every converted statement in the files (broken ones become warnings, never a crash). */
export function loadBankStatements(files: Record<string, string>, issues: Issue[]): BankStatementFile[] {
  const out: BankStatementFile[] = [];
  for (const path of Object.keys(files).sort()) {
    const m = STATEMENT_YAML_RE.exec(path);
    if (!m) continue;
    try {
      const v = parseYaml(files[path]!) as Partial<StatementFile> | null;
      if (!v || typeof v !== "object" || typeof v.figures !== "object" || !Array.isArray(v.rows) || typeof v.check !== "object") throw new Error("not a statement file");
      out.push({ ...(v as StatementFile), account: m[1]!, path, month: m[2]!, pdf: files[path.replace(/\.yaml$/, ".pdf")] !== undefined });
    } catch (e) {
      issues.push({ level: "warning", file: path, message: `can't read this converted statement (${(e as Error).message.split("\n")[0]}); rebuild it with ownledger statements convert` });
    }
  }
  return out;
}

/**
 * The converted statement for the statement of `account` closing on `close`: the file whose printed statement date is
 * within 3 days of it (nearest first), else the one named for that month (the file name is the month of the close date).
 */
export function bankStatementFor(all: BankStatementFile[], account: string, close: ISODate): BankStatementFile | null {
  const mine = all.filter((f) => f.account === account);
  const day = (d: string) => Date.parse(d + "T00:00:00Z") / 86400000;
  const near = mine
    .filter((f) => f.period?.close && Math.abs(day(f.period.close) - day(close)) <= 3)
    .sort((a, b) => Math.abs(day(a.period!.close!) - day(close)) - Math.abs(day(b.period!.close!) - day(close)))[0];
  return near ?? mine.find((f) => f.month === close.slice(0, 7)) ?? null;
}

/** What the bank asks you to pay on a converted statement: its closing figure, nothing when the card is in credit. */
export const bankAmountOf = (f: BankStatementFile): number | null => (typeof f.figures?.closing === "number" ? Math.max(0, f.figures.closing) : null);
