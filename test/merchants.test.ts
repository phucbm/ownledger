import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addTransaction, batch, checkFiles, editTransaction, merchantOf, topMerchants, type FileMap } from "../src/engine/index.js";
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
