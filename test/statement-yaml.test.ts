import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { describe, expect, it } from "vitest";
import { cmdStatements } from "../src/cli/statements.js";
import { loadBankStatements } from "../src/modules/cards/bank-statements.js";
import { readDataDir } from "../src/node/files.js";

// Made-up statements only: tiny PDFs drawn here, one text cell at a time so columns stay apart.

/** A one-page PDF: each row is a list of cells, each drawn at its own x (Helvetica 10). */
function tablePdf(rows: string[][]): Uint8Array {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => "\\" + c);
  const xs = [20, 90, 170, 250, 330];
  const stream = `BT /F1 10 Tf ${rows.map((r, i) => r.map((c, k) => `1 0 0 1 ${xs[k]} ${480 - i * 14} Tm (${esc(c)}) Tj`).join(" ")).join(" ")} ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 500] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const OCT = tablePdf([
  ["Statement date", "31/10/2026"],
  ["Previous balance", "0"],
  ["Closing balance", "45,000"],
  ["Payment due date", "15/11/2026"],
  ["12/10/2026", "14/10/2026", "Coffee", "45,000"],
]);

function repo(): string {
  const root = mkdtempSync(join(tmpdir(), "ownledger-yaml-"));
  mkdirSync(join(root, "data"));
  writeFileSync(join(root, "data/meta.yaml"), "format: 1\nbase: VND\n");
  writeFileSync(join(root, "data/categories.yaml"), "income: []\nexpense: [{id: food, name: Food}]\n");
  writeFileSync(join(root, "data/accounts.yaml"), "- {id: bank, name: Bank, type: bank}\n- {id: acme-gold, name: Acme Gold, type: credit_card, details: {statement_day: 31, due_day: 15, bank: Acme}}\n");
  mkdirSync(join(root, "data/ledger/2026"), { recursive: true });
  writeFileSync(join(root, "data/ledger/2026/10.jsonl"), JSON.stringify({ id: "t1", date: "2026-10-12", note: "Coffee", lines: [{ account: "acme-gold", amount: -45000 }, { category: "food", amount: 45000 }] }) + "\n");
  return root;
}

async function quiet<T>(f: () => Promise<T>): Promise<{ value: T; out: string }> {
  const log = console.log, err = console.error;
  let out = "";
  console.log = console.error = (...a: unknown[]) => void (out += a.join(" ") + "\n");
  try {
    return { value: await f(), out };
  } finally {
    console.log = log;
    console.error = err;
  }
}

describe("ownledger statements convert", () => {
  it("previews, writes the YAML next to the PDF, and a second run changes nothing", async () => {
    const root = repo();
    const dir = join(root, "imports/statements/acme-gold");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "2026-10.pdf"), OCT);

    let r = await quiet(() => cmdStatements(["convert", "acme-gold", "--dir", root]));
    expect(r.value).toBe(0);
    expect(r.out).toMatch(/2026-10\.yaml \| new \| ok/);
    expect(r.out).toMatch(/Preview only/);
    expect(existsSync(join(dir, "2026-10.yaml"))).toBe(false);

    r = await quiet(() => cmdStatements(["convert", "--all", "--dir", root, "--yes"]));
    expect(r.value).toBe(0);
    const text = readFileSync(join(dir, "2026-10.yaml"), "utf8");
    expect(text.startsWith("# Made by ownledger from 2026-10.pdf")).toBe(true);
    const y = parseYaml(text) as { account: string; bank: string; due: string; figures: Record<string, number>; rows: unknown[]; check: { ok: boolean; rows_total: number } };
    expect(y).toMatchObject({ account: "acme-gold", bank: "Acme", due: "2026-11-15", figures: { previous: 0, closing: 45000 }, check: { ok: true, rows_total: -45000 } });
    expect(y.rows).toEqual([{ date: "2026-10-12", posted: "2026-10-14", amount: -45000, description: "Coffee" }]);

    r = await quiet(() => cmdStatements(["convert", "--all", "--dir", root, "--yes"]));
    expect(r.out).toMatch(/up to date/);
    expect(readFileSync(join(dir, "2026-10.yaml"), "utf8")).toBe(text);

    // the YAML twin is not a stray file
    const { scanStatements } = await import("../src/node/statements.js");
    expect(scanStatements(root, new Set(["acme-gold"])).warnings).toEqual([]);

    // the engine's file map and the list see it
    expect(Object.keys(readDataDir(root))).toContain("imports/statements/acme-gold/2026-10.yaml");
    expect(loadBankStatements(readDataDir(root), [])[0]).toMatchObject({ account: "acme-gold", month: "2026-10", path: "imports/statements/acme-gold/2026-10.yaml" });
    r = await quiet(() => cmdStatements(["list", "--dir", root]));
    expect(r.out).toMatch(/\| acme-gold \| 1 \| 2026-10 \| 2026-10 \| — \| 1 \| 1 \| — \|/);
  }, 60000);

  it("files the YAML with the PDF on add, in the same commit", async () => {
    const root = repo();
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: root });
    const dl = mkdtempSync(join(tmpdir(), "ownledger-dl-"));
    writeFileSync(join(dl, "oct.pdf"), OCT);
    const env = { ...process.env };
    process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = "t";
    process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = "t@example.com";
    try {
      const r = await quiet(() => cmdStatements(["add", "acme-gold", join(dl, "oct.pdf"), "--month", "2026-10", "--dir", root, "--yes"]));
      expect(r.value).toBe(0);
    } finally {
      process.env = env;
    }
    expect(existsSync(join(root, "imports/statements/acme-gold/2026-10.pdf"))).toBe(true);
    expect(existsSync(join(root, "imports/statements/acme-gold/2026-10.yaml"))).toBe(true);
    const files = execFileSync("git", ["show", "--name-only", "--format=", "HEAD"], { cwd: root, encoding: "utf8" }).trim().split("\n");
    expect(files.sort()).toEqual(["imports/statements/acme-gold/2026-10.pdf", "imports/statements/acme-gold/2026-10.yaml"]);
  }, 60000);
});
