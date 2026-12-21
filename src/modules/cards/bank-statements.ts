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
  figures: Partial<Record<"previous" | "debits" | "credits" | "fees" | "closing" | "minimum" | "limit" | "available" | "advance" | "instalments_due", number>>;
  closing_label?: string;
  rows: { date: ISODate; posted?: ISODate; amount: number; description: string; original?: string }[];
  check: { rows_total: number; expected?: number; ok: boolean; notes: string[] };
}

/** A converted statement as the engine keeps it: its path and month beside the file's content. */
export interface BankStatementFile extends StatementFile {
  path: string;
  month: string;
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
      out.push({ ...(v as StatementFile), account: m[1]!, path, month: m[2]! });
    } catch (e) {
      issues.push({ level: "warning", file: path, message: `can't read this converted statement (${(e as Error).message.split("\n")[0]}); rebuild it with ownledger statements convert` });
    }
  }
  return out;
}
