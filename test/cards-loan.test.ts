import { describe, expect, it } from "vitest";
import { applyChange, checkFiles, type FileMap, type Line, type Transaction } from "../src/engine/index.js";
import { bestCard, cashback, feeWaiver, statements } from "../src/modules/cards/statements.js";

// Made-up card and bank account: purchases booked to a loan or an asset count as the bank sees them.
const files: FileMap = {
  "data/meta.yaml": "format: 1\nbase: VND\n",
  "data/categories.yaml": "income: [{id: salary, name: Salary}]\nexpense: [{id: food, name: Food}, {id: home, name: Home}]\n",
  "data/accounts.yaml": [
    "- id: c",
    "  name: Shop Card",
    "  type: credit_card",
    "  details:",
    "    statement_day: 28",
    "    due_day: 15",
    "    fee_month: 1",
    "    fee_waiver: {spend: 100000, within: year}",
    "    cashback:",
    "      base: 0.5",
    "      rules:",
    "        - {merchants: [shopee], rate: 8, cap: 800, label: shopee}",
    '        - {mcc: ["5411"], rate: 5, label: groceries}',
    "        - {categories: [food], rate: 10, label: dining}",
    "- {id: bank, name: Bank, type: bank}",
    "- {id: wallet, name: Wallet, type: ewallet}",
    "- {id: lent, name: Lent to a friend, type: loan_given}",
    "- {id: gold, name: Gold, type: gold}",
    "",
  ].join("\n"),
  "data/cards.yaml": "- {id: d, kind: debit, account: bank, name: Debit, status: active, statement_day: 28, cashback: {base: 1}}\n",
};
const D = "2026-11-10";
let n = 0;
const tx = (lines: Line[], extra: Partial<Transaction> = {}): Transaction => ({ id: `l${++n}`, date: D, note: "", ...extra, lines });
const acc = (account: string, amount: number): Line => ({ account, amount });
const cat = (category: string, amount: number): Line => ({ category, amount });
function ledger(...txs: Transaction[]) {
  const r = checkFiles({ ...files, ...applyChange(files, { addTransactions: txs }) });
  expect(r.errors).toEqual([]);
  return r.ledger;
}
const open = (l: ReturnType<typeof ledger>, a = "c") => cashback(l, a, D).find((p) => p.open)!;
const spent = (l: ReturnType<typeof ledger>, a = "c") => Object.fromEntries(open(l, a).groups.filter((g) => g.spend).map((g) => [g.label, g.spend]));

describe("card purchases booked to a loan or an asset", () => {
  it("uses up the shop's cap, and counts as a purchase and for the fee waiver", () => {
    const l = ledger(tx([acc("c", -10000), acc("lent", 10000)], { merchant: "Shopee" }));
    expect(open(l).groups.find((g) => g.label === "shopee")).toMatchObject({ spend: 10000, earned: 800, room: 0 });
    expect(statements(l, "c", D).find((s) => s.open)).toMatchObject({ purchases: 10000, charges: 0 });
    expect(feeWaiver(l, "c", D)!.spent).toBe(10000);
    expect(bestCard(l, { category: "home", merchant: "Shopee", amount: 1000, date: D }).find((b) => b.account === "c")!.earn).toBe(0);
  });

  it("goes by the code, else the base rate; an asset works the same", () => {
    expect(spent(ledger(tx([acc("c", -1000), acc("lent", 1000)], { mcc: "5411" })))).toEqual({ groceries: 1000 });
    expect(spent(ledger(tx([acc("c", -1000), acc("gold", 1000)], { merchant: "Jeweller" })))).toEqual({ other: 1000 });
  });

  it("money moved out stays a charge: no merchant or code, or into the owner's own money", () => {
    const l = ledger(tx([acc("c", -1000), acc("lent", 1000)]), tx([acc("c", -2000), acc("wallet", 2000)], { merchant: "Wallet" }));
    expect(spent(l)).toEqual({});
    expect(statements(l, "c", D).find((s) => s.open)).toMatchObject({ purchases: 0, charges: 3000 });
  });

  it("a bill shared with someone counts whole, by the category beside the loan when no shop rule fits", () => {
    expect(spent(ledger(tx([acc("c", -1000), cat("food", 400), acc("lent", 600)])))).toEqual({ dining: 1000 });
    expect(spent(ledger(tx([acc("c", -1000), cat("food", 400), acc("wallet", 600)])))).toEqual({ dining: 400 });
  });

  it("friends' shares paid back in cash count at a named shop; a bill paid from two accounts counts no more than before", () => {
    expect(spent(ledger(tx([acc("c", -1000), cat("home", 250), acc("bank", 750)], { merchant: "Cinema" })))).toEqual({ other: 1000 });
    expect(spent(ledger(tx([acc("c", -700), acc("bank", -300), cat("home", 1000)], { merchant: "Cinema" })))).toEqual({ other: 1000 });
  });

  it("a refund takes it back; paying the card is still a payment", () => {
    const buy = tx([acc("c", -10000), acc("lent", 10000)], { merchant: "Shopee" });
    const l = ledger(buy, tx([acc("lent", -4000), acc("c", 4000)], { merchant: "Shopee" }), tx([acc("bank", -3000), acc("c", 3000)], { merchant: "Bank app" }));
    expect(spent(l)).toEqual({ shopee: 6000 });
    expect(statements(l, "c", D).find((s) => s.open)).toMatchObject({ refunds: 4000, payments: 3000 });
  });

  it("a debit card counts it too, and the friend paying back into the bank takes nothing off", () => {
    const l = ledger(tx([acc("bank", -5000), acc("lent", 5000)], { merchant: "Shopee" }), tx([acc("lent", -5000), acc("bank", 5000)], { merchant: "Shopee" }));
    expect(spent(l, "bank")).toEqual({ other: 5000 });
  });
});
