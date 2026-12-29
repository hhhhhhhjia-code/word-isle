// Run with Node.js and Playwright WebKit. Local routing keeps this test offline.
const { webkit } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

async function smoke(browser, width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: width < 600,
    hasTouch: width < 600,
    reducedMotion: "reduce",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "localhost") return route.abort();
    const name = path.basename(
      url.pathname.endsWith("/") ? "index.html" : url.pathname,
    );
    return route.fulfill({ path: path.join(__dirname, name) });
  });
  await page.goto("http://localhost/word-isle/");
  const click = (a) =>
    page
      .locator('[data-a="' + a + '"]')
      .first()
      .click();
  const run = (f) => page.evaluate(f);
  await page.waitForSelector(".introduction");
  await run(() => document.fonts.ready);
  assert.equal(await page.innerText(".term"), "beyond");
  assert.equal(await page.innerText(".definition"), "超过");
  assert.ok(await run(() => document.body.scrollWidth <= innerWidth));
  const counts = await run(() => BOOKS.map((b) => b.words.length));
  assert.deepEqual(counts, [5591, 7514, 6350, 12575, 6543, 398, 344, 540, 605]);
  assert.equal(
    await run(
      () =>
        new Set(
          BOOKS.filter((b) => b.lang === "en").flatMap((b) =>
            b.words.map((w) => w[0].toLowerCase()),
          ),
        ).size,
    ),
    14637,
  );
  if (process.env.SCREENSHOTS && width === 1280)
    await page.screenshot({ path: path.join(__dirname, "preview.png") });
  for (let i = 0; i < 5; i++) await click("learnnext");
  assert.equal(await page.innerText(".term"), "beyond");
  assert.equal(await run(() => Object.keys(recs).length), 0);
  for (let i = 0; i < 5; i++) {
    await click("reveal");
    await click("rate|" + (i ? 3 : 1));
  }
  assert.equal(await run(() => round().intro), true);
  assert.deepEqual(await run(() => pool("wrong")), ["cet4-outline:0"]);
  await click("mode|1");
  const target = await run(() => clean(word()[0]));
  if (width < 600) {
    assert.equal(await page.locator(".keys").count(), 0);
    assert.equal(await run(() => document.activeElement.id), "spelling");
    await page.fill("#spelling", target);
    await page.press("#spelling", "Enter");
  } else {
    for (const c of target) await click("key|" + c);
    await click("check");
  }
  assert.equal(await run(() => result), true);
  await click("rate|3");
  await click("star|cet4-outline:6");
  await page.reload();
  await page.waitForSelector(".card");
  assert.equal(await run(() => pool("fav").length), 1);
  await click("lang");
  await click("switch|es");
  assert.equal(await page.innerText(".term"), "hola");
  await click("mode|3");
  assert.equal(await page.locator(".choices button").count(), 4);
  await click("lang");
  await click("switch|en");
  await page.waitForSelector(".typed");
  await click("nav|library");
  await click("upload");
  await page.locator("#file").setInputFiles(path.join(__dirname, "sample.csv"));
  await page.waitForFunction(() =>
    document.querySelector("#preview").textContent.includes("可导入 5 条"),
  );
  await click("import");
  assert.equal(await page.locator(".entry").count(), 5);
  const backup = await run(() =>
    JSON.stringify({ app: "wordisle1", extras, recs }),
  );
  await run(() => {
    recs["cet4-outline:0"].cards.flash0.dueAt = new Date(Date.now() - 10);
    start("due");
  });
  await click("reveal");
  await click("rate|3");
  assert.equal(await run(() => pool("due").length), 0);
  await click("settings");
  await page
    .locator("#restore")
    .setInputFiles({
      name: "test.json",
      mimeType: "application/json",
      buffer: Buffer.from(backup),
    });
  await page.waitForSelector(".library");
  assert.equal(await run(() => extras.length), 1);
  assert.deepEqual(await run(() => pool("wrong")), []);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(width + " × " + height + " passed");
}
(async () => {
  const browser = await webkit.launch();
  try {
    for (const size of [
      [1280, 800],
      [390, 844],
      [393, 852],
      [375, 667],
    ])
      await smoke(browser, ...size);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
