import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/worker/env.js";
import worker from "../src/worker/index.js";
import { machineProps } from "../src/worker/machine.js";

const KEY = "a-long-random-key-for-the-test";
const keys = (scopes: string[]) => JSON.stringify({ hub: { sha256: createHash("sha256").update(KEY).digest("hex"), scopes } });

const env = (over: Partial<Env> = {}) =>
  ({
    PUBLIC_URL: "https://money.example.com",
    DATA_REPO: "someone/data",
    ALLOWED_LOGINS: "owner-login, other",
    OAUTH_KV: { get: async () => null, put: async () => {}, delete: async () => {}, list: async () => ({ keys: [], list_complete: true }) },
    ...over,
  }) as unknown as Env;

async function send(e: Env, token: string | null) {
  const res = await worker.fetch(
    new Request("https://money.example.com/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    }),
    e,
    { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext,
  );
  return { status: res.status, text: await res.text() };
}

describe("keys for programs", () => {
  it("lets the right key in", async () => {
    const res = await send(env({ MACHINE_KEYS: keys(["ledger"]) }), KEY);
    expect(res.status).toBe(200);
    expect(res.text).toContain('"apply"');
  });

  it("answers 401 for a wrong key, no key, no secret or a key without the scope", async () => {
    expect((await send(env({ MACHINE_KEYS: keys(["ledger"]) }), "wrong")).status).toBe(401);
    expect((await send(env({ MACHINE_KEYS: keys(["ledger"]) }), null)).status).toBe(401);
    expect((await send(env(), KEY)).status).toBe(401);
    expect((await send(env({ MACHINE_KEYS: keys([]) }), KEY)).status).toBe(401);
    expect((await send(env({ MACHINE_KEYS: "not json" }), KEY)).status).toBe(401);
  });

  it("is never a person: its writes are recorded under its own name", async () => {
    const props = await machineProps(env({ MACHINE_KEYS: keys(["ledger"]) }), `Bearer ${KEY}`);
    expect(props).toEqual({ login: "owner-login", machine: "hub", client: "Hub" });
  });
});
