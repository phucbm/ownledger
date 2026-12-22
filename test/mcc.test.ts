import { describe, expect, it } from "vitest";
import { addTransaction, batch, editTransaction } from "../src/engine/actions.js";
import { applyChange, checkFiles, type FileMap, type Transaction } from "../src/engine/index.js";
import { lastMcc } from "../src/engine/merchants.js";
import { queryTransactions } from "../src/engine/reports.js";
import { loadBankStatements, printedMcc } from "../src/modules/cards/bank-statements.js";
import { reconcile } from "../src/modules/cards/reconcile.js";
import { bestCard, cashback } from "../src/modules/cards/statements.js";
import { parseCashback } from "../src/modules/cards/terms.js";
import { linesFromText } from "../src/node/statement-rows.js";
import { statementFromLines } from "../src/node/statement-yaml.js";

// Made-up card: groceries by code and category, rides by code only, one shop by name, dining by category only.
const files: FileMap = {
  "data/meta.yaml": "format: 1\nbase: VND\n",
  "data/categories.yaml": "income: [{id: salary, name: Salary}]\nexpense: [{id: food, name: Food, children: [{id: groceries, name: Groceries}, {id: eating-out, name: Eating out}]}, {id: transport, name: Transport}, {id: health, name: Health}]\n",
  "data/accounts.yaml": [
    "- id: c",
    "  name: Code Card",
    "  type: credit_card",
    "  details:",
    "    statement_day: 28",
    "    due_day: 15",
    "    cashback:",
    "      base: 0.5",
    "      rules:",
    '        - {categories: [food/groceries], mcc: ["5411", 5499], rate: 5, label: groceries}',
    '        - {mcc: ["4121"], rate: 10, label: rides}',
    "        - {merchants: [shopee], rate: 8}",
    "        - {categories: [food/eating-out], rate: 3, label: dining}",
    "",
  ].join("\n"),
};
let n = 0;
const buy = (date: string, amount: number, category: string, extra: Partial<Transaction> = {}): Transaction => ({ id: `m${++n}`, date, note: "", ...extra, lines: [{ account: "c", amount: -amount }, { category, amount }] });
const withTx = (txs: Transaction[]): FileMap => ({ ...files, ...applyChange(files, { addTransactions: txs }) });
function ledger(txs: Transaction[]) {
  const r = checkFiles(withTx(txs));
  expect(r.errors).toEqual([]);
  return r.ledger;
}
const D = "2026-11-10";
const paidBy = (t: Transaction) => cashback(ledger([t]), "c", D).find((p) => p.open)!.groups.filter((g) => g.spend).map((g) => g.label);

describe("mcc on a transaction", () => {
  it("add, edit, clear, batch and filter; only 4 digits", () => {
    const t = { date: D, kind: "expense" as const, amount: 1000, account: "c", category: "food/groceries" };
    const p = addTransaction(files, { ...t, mcc: "5411" });
    const f2 = { ...files, ...p.files };
    const id = p.change.addTransactions![0]!.id;
    expect(checkFiles(f2).ledger.transactions[0]!.mcc).toBe("5411");
    expect(() => addTransaction(files, { ...t, mcc: "541" })).toThrow(/4-digit/);
    expect(() => editTransaction(f2, id, { mcc: "54111" })).toThrow(/4-digit/);
    const same = editTransaction(f2, id, { note: "x" });
    expect(same.change.replaceTransactions![0]!.mcc).toBe("5411"); // kept by an unrelated edit
    const cleared = editTransaction(f2, id, { mcc: "" });
    expect("mcc" in cleared.change.replaceTransactions![0]!).toBe(false);
    const b = batch(f2, [{ op: "edit", id, mcc: "4121" }, { op: "add", ...t, mcc: "5499" }]);
    const l = checkFiles({ ...f2, ...b.files }).ledger;
    expect(queryTransactions(l, { mcc: "4121" }).items.map((x) => x.id)).toEqual([id]);
    expect(queryTransactions(l, {}).total).toBe(2);
  });

  it("check refuses a bad code and warns on a bad rule; data without codes passes", () => {
    expect(checkFiles(withTx([buy(D, 1000, "health", { mcc: 5411 as never })])).errors.some((e) => /4-digit/.test(e.message))).toBe(true);
    expect(checkFiles(withTx([buy(D, 1000, "health")])).errors).toEqual([]);
    const bad = checkFiles({ ...files, "data/accounts.yaml": files["data/accounts.yaml"]!.replace('["4121"]', '["taxi"]') });
    expect(bad.warnings.some((w) => /mcc: a list of 4-digit codes/.test(w.message))).toBe(true);
    expect(parseCashback({ rules: [{ mcc: [742], rate: 1 }] })!.rules[0]!.mcc).toEqual(["0742"]);
  });
});

