import { webkit } from "playwright";
import worker from "./backup-worker.mjs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
let version = 0,
  forceConflict = false,
  conflicts = 0;
const map = new Map();
const env = {
  BUCKET: {
    async list({ prefix }) {
      return {
        objects: Array.from(map.values()).filter((x) =>
          x.key.startsWith(prefix),
        ),
      };
    },
    async get(key) {
      return map.get(key);
    },
    async put(key, body, { customMetadata, onlyIf }) {
      if (
        onlyIf &&
        (forceConflict ||
          (onlyIf.etagMatches
            ? onlyIf.etagMatches !== map.get(key)?.etag
            : map.has(key)))
      ) {
        forceConflict = false;
        conflicts++;
        return null;
      }
      const obj = {
        key,
        body,
        etag: String(++version),
        customMetadata,
        uploaded: new Date(),
        size: body.length,
        text: async () => body,
      };
      map.set(key, obj);
      return obj;
    },
    async delete(key) {
      for (const k of [key].flat()) map.delete(k);
    },
  },
};
const browser = await webkit.launch();
const errors = [];
async function instance(user, mobile = false) {
  const ctx = await browser.newContext({
    serviceWorkers: "block",
    viewport: mobile
      ? { width: 393, height: 852 }
      : { width: 1100, height: 800 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => errors.push(e.message));
  await ctx.route("**/*", async (r) => {
    const req = r.request(),
      url = new URL(req.url());
    if (url.origin === "https://hhhhhhhjia-code.github.io") {
      const name = url.pathname.split("/").pop() || "index.html";
      return r.fulfill({
        path: fileURLToPath(new URL("./" + name, import.meta.url)),
      });
    }
    assert.equal(
      url.origin,
      "https://word-isle-backup.prettyblimp17.chatgpt.site",
    );
    const res = await worker.fetch(
      new Request(req.url(), {
        method: req.method(),
        headers: { ...req.headers(), "oai-authenticated-user-id": user },
        body: req.postData() || undefined,
      }),
      env,
    );
    if (!res.ok) console.log(req.url(), res.status);
    await r.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: Buffer.from(await res.arrayBuffer()),
    });
  });
  await p.goto("https://hhhhhhhjia-code.github.io/word-isle/");
  await p.waitForSelector(".card");
  await p.waitForFunction(() => live.ready && !live.busy);
  await p.evaluate(() => act("cloud"));
  const popup = ctx.waitForEvent("page", { timeout: 6000 });
  await p.click('[data-a="cloud-connect"]');
  const m = await popup;
  m.setDefaultTimeout(6000);
  m.on("pageerror", (e) => errors.push(e.message));
  await m.waitForSelector("#sync");
  assert(!(await p.evaluate(() => activeSync)));
  await m.click("#sync");
  await p.waitForFunction(() => activeSync && !live.busy);
  await p.evaluate(() => document.querySelector("dialog").close());
  return p;
}
const update = async (p) => {
  await p.waitForFunction(() => !live.busy);
  await p.evaluate(() => syncNow(true));
  await p.waitForFunction(() => !live.busy);
  const msg = await p.evaluate(() => live.status);
  assert(!msg.includes("未完成"), msg);
};
const progress = (p) =>
  p.evaluate(() => ({
    learned: backupCounts().learned,
    fav: backupCounts().favorites,
    word: current(),
    i: round().i,
    reps: Object.values(recs).reduce(
      (sum, r) =>
        sum +
        Object.entries(r.cards || {}).reduce(
          (n, [sk, c]) => n + answerTotal(r, sk, c),
          0,
        ),
      0,
    ),
  }));
try {
  const a = await instance("owner", true),
    b = await instance("owner");
  await a.evaluate(() => {
    act("learnnext");
    act("learnnext");
  });
  await update(a);
  await update(b);
  assert.equal((await progress(b)).i, 2);
  await a.evaluate(() => {
    act("mode|0");
    act("reveal");
    act("rate|3");
    act("star|" + current());
  });
  await update(a);
  await update(b);
  assert.deepEqual(await progress(b), await progress(a));
  console.log("intro + review to second client", await progress(b));
  await b.evaluate(() => {
    act("nav|stats");
  });
  assert.equal(await b.locator(".metrics strong").nth(2).innerText(), "1");
  await b.evaluate(() => act("nav|study"));
  await Promise.all(
    [a, b].map((p) =>
      p.evaluate(() => {
        act("reveal");
        act("rate|3");
      }),
    ),
  );
  forceConflict = true;
  await Promise.all([update(a), update(b)]);
  await update(a);
  await update(b);
  assert.deepEqual(await progress(a), await progress(b));
  assert.equal((await progress(b)).reps, 3);
  console.log("parallel same card", await progress(b), "retries", conflicts);
  const v = version;
  for (let i = 0; i < 3; i++) {
    await update(a);
    await update(b);
  }
  assert.equal(v, version);

  const other = await instance("other");
  assert.equal((await progress(other)).learned, 0);
  await other.evaluate(() => stopSync());
  await other.evaluate(() => {
    act("mode|0");
    act("reveal");
    act("rate|3");
  });
  await other.evaluate(() => syncNow(true));
  assert.equal(v, version);
  assert.deepEqual(errors, []);
  console.log("Account isolation and pause passed");
} finally {
  await browser.close();
}
