/* 프로브16 — 이미지 리사이즈 핸들 + 테이블 병합 컨텍스트 버튼 */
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

/* 이미지 선택 → 핸들 */
const img = await page.evaluate(() => {
  const ed = tinymce.get("body");
  const node = ed.dom.select("img", ed.getBody())[0];
  if (!node) return null;
  const rng = ed.dom.createRng();
  rng.selectNode(node);
  ed.selection.setRng(rng);
  return true;
});
await new Promise((r) => setTimeout(r, 600));
const handles = await page.evaluate(() => {
  const ed = tinymce.get("body");
  const doc = ed.getDoc();
  const els = [...doc.querySelectorAll("*")].map((e) => e.className).filter((c) =>
    /handle|resize|selected|mce-/.test(String(c)));
  return { imgOk: true, els: [...new Set(els)].slice(0, 12) };
});
console.log("image:", JSON.stringify(handles));
await page.screenshot({ path: "data/shots/probe16-img.png" });

/* 두 셀 선택 → 컨텍스트 툴바 */
await page.evaluate(() => {
  const ed = tinymce.get("body");
  const tds = ed.dom.select("table td", ed.getBody());
  const a = tds[0], b = tds[1];
  if (!a || !b) return;
  const rng = ed.dom.createRng();
  rng.setStart(a, 0);
  rng.setEnd(b, b.textContent.length + 1);
  ed.selection.setRng(rng);
});
await new Promise((r) => setTimeout(r, 700));
const ctx = await page.evaluate(() => {
  const aux = document.querySelector(".tox-tinymce-aux");
  const bars = [...document.querySelectorAll(".tox-tinymce-aux .tox-toolbar, .tox-tinymce-aux .tox-toolbar__group")]
    .map((b) => b.closest(".tox-tinymce-aux") ? b : b);
  const titles = [...document.querySelectorAll(".tox-tinymce-aux .tox-tbtn")].map((b) =>
    (b.title || b.getAttribute("aria-label") || "?").slice(0, 16));
  return { titles, auxCls: aux ? aux.className.slice(0, 60) : null };
});
console.log("context:", JSON.stringify(ctx));
await page.screenshot({ path: "data/shots/probe16-merge.png" });
await browser.close();
