import type { QueryClient } from "@tanstack/react-query";

/**
 * The last `me` and Home answers are kept in localStorage so the dashboard shows at once on the next open
 * (stale-while-revalidate): they are loaded as already-stale data, so the app refreshes them right away.
 * Only these two queries are kept. Cleared on sign-out and on a 401.
 */
const KEY = "ownledger.last.v1";
const KEPT = ["me", "home"] as const;
type Kept = (typeof KEPT)[number];
type Saved = { login: string; at: number; sha: string; q: Partial<Record<Kept, unknown>> };

const read = (): Saved | null => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    return s && typeof s.login === "string" && s.q && typeof s.q === "object" ? s : null;
  } catch {
    return null;
  }
};

export function clearLast() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Put the saved answers into the query cache (as stale: updatedAt 0) and keep saving fresh ones. */
export function persistQueries(client: QueryClient) {
  const saved = read();
  if (saved) for (const k of KEPT) if (saved.q[k] !== undefined) client.setQueryData([k], saved.q[k], { updatedAt: 0 });

  client.getQueryCache().subscribe((ev) => {
    if (ev.type !== "updated" || ev.action.type !== "success") return;
    const key = ev.query.queryKey;
    if (key.length !== 1 || !KEPT.includes(key[0] as Kept)) return;
    const data = ev.query.state.data as { login?: string; commit?: string } | undefined;
    const prev = read();
    try {
      if (key[0] === "me") {
        if (!data?.login) return;
        // another person on this browser: drop the other one's Home
        const same = prev?.login === data.login;
        localStorage.setItem(KEY, JSON.stringify({ login: data.login, at: Date.now(), sha: data.commit ?? "", q: { ...(same ? prev!.q : {}), me: data } } satisfies Saved));
      } else if (prev) {
        localStorage.setItem(KEY, JSON.stringify({ ...prev, at: Date.now(), q: { ...prev.q, home: ev.query.state.data } }));
      }
    } catch {
      /* quota or storage off: the app just opens the slow way */
    }
  });
}