describe("cashback by code", () => {
  it("merchant, then code, then category", () => {
    expect(paidBy(buy(D, 1000, "food/groceries"))).toEqual(["groceries"]); // no code: as before
    expect(paidBy(buy(D, 1000, "food/groceries", { mcc: "4121" }))).toEqual(["rides"]); // the code disagrees with the category
    expect(paidBy(buy(D, 1000, "health", { mcc: "5499" }))).toEqual(["groceries"]);
    expect(paidBy(buy(D, 1000, "food/groceries", { mcc: "5999" }))).toEqual(["other"]); // the groceries rule lists codes, not this one
    expect(paidBy(buy(D, 1000, "food/eating-out", { mcc: "5999" }))).toEqual(["dining"]); // a rule without codes still goes by category
    expect(paidBy(buy(D, 1000, "food/groceries", { mcc: "4121", merchant: "Shopee" }))).toEqual(["shopee"]);
  });

  it("best_card uses the code", () => {
    const l = ledger([]);
    const q = { category: "food/groceries", amount: 100000, date: D };
    expect(bestCard(l, q)[0]).toMatchObject({ rule: "groceries", earn: 5000 });
    expect(bestCard(l, { ...q, mcc: "4121" })[0]).toMatchObject({ rule: "rides", earn: 10000 });
  });

  it("learns the last code at a merchant, the same category first", () => {
    const l = ledger([
      buy("2026-11-01", 1000, "food/groceries", { merchant: "Grab", mcc: "5411" }),
      buy("2026-11-05", 1000, "transport", { merchant: "grab", mcc: "4121" }),
      buy("2026-11-20", 1000, "transport", { merchant: "Grab", mcc: "9999" }),
    ]);
    expect(lastMcc(l, "Grab", D, "food/groceries")).toMatchObject({ mcc: "5411", date: "2026-11-01", account: "c", others: [{ mcc: "4121" }] });
    expect(lastMcc(l, "GRAB", D)).toMatchObject({ mcc: "4121", date: "2026-11-05" }); // never one from after the date
    expect(lastMcc(l, "Shopee", D)).toBeNull();
  });
});

describe("codes printed on a statement", () => {
  it("reads only a code with its name at the end of the row", () => {
    expect(printedMcc("CITY HOSPITAL 8062-Hospitals")).toBe("8062");
    expect(printedMcc("Internet bill - 4900-Utilities")).toBe("4900");
    for (const x of ["400000xxxxxx3584-NGUYEN VAN A", "Plan 2026-Nov", "Order 5411", "Shop 5411-Grocery 12", "Ref 123456-Abc", "Hotline 1900-Bank"]) expect(printedMcc(x)).toBeUndefined();
  });

  it("goes into the converted row, and is found in files converted before", () => {
    const text = "Previous balance  0\nStatement date  28/11/2026\n12/11/2026  CITY HOSPITAL 8062-Hospitals  45,000\n13/11/2026  Coffee  5,000\nClosing balance  50,000";
    const { file } = statementFromLines(linesFromText(text), "abc", { account: "c", month: "2026-11", base: "VND", today: "2026-12-01" });
    expect(file.rows.map((r) => r.mcc)).toEqual(["8062", undefined]);
    const old = JSON.stringify({ ...file, rows: file.rows.map(({ mcc: _m, ...r }) => r) });
    expect(loadBankStatements({ "imports/statements/c/2026-11.yaml": old }, [])[0]!.rows.map((r) => r.mcc)).toEqual(["8062", undefined]);
  });

  it("is offered for a purchase matched one to one, never when two could match", () => {
    const l = ledger([buy("2026-11-03", 45000, "health"), buy("2026-11-05", 7000, "food"), buy("2026-11-06", 7000, "food"), buy("2026-11-08", 9000, "health", { mcc: "8062" })]);
    const row = (date: string, amount: number, mcc: string) => ({ date, amount, description: "x", mcc });
    const r = reconcile(l, "c", [{ month: "2026-11", path: "x", closing: null, rows: [row("2026-11-04", -45000, "8062"), row("2026-11-05", -7000, "5411"), row("2026-11-08", -9000, "8062")] }], "2026-12-05");
    expect(r.codes.map((x) => x.hint)).toEqual([{ op: "edit", id: l.transactions[0]!.id, mcc: "8062" }]);
  });
});
