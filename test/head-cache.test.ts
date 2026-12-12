import { beforeEach, describe, expect, it } from "vitest";
import { resetHeadCache, withHeadCache, type DataSource } from "../src/worker/store.js";

function fake(label: string) {
  const calls = { head: 0, commit: 0 };
  let sha = "aaa";
  const src: DataSource = {
    label,
    head: async () => {
      calls.head++;
      return sha;
    },
    files: async () => ({}),
    blob: async () => null,
    commit: async () => {
      calls.commit++;
      sha = "bbb";
      return "bbb";
    },
  };
  return { src, calls, move: (s: string) => (sha = s) };
}

describe("branch head cache", () => {
  beforeEach(() => resetHeadCache());

  it("a burst of calls costs one head lookup", async () => {
    const f = fake("t1");
    let t = 1000;
    const c = withHeadCache(f.src, 5000, () => t);
    const shas = await Promise.all([c.head(), c.head(), c.head()]);
    expect(shas).toEqual(["aaa", "aaa", "aaa"]);
    t += 4000;
    await c.head();
    expect(f.calls.head).toBe(1);
  });

  it("asks again after the time is up, and sees the new head", async () => {
    const f = fake("t2");
    let t = 1000;
    const c = withHeadCache(f.src, 5000, () => t);
    expect(await c.head()).toBe("aaa");
    f.move("ccc");
    t += 5001;
    expect(await c.head()).toBe("ccc");
    expect(f.calls.head).toBe(2);
  });

  it("a commit made here resets the remembered head to the new commit", async () => {
    const f = fake("t3");
    const c = withHeadCache(f.src, 5000, () => 1000);
    expect(await c.head()).toBe("aaa");
    await c.commit("aaa", [], "x");
    expect(await c.head()).toBe("bbb");
    expect(f.calls.head).toBe(1);
  });

  it("freshHead always asks the source", async () => {
    const f = fake("t4");
    const c = withHeadCache(f.src, 5000, () => 1000);
    await c.head();
    f.move("ddd");
    expect(await c.freshHead!()).toBe("ddd");
    expect(await c.head()).toBe("ddd");
    expect(f.calls.head).toBe(2);
  });

  it("a failed lookup is not remembered", async () => {
    const f = fake("t5");
    let fail = true;
    const src: DataSource = { ...f.src, head: async () => (fail ? Promise.reject(new Error("boom")) : "eee") };
    const c = withHeadCache(src, 5000, () => 1000);
    await expect(c.head()).rejects.toThrow("boom");
    fail = false;
    expect(await c.head()).toBe("eee");
  });
});
