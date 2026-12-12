import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addTransaction, batch, checkFiles, editTransaction, merchantOf, queryTransactions, report, topMerchants, type FileMap } from "../src/engine/index.js";
import { readDataDir } from "../src/node/files.js";

const demo = readDataDir(join(import.meta.dirname, "..", "fixtures", "demo"));
const withFile = (files: FileMap, out: FileMap) => ({ ...files, ...out });
const L = (files: FileMap) => checkFiles(files).ledger;

const add = (files: FileMap, merchant: string | undefined, note: string) => withFile(files, addTransaction(files, { date: "2026-11-18", kind: "expense", amount: 100000, account: "card-visa", category: "food/eating-out", note, ...(merchant !== undefined ? { merchant } : {}) }).files);

describe("merchant field", () => {
  it("is optional: old transactions read as before, with no merchant", () => {
    const l = L(demo);
    expect(l.transactions.every((t) => t.merchant === undefined)).toBe(true);
    expect(merchantOf(l, l.transactions[0]!)).toBeNull();
  });

  it("add keeps the owner's words trimmed; edit changes and clears it; batch carries it", () => {
    let f = add(demo, "  Shopee  ", "order");
    let l = L(f);
    const t = l.transactions.find((x) => x.note === "order")!;
    expect(t.merchant).toBe("Shopee");
    f = withFile(f, editTransaction(f, t.id, { merchant: "Lazada" }).files);
    expect(L(f).transactions.find((x) => x.id === t.id)!.merchant).toBe("Lazada");
    f = withFile(f, editTransaction(f, t.id, { merchant: "" }).files);
    expect("merchant" in L(f).transactions.find((x) => x.id === t.id)!).toBe(false);
    const b = batch(demo, [{ op: "add", date: "2026-11-19", kind: "expense", amount: 5000, account: "cash", category: "food", merchant: "Kingfood", note: "b" }]);
    expect(L(withFile(demo, b.files)).transactions.find((x) => x.note === "b")!.merchant).toBe("Kingfood");
  });

  it("merchants.yaml folds aliases and accents; unknown names stay as written; the file is optional", () => {
    let f = add(demo, "kingfoodmart", "a");
    f = add(f, "KING FOOD", "b");
    f = add(f, "Cửa hàng Bà Tư", "c");
    f = { ...f, "data/merchants.yaml": '- { name: Kingfood, aliases: [kingfoodmart, "king food"] }\n' };
    const l = L(f);
    const by = (n: string) => merchantOf(l, l.transactions.find((x) => x.note === n)!);
    expect(by("a")).toBe("Kingfood");
    expect(by("b")).toBe("Kingfood");
    expect(by("c")).toBe("Cửa hàng Bà Tư");
    expect(topMerchants(l)[0]).toEqual({ name: "Kingfood", count: 2 });
    expect(checkFiles(f).ok).toBe(true);
  });

  it("check warns on a duplicate alias, never errors", () => {
    const f = { ...demo, "data/merchants.yaml": "- { name: A, aliases: [shop] }\n- { name: B, aliases: [SHOP] }\n" };
    const r = checkFiles(f);
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => /also used by A/.test(w.message))).toBe(true);
  });

  it("the search text finds a merchant", async () => {
    const { queryTransactions } = await import("../src/engine/index.js");
    const f = add(demo, "Zzmerch", "plain");
    expect(queryTransactions(L(f), { text: "zzmerch" }).total).toBe(1);
  });
});

describe("spend by merchant", () => {
  const mk = () => {
    let f: FileMap = { ...demo, "data/merchants.yaml": '- { name: Kingfood, aliases: [kingfoodmart] }\n' };
    const put = (date: string, amount: number, merchant: string | undefined, note: string) => {
      f = withFile(f, addTransaction(f, { date, kind: "expense", amount, account: "cash", category: "food", note, ...(merchant ? { merchant } : {}) }).files);
    };
    put("2031-03-02", 100000, "Kingfood", "k1");
    put("2031-03-09", 50000, "kingfoodmart", "k2");
    put("2031-03-10", 70000, "Shopee", "s1");
    put("2031-03-11", 30000, undefined, "n1");
    put("2031-04-01", 20000, "Kingfood", "k3");
    return L(f);
  };

  it("groups by merchant (aliases folded) and shows the no-merchant total", () => {
    const r = report(mk(), "2031-03", { by: "merchant", kind: "expense", compare: false });
    const row = (k: string) => r.rows.find((x) => x.key === k);
    expect(row("kingfood")).toMatchObject({ name: "Kingfood", expense: 150000, count: 2 });
    expect(row("shopee")).toMatchObject({ expense: 70000, count: 1 });
    expect(row("(none)")).toMatchObject({ name: "(no merchant)", expense: 30000 });
    expect(r.expense).toBe(250000);
  });

  it("merchant filter: one merchant by month, and in the transactions search", () => {
    const l = mk();
    const r = report(l, { from: "2031-03-01", to: "2031-04-30" }, { by: "month", kind: "expense", merchant: "KINGFOOD", compare: false });
    expect(r.rows.map((x) => [x.key, x.expense]).sort()).toEqual([["2031-03", 150000], ["2031-04", 20000]]);
    expect(queryTransactions(l, { merchant: "kingfoodmart" }).total).toBe(3);
    expect(queryTransactions(l, { merchant: "nope" }).total).toBe(0);
  });
});
