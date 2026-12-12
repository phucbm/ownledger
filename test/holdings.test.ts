import { describe, expect, it } from "vitest";
import { addPrice, addTransaction, ActionError, checkFiles, holdingRows, moveHolding, priceHistory, sellHolding, type FileMap } from "../src/engine/index.js";

/** A made-up ledger: a bank account, Tikop digital gold and physical gold, both in GOLD_CHI. */
const base: FileMap = {
  "data/meta.yaml": "format: 1\nname: Test\nbase: VND\nlocale: en\n",
  "data/assets.yaml": "- { id: VND, kind: currency, decimals: 0 }\n- { id: GOLD_CHI, name: Gold, kind: gold, unit: chỉ }\n- { id: SILVER_G, name: Silver, kind: silver, unit: gram }\n",
  "data/accounts.yaml": "- { id: bank, name: Bank, type: bank }\n- { id: tikop, name: Tikop gold, type: gold, asset: GOLD_CHI }\n- { id: physical, name: Physical gold, type: gold, asset: GOLD_CHI }\n- { id: silver, name: Silver, type: silver, asset: SILVER_G }\n",
  "data/categories.yaml": "income:\n  - { id: salary, name: Salary }\nexpense:\n  - { id: food, name: Food }\n",
  "data/prices.csv": "date,asset,price\n",
};
const apply = (f: FileMap, out: FileMap): FileMap => ({ ...f, ...out });
const buy = (f: FileMap, date: string, account: string, asset: string, qty: number, paid: number) =>
  apply(f, addTransaction(f, { date, note: "buy", lines: [{ account: "bank", amount: -paid }, { account, asset, qty, amount: paid }] }).files);
const price = (f: FileMap, date: string, asset: string, p: number) => apply(f, addPrice(f, { date, asset, price: p }).files);
const L = (f: FileMap) => checkFiles(f).ledger;

// fund the bank, then two buys at different prices: 1 chỉ at 8,000,000 and 3 chỉ at 9,000,000 -> 4 chỉ for 35,000,000, average 8,750,000
function seeded(): FileMap {
  let f = apply(base, addTransaction(base, { date: "2031-01-01", kind: "income", amount: 100_000_000, account: "bank", category: "salary", note: "pay" }).files);
  f = buy(f, "2031-01-05", "tikop", "GOLD_CHI", 1, 8_000_000);
  f = buy(f, "2031-02-05", "tikop", "GOLD_CHI", 3, 27_000_000);
  return f;
}

describe("holdings: profit and loss", () => {
  it("average cost after two buys, gain and gain % from today's price", () => {
    const f = price(price(seeded(), "2031-02-01", "GOLD_CHI", 8_500_000), "2031-03-01", "GOLD_CHI", 9_500_000);
    const r = holdingRows(L(f), "2031-03-03")[0]!;
    expect(r).toMatchObject({ account: "tikop", qty: 4, cost: 35_000_000, avg_cost: 8_750_000, price: 9_500_000, price_date: "2031-03-01", value: 38_000_000, gain: 3_000_000, gain_pct: 8.6, stale_price: false, unit: "chỉ" });
  });

  it("flags a price older than 7 days, and no price means no gain", () => {
    const f = price(seeded(), "2031-03-01", "GOLD_CHI", 9_000_000);
    expect(holdingRows(L(f), "2031-03-08")[0]!.stale_price).toBe(false);
    expect(holdingRows(L(f), "2031-03-09")[0]!.stale_price).toBe(true);
    const none = holdingRows(L(seeded()), "2031-03-09")[0]!;
    expect(none).toMatchObject({ priced: false, gain: null, gain_pct: null, price: null });
  });

  it("price history: latest first with the change from the previous", () => {
    const f = price(price(price(seeded(), "2031-03-01", "GOLD_CHI", 9_000_000), "2031-03-05", "GOLD_CHI", 9_450_000), "2031-03-02", "GOLD_CHI", 9_090_000);
    const h = priceHistory(L(f), "GOLD_CHI");
    expect(h.map((x) => x.date)).toEqual(["2031-03-05", "2031-03-02", "2031-03-01"]);
    expect(h[0]).toMatchObject({ price: 9_450_000, change: 360_000, change_pct: 4 });
    expect(h[2]).toMatchObject({ change: null, change_pct: null });
  });
});

describe("selling and moving holdings", () => {
  it("sell with a gain: average cost out, proceeds in, the difference to an income category (created if missing)", () => {
    const f = seeded();
    const p = sellHolding(f, { date: "2031-03-10", account: "tikop", qty: 2, proceeds: 19_000_000, to_account: "bank" }, { via: "test", reason: "sold" });
    const t = L(apply(f, p.files)).transactions.find((x) => x.note?.startsWith("Sell"))!;
    expect(t.lines).toEqual([
      { account: "tikop", asset: "GOLD_CHI", qty: -2, amount: -17_500_000 },
      { account: "bank", amount: 19_000_000 },
      { category: "investment-gain", amount: -1_500_000 },
    ]);
    expect(p.files["data/categories.yaml"]).toContain("investment-gain");
    const after = holdingRows(L(apply(f, p.files)), "2031-03-10")[0]!;
    expect(after).toMatchObject({ qty: 2, cost: 17_500_000, avg_cost: 8_750_000 });
  });

  it("sell with a loss, and selling everything takes the whole remaining cost (no rounding left behind)", () => {
    const f = seeded();
    const p = sellHolding(f, { date: "2031-03-10", account: "tikop", qty: 4, proceeds: 33_000_000, to_account: "bank", gain_category: "salary" });
    const t = L(apply(f, p.files)).transactions.find((x) => x.note?.startsWith("Sell"))!;
    expect(t.lines[0]).toMatchObject({ qty: -4, amount: -35_000_000 });
    expect(t.lines[2]).toEqual({ category: "salary", amount: 2_000_000 }); // loss: negative income
    expect(holdingRows(L(apply(f, p.files)), "2031-03-10")).toEqual([]);
  });

  it("refuses selling more than is held, or a wrong account", () => {
    const f = seeded();
    expect(() => sellHolding(f, { date: "2031-03-10", account: "tikop", qty: 5, proceeds: 1, to_account: "bank" })).toThrow(ActionError);
    expect(() => sellHolding(f, { date: "2031-03-10", account: "bank", qty: 1, proceeds: 1, to_account: "bank" })).toThrow(/not a holding/);
    expect(() => sellHolding(f, { date: "2031-01-02", account: "tikop", qty: 1, proceeds: 1, to_account: "bank" })).toThrow(/only 0/);
  });

  it("moving gold from digital to physical carries qty and cost, no cash, no gain", () => {
    const f = seeded();
    const p = moveHolding(f, { date: "2031-03-10", account: "tikop", to_account: "physical", qty: 1 });
    const rows = holdingRows(L(apply(f, p.files)), "2031-03-10");
    expect(rows.find((r) => r.account === "physical")).toMatchObject({ qty: 1, cost: 8_750_000 });
    expect(rows.find((r) => r.account === "tikop")).toMatchObject({ qty: 3, cost: 26_250_000 });
    expect(p.files["data/categories.yaml"]).toBeUndefined();
    expect(() => moveHolding(f, { date: "2031-03-10", account: "tikop", to_account: "silver", qty: 1 })).toThrow(/same asset/);
  });

  it("silver is a holdings type", () => {
    let f = seeded();
    f = buy(f, "2031-03-01", "silver", "SILVER_G", 100, 1_200_000);
    expect(holdingRows(L(f), "2031-03-02").some((r) => r.account === "silver" && r.unit === "gram")).toBe(true);
  });
});
