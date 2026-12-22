import { parse as parseYaml } from "yaml";
import { fold } from "./reports.js";
import type { FileMap } from "./load.js";
import type { ISODate, Issue, Ledger, Transaction } from "./types.js";

/** data/merchants.yaml (optional): `- { name: Kingfood, aliases: [kingfoodmart, "king food"] }` */
export const MERCHANTS_FILE = "data/merchants.yaml";

export interface MerchantDef {
  name: string;
  aliases?: string[];
}

/** Reads the optional merchants file. A missing file is fine; bad shapes become issues (check adds the rest). */
export function parseMerchants(files: FileMap, issues: Issue[]): MerchantDef[] {
  const text = files[MERCHANTS_FILE];
  if (text === undefined) return [];
  let v: unknown;
  try {
    v = parseYaml(text);
  } catch (e) {
    issues.push({ level: "error", file: MERCHANTS_FILE, message: `YAML parse error: ${(e as Error).message.split("\n")[0]}` });
    return [];
  }
  if (v == null) return [];
  if (!Array.isArray(v)) {
    issues.push({ level: "error", file: MERCHANTS_FILE, message: "expected a list" });
    return [];
  }
  const out: MerchantDef[] = [];
  v.forEach((m, i) => {
    if (!m || typeof m !== "object" || typeof (m as MerchantDef).name !== "string" || !(m as MerchantDef).name.trim()) {
      issues.push({ level: "error", file: MERCHANTS_FILE, where: `#${i + 1}`, message: "merchant without a name" });
      return;
    }
    const al = (m as MerchantDef).aliases;
    out.push({ name: (m as MerchantDef).name.trim(), ...(Array.isArray(al) ? { aliases: al.filter((x): x is string => typeof x === "string") } : {}) });
  });
  return out;
}

/** Duplicate names or aliases across merchants (accents and case ignored). */
export function checkMerchants(l: Ledger): Issue[] {
  const out: Issue[] = [];
  const seen = new Map<string, string>();
  for (const m of l.merchants ?? []) {
    for (const w of [m.name, ...(m.aliases ?? [])]) {
      const k = fold(w).replace(/\s+/g, " ").trim();
      const owner = seen.get(k);
      if (owner !== undefined && owner !== m.name) out.push({ level: "warning", file: MERCHANTS_FILE, where: m.name, message: `"${w}" is also used by ${owner}; the first one wins` });
      else if (owner === undefined) seen.set(k, m.name);
    }
  }
  return out;
}

const norm = (s: string) => fold(s).replace(/\s+/g, " ").trim();
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

const indexes = new WeakMap<Ledger, Map<string, string>>();
function indexOf(l: Ledger): Map<string, string> {
  let ix = indexes.get(l);
  if (!ix) {
    ix = new Map();
    for (const m of l.merchants ?? []) for (const w of [m.name, ...(m.aliases ?? [])]) if (!ix.has(norm(w))) ix.set(norm(w), m.name);
    indexes.set(l, ix);
  }
  return ix;
}

/** The merchant's display name: the owner's alias list maps to one name; an unknown name is kept as written (trimmed). null: none. */
export function merchantOf(l: Ledger, t: Transaction): string | null {
  const raw = typeof t.merchant === "string" ? clean(t.merchant) : "";
  if (!raw) return null;
  return indexOf(l).get(norm(raw)) ?? raw;
}

/** Same merchant, whatever the spelling: the key to group and filter by. */
export const merchantKey = (name: string): string => norm(name);

/** The owner's most used merchants (by number of transactions), for the connector to reuse the same spelling. */
export function topMerchants(l: Ledger, n = 20): { name: string; count: number }[] {
  const by = new Map<string, { name: string; count: number }>();
  for (const t of l.transactions) {
    if (t.void) continue;
    const m = merchantOf(l, t);
    if (!m) continue;
    const k = merchantKey(m);
    const r = by.get(k) ?? { name: m, count: 0 };
    r.count++;
    by.set(k, r);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, n);
}

export const MCC_RE = /^\d{4}$/;
/** The transaction's merchant category code, when it has a valid one. */
export const mccOf = (t: Transaction): string | null => (typeof t.mcc === "string" && MCC_RE.test(t.mcc) ? t.mcc : null);

export interface SeenMcc {
  mcc: string;
  date: ISODate;
  /** the account it was paid from (the same shop can post another code on another card) */
  account: string | null;
  category: string | null;
}

/**
 * The code last recorded at a merchant up to a date: the last one in the same category when there is one (one app can post
 * rides and groceries under different codes), else the last one at all. `others`: different codes seen there, latest first.
 */
export function lastMcc(l: Ledger, merchant: string, date: ISODate, category?: string): (SeenMcc & { others: SeenMcc[] }) | null {
  const seen: SeenMcc[] = [];
  for (let i = l.transactions.length - 1; i >= 0; i--) {
    const t = l.transactions[i]!;
    const mcc = t.void || t.date > date ? null : mccOf(t);
    if (!mcc) continue;
    const m = merchantOf(l, t);
    if (!m || !sameMerchant(l, m, merchant)) continue;
    seen.push({ mcc, date: t.date, account: t.lines.find((x) => x.account)?.account ?? null, category: t.lines.find((x) => x.category)?.category ?? null });
  }
  const pick = (category ? seen.find((x) => x.category === category) : undefined) ?? seen[0];
  if (!pick) return null;
  const others = seen.filter((x, i) => x.mcc !== pick.mcc && seen.findIndex((y) => y.mcc === x.mcc) === i);
  return { ...pick, others };
}

/** Is `a` the same merchant as `b`? Both are mapped through the owner's aliases first. */
export function sameMerchant(l: Ledger, a: string, b: string): boolean {
  const ix = indexOf(l);
  const name = (x: string) => ix.get(norm(x)) ?? clean(x);
  return merchantKey(name(a)) === merchantKey(name(b));
}
