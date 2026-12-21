import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { FileMap } from "../engine/load.js";
import { STATEMENT_YAML_RE } from "../modules/cards/bank-statements.js";
import { STATEMENT_PDF_RE, STATEMENTS_DIR } from "../modules/cards/files.js";

/** Reads a data repo's data/ folder into a FileMap (paths relative to the repo root, "/" separators). */
export function readDataDir(root: string): FileMap {
  const out: FileMap = {};
  const walk = (dir: string) => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const n of names) {
      if (n.startsWith(".")) continue;
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(root, p).split(sep).join("/")] = readFileSync(p, "utf8");
    }
  };
  walk(join(root, "data"));
  // the bank statements converted to YAML (plan 008) sit beside their PDFs
  const stmts = join(root, STATEMENTS_DIR);
  try {
    for (const acc of readdirSync(stmts)) {
      const dir = join(stmts, acc);
      if (acc.startsWith(".") || !statSync(dir).isDirectory()) continue;
      for (const f of readdirSync(dir)) {
        const rel = `${STATEMENTS_DIR}/${acc}/${f}`;
        if (STATEMENT_YAML_RE.test(rel)) out[rel] = readFileSync(join(dir, f), "utf8");
        else if (STATEMENT_PDF_RE.test(rel)) out[rel] = ""; // by path only, like the Worker's file list
      }
    }
  } catch {
    /* no statements folder */
  }
  return out;
}
