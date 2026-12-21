import { stringify } from "yaml";
import { describe, expect, it } from "vitest";
import { applyChange, checkFiles, type FileMap } from "../src/engine/index.js";
import { points, statements } from "../src/modules/cards/statements.js";

// Made-up card: closes on the 20th. One purchase of 2,000,000 on 10 Jan 2026.
const base: FileMap = {
  "data/meta.yaml": "format: 1\nbase: VND\n",
  "data/categories.yaml": "income: [{id: salary, name: Salary}]\nexpense: [{id: shopping, name: Shopping}]\n",
  "data/accounts.yaml": "- {id: bank, name: Bank, type: bank}\n- {id: plain, name: Plain Card, type: credit_card, details: {statement_day: 20, due_day: 5}}\n",
};

const converted = (account: string, month: string, closing: number | null, closeDate: string, extra: object = {}) =>
  "# Made by ownledger\n" +
  stringify({ version: 1, account, source: `${month}.pdf`, source_sha256: "x", converted: "2026-12-21", ownledger: "2.8.0", period: { close: closeDate }, figures: closing === null ? {} : { previous: 0, closing }, rows: [], check: { rows_total: 0, ok: true, notes: [] }, ...extra });

function ledger(extra: FileMap = {}) {
  const files = { ...base, ...extra };
  const tx = { id: "t1", date: "2026-01-10", note: "", lines: [{ account: "plain", amount: -2000000 }, { category: "shopping", amount: 2000000 }] };
  const r = checkFiles({ ...files, ...applyChange(files, { addTransactions: [tx] }) });
  expect(r.errors).toEqual([]);
  return r;
}

const jan = (l: ReturnType<typeof ledger>["ledger"]) => statements(l, "plain", "2026-03-01").find((s) => s.close === "2026-01-20")!;

describe("the bank's figures from converted statements", () => {
  it("uses the converted statement's closing figure as the bank's amount", () => {
    const { ledger: l } = ledger({ "imports/statements/plain/2026-01.yaml": converted("plain", "2026-01", 2050000, "2026-01-20"), "imports/statements/plain/2026-01.pdf": "" });
    expect(jan(l)).toMatchObject({ bank: 2050000, bankSource: "file", bankDiff: -50000, amountDue: 2050000 });
  });

  it("a typed amount wins when both exist", () => {
    const { ledger: l } = ledger({
      "imports/statements/plain/2026-01.yaml": converted("plain", "2026-01", 2050000, "2026-01-20"),
      "imports/statements/plain/2026-01.pdf": "",
      "data/cards/statements.yaml": "- {account: plain, statement_date: 2026-01-20, amount: 1999000}\n",
    });
    expect(jan(l)).toMatchObject({ bank: 1999000, bankSource: "typed", amountDue: 1999000 });
  });

  it("matches a statement whose printed date is within 3 days, and falls back to the month in the file name", () => {
    const near = ledger({ "imports/statements/plain/2026-01.yaml": converted("plain", "2026-01", 2050000, "2026-01-22"), "imports/statements/plain/2026-01.pdf": "" }).ledger;
    expect(jan(near)).toMatchObject({ bank: 2050000, bankSource: "file" });
    const far = ledger({ "imports/statements/plain/2026-01.yaml": converted("plain", "2026-01", 2050000, "2026-01-28"), "imports/statements/plain/2026-01.pdf": "" }).ledger;
    expect(jan(far)).toMatchObject({ bank: 2050000, bankSource: "file" }); // same month
    const other = ledger({ "imports/statements/plain/2026-02.yaml": converted("plain", "2026-02", 2050000, "2026-02-20"), "imports/statements/plain/2026-02.pdf": "" }).ledger;
    expect(jan(other)).toMatchObject({ bank: null, bankSource: null });
  });

  it("a card in credit asks for nothing; a file with no closing figure is not a bank amount", () => {
    expect(jan(ledger({ "imports/statements/plain/2026-01.yaml": converted("plain", "2026-01", -5, "2026-01-20"), "imports/statements/plain/2026-01.pdf": "" }).ledger)).toMatchObject({ bank: 0, bankSource: "file" });
    expect(jan(ledger({ "imports/statements/plain/2026-01.yaml": converted("plain", "2026-01", null, "2026-01-20"), "imports/statements/plain/2026-01.pdf": "" }).ledger)).toMatchObject({ bank: null, bankSource: null });
  });

  it("warns about a file with no account or no PDF, and a broken file is a warning, not a crash", () => {
    const r = ledger({
      "imports/statements/nobody/2026-01.yaml": converted("nobody", "2026-01", 1, "2026-01-20"),
      "imports/statements/plain/2026-01.yaml": converted("plain", "2026-01", 1, "2026-01-20"),
      "imports/statements/plain/2026-02.yaml": "figures: [unclosed\n",
    });
    const w = r.warnings.map((i) => `${i.file}: ${i.message}`);
    expect(w.some((m) => /nobody\/2026-01\.yaml: no account "nobody"/.test(m))).toBe(true);
    expect(w.some((m) => /plain\/2026-01\.yaml: the PDF it was made from/.test(m))).toBe(true);
    expect(w.some((m) => /plain\/2026-02\.yaml: can't read this converted statement/.test(m))).toBe(true);
    expect(jan(r.ledger)).toMatchObject({ bank: 1, bankSource: "file" });
  });

  it("a points card counts from the bank's points balance on its latest statement", () => {
    const pts = "- {id: bank, name: Bank, type: bank}\n- {id: plain, name: Plain Card, type: credit_card, details: {statement_day: 20, due_day: 5, cashback: {payout: points, base: 1}}}\n";
    const computed = points(ledger({ "data/accounts.yaml": pts }).ledger, "plain", "2026-03-01")!;
    expect(computed.balance).toBe(20000); // 1% of 2,000,000, worked out from the terms
    expect(computed.bank).toBeUndefined();
    const file = converted("plain", "2026-01", 2000000, "2026-01-20", { figures: { previous: 0, closing: 2000000, points: 55555 } });
    const anchored = points(ledger({ "data/accounts.yaml": pts, "imports/statements/plain/2026-01.yaml": file, "imports/statements/plain/2026-01.pdf": "" }).ledger, "plain", "2026-03-01")!;
    expect(anchored).toMatchObject({ balance: 55555, bank: { close: "2026-01-20", points: 55555 } });
  });

  it("a card whose bank moved the statement day: closes follow the old day until the change", () => {
    const moved = "- {id: bank, name: Bank, type: bank}\n- {id: plain, name: Plain Card, type: credit_card, details: {statement_day: 10, due_day: 4, statement_history: [{until: 2026-01-20, statement_day: 20, due_day: 5}]}}\n";
    const st = statements(ledger({ "data/accounts.yaml": moved }).ledger, "plain", "2026-03-15");
    expect(st.filter((s) => !s.open).map((s) => [s.from, s.close, s.due])).toEqual([
      ["2025-12-21", "2026-01-20", "2026-02-05"],
      ["2026-01-21", "2026-02-10", "2026-03-04"],
      ["2026-02-11", "2026-03-10", "2026-04-04"],
    ]);
    expect(st[0]).toMatchObject({ purchases: 2000000, amountDue: 2000000 });
  });
});
