/* 프로브17 — 실제 마우스: 이미지 핸들 + 셀 드래그 선택 컨텍스트 */
import puppeteer from "puppeteer-core";
const BASE = "http://127.0.0.1:9088";
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ["--no-sandbox", "--lang=ko-KR"],
  defaultViewport: { width: 1440, height: 900 },
});
const page = await browser.newPage();
page.on("dialog", (d) => d.accept());
await page.goto(BASE + "/login", { waitUntil: "domcontentloaded" });
await page.$eval("input[name=username]", (i) => { i.value = "admin"; });
await page.$eval("input[name=password]", (i) => { i.value = "admin123"; });
await Promise.all([
  page.waitForNavigation({ waitUntil: "domcontentloaded" }),
  page.click(".login-card button[type=submit]"),
]);
await page.goto(BASE + "/pages/2/edit", { waitUntil: "domcontentloaded" });
await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
const frame = page.frames().find((f) => f.url() !== "about:blank" || f.name());
const edBox = await (await page.$(".tox-edit-area__iframe")).boundingBox();

/* 이미지 클릭 */
const ib = await page.evaluate(() => {
  const ed = tinymce.get("body");
  const n = ed.dom.select("img", ed.getBody())[0];
  if (!n) return null;
  const r = n.getBoundingClientRect();
  const ir = ed.getDoc().documentElement.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
});
await page.mouse.click(edBox.x + ib.x, edBox.y + ib.y);
await new Promise((r) => setTimeout(r, 700));
const h1 = await page.evaluate(() => {
  const ed = tinymce.get("body");
  const doc = ed.getDoc();
  const inDoc = [...doc.querySelectorAll("*")].map((e) => String(e.className)).filter((c) => /handle|resize/.test(c));
  const inHost = [...document.querySelectorAll("*")].map((e) => String(e.className)).filter((c) => /handle|resize/.test(c));
  return { inDoc: [...new Set(inDoc)].slice(0, 8), inHost: [...new Set(inHost)].slice(0, 8) };
});
console.log("handles:", JSON.stringify(h1));
await page.screenshot({ path: "data/shots/probe17-img.png" });

/* 셀 드래그 선택 */
const cells = await page.evaluate(() => {
  const ed = tinymce.get("body");
  const tds = ed.dom.select("table td", ed.getBody());
  const g = (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  return { a: g(tds[0]), b: g(tds[1] || tds[0]) };
});
await page.mouse.move(edBox.x + cells.a.x, edBox.y + cells.a.y);
await page.mouse.down();
await page.mouse.move(edBox.x + cells.b.x, edBox.y + cells.b.y, { steps: 8 });
await page.mouse.up();
await new Promise((r) => setTimeout(r, 800));
const ctx = await page.evaluate(() => {
  const titles = [...document.querySelectorAll(".tox-tinymce-aux .tox-tbtn")].map((b) =>
    (b.title || b.getAttribute("aria-label") || "?").slice(0, 14));
  const ed = tinymce.get("body");
  const sel = ed.selection;
  return { titles, aux: !!document.querySelector(".tox-tinymce-aux .tox-toolbar") };
});
console.log("ctx:", JSON.stringify(ctx));
await page.screenshot({ path: "data/shots/probe17-merge.png" });
await browser.close();
