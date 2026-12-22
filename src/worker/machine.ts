import type { Env, Props } from "./env.js";

/**
 * A key for a program that calls /mcp without a person signing in (a hub of the owner's own).
 * Optional: the secret MACHINE_KEYS is JSON of name to { "sha256": "<hex of the key>", "scopes": ["ledger"] }.
 * Only the hash is stored. Without the secret nothing changes.
 */
async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares without stopping at the first difference. */
function same(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return diff === 0;
}

/**
 * Who a bearer token belongs to, or null (then the sign-in decides). The machine sees the owner's
 * dashboard and money pool (the first allowed login), and its writes are recorded under its own name.
 */
export async function machineProps(env: Env, authorization: string | null): Promise<Props | null> {
  if (!env.MACHINE_KEYS || !authorization) return null;
  const token = /^Bearer +(\S+) *$/i.exec(authorization)?.[1];
  const login = env.ALLOWED_LOGINS.split(",")[0]?.trim();
  if (!token || !login) return null;
  let entries: [string, { sha256?: unknown; scopes?: unknown }][];
  try {
    entries = Object.entries(JSON.parse(env.MACHINE_KEYS));
  } catch {
    return null;
  }
  const hash = await sha256Hex(token);
  let found: Props | null = null;
  for (const [name, e] of entries) {
    if (typeof e?.sha256 !== "string" || !Array.isArray(e.scopes) || !e.scopes.includes("ledger")) continue;
    if (same(hash, e.sha256.toLowerCase()) && /^[a-z0-9-]+$/.test(name)) {
      found = { login, machine: name, client: name[0]!.toUpperCase() + name.slice(1) };
    }
  }
  return found;
}
