/* ── 브라우저 검증 — puppeteer-core + 설치된 Chrome ──
   실행: node verify.mjs  (환경: WIKI_URL, CHROME_PATH)
   스크린샷: data/shots/*.png, 결과: PASS/FAIL 로그 + exit code */
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.WIKI_URL || "http://127.0.0.1:9088";
const CHROME =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const SHOTS = path.resolve("data/shots");
const TMP = path.resolve("data/tmp");
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });

const results = [];
let failures = 0;
function check(name, cond, extra = "") {
  results.push({ name, ok: !!cond, extra });
  if (!cond) failures++;
  console.log(`${cond ? "PASS" : "FAIL"} · ${name}${extra ? " · " + extra : ""}`);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--disable-gpu", "--lang=ko-KR", "--autoplay-policy=no-user-gesture-required"],
  defaultViewport: { width: 1440, height: 900 },
});
const page = await browser.newPage();
page.setDefaultTimeout(9000);
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));
page.on("dialog", (d) => d.accept());

const shot = (n) => page.screenshot({ path: path.join(SHOTS, n + ".png") });
const goto = (p) => page.goto(BASE + p, { waitUntil: "domcontentloaded" });
const bodyText = () => page.evaluate(() => document.body.innerText);
const bodyHtml = () => page.evaluate(() => document.body.innerHTML);
async function setVal(sel, val) {
  /* 키보드 입력이 새는 경우가 있어 쓰고 검증, 틀리면 값 세팅 */
  await page.focus(sel);
  await page.keyboard.type(val);
  const got = await page.$eval(sel, (i) => i.value);
  if (got !== val) {
    await page.$eval(sel, (i, v) => {
      i.value = v;
      i.dispatchEvent(new Event("input", { bubbles: true }));
    }, val);
  }
}

async function clickNav(sel) {
  /* 클릭이 레이아웃 시프트(플래시 페이드 등)로 새는 경우가 있어 재시도 + requestSubmit 폴백 */
  let nav = page
    .waitForNavigation({ waitUntil: "domcontentloaded", timeout: 6000 })
    .catch(() => null);
  await page.click(sel).catch(() => {});
  let r = await nav;
  if (!r) {
    nav = page
      .waitForNavigation({ waitUntil: "domcontentloaded", timeout: 6000 })
      .catch(() => null);
    await page.$eval(sel, (b) => {
      if (b.form && b.type === "submit") b.form.requestSubmit();
      else b.click();
    });
    r = await nav;
    if (!r) throw new Error("navigation timeout: " + sel);
  }
}
async function loginAs(u, pw) {
  await goto("/logout");
  await page.waitForSelector(".login-card");
  for (const [sel, val] of [
    ["input[name=username]", u],
    ["input[name=password]", pw],
  ]) {
    /* 키보드가 새는 경우가 있어 값 세팅이 확실함 */
    await page.$eval(sel, (i, v) => {
      i.value = v;
      i.dispatchEvent(new Event("input", { bubbles: true }));
    }, val);
  }
  await clickNav(".login-card button[type=submit]");
}
const csrfOf = () =>
  page.evaluate(() => document.querySelector('meta[name="csrf-token"]').content);

try {
  /* ── 1. 로그인 페이지 ── */
  await goto("/login");
  check("로그인 페이지 렌더", (await bodyText()).includes("데모 계정"));
  check("로그인 카드 존재", !!(await page.$(".login-card")));
  await shot("01-login");

  /* ── 2. 관리자 로그인 → 대시보드 ── */
  await loginAs("admin", "admin123");
  let txt = await bodyText();
  check("대시보드 — 김관리자", txt.includes("김관리자"));
  check("대시보드 — 스페이스 카드", txt.includes("개발 노트") && txt.includes("팀 위키"));
  check("대시보드 — 최근 활동", txt.includes("최근 활동"));
  check("사이드바", txt.includes("대시보드") && txt.includes("사용자 관리"));
  check("톱바 — 토글/스위처/만들기",
    !!(await page.$("[data-side-toggle]")) && !!(await page.$(".space-switcher")) && !!(await page.$(".topbar-create")));
  await page.click("[data-side-toggle]");
  await new Promise((r) => setTimeout(r, 150));
  check("톱바 — 접기", await page.evaluate(() => document.body.classList.contains("side-collapsed")));
  await page.keyboard.press("[");
  await new Promise((r) => setTimeout(r, 150));
  check("톱바 — [ 키 복원", await page.evaluate(() => !document.body.classList.contains("side-collapsed")));
  await page.click(".space-switcher");
  await new Promise((r) => setTimeout(r, 200));
  const swTxt = await page.evaluate(() => (document.querySelector(".space-switcher")?.parentElement?.textContent) || "");
  check("톱바 — 스페이스 스위처", swTxt.includes("개발 노트"), swTxt.slice(0, 40));
  await page.click(".topbar-create");
  await new Promise((r) => setTimeout(r, 200));
  const crTxt = await page.evaluate(() => (document.querySelector(".topbar-create")?.parentElement?.textContent) || "");
  check("톱바 — 만들기 메뉴", crTxt.includes("페이지") && crTxt.includes("스페이스"));
  await page.keyboard.press("Escape");
  await shot("02-dashboard");

  /* ── 3. 스페이스 뷰 — 트리 ── */
  await goto("/spaces/DEV");
  txt = await bodyText();
  check("스페이스 — 트리 페이지들", txt.includes("시작하기") && txt.includes("표와 이미지") && txt.includes("권한 시연"));
  check("스페이스 — 정렬 버튼", !!(await page.$("[data-reorder]")));
  check("스페이스 — 하위만들기 버튼", !!(await page.$("[data-child]")));
  check("사이드바 — 스페이스 트리", !!(await page.$(".sidebar .sidebar-tree")));
  check("뷰 본문 — 트리 없음", (await page.$(".content .sidebar-tree")) === null);
  const sshTxt = await page.$eval(".space-menu-btn", (m) => m.textContent);
  check("사이드바 — 스페이스 헤더", sshTxt.includes("개발 노트"), sshTxt.slice(0, 30));
  await shot("03-space");

  /* ── 4. 페이지 뷰 — 표/이미지/라벨/첨부/코멘트 ── */
  await goto("/pages/2");
  const tdCount = await page.$$eval(".wiki-content table td", (els) => els.length);
  check("본문 표 렌더 (td≥6)", tdCount >= 6, `td=${tdCount}`);
  const imgOk = await page.$$eval(".wiki-content img", async (imgs) => {
    await Promise.all(imgs.map((i) => i.complete ? 1 : new Promise((r) => { i.onload = r; i.onerror = r; })));
    return imgs.length > 0 && imgs.every((i) => i.naturalWidth > 0);
  });
  check("본문 이미지 인라인 로드", imgOk);
  const colored = await page.$$eval(".wiki-content span[style]", (els) =>
    els.some((e) => /color|font-size/.test(e.getAttribute("style") || "")));
  check("본문 색상/크기 span", colored);
  txt = await bodyText();
  check("라벨 칩", txt.includes("#데모") || txt.includes("데모"));
  check("첨부파일 패널", txt.includes("첨부파일") && txt.includes("메모.txt"));
  check("코멘트(구경꾼)", txt.includes("구경꾼으로도"));
  await goto("/pages/1");
  txt = await bodyText();
  check("코멘트(관리자, 페이지1)", txt.includes("트리가 잘"));
  check("사이드바 — 현재 페이지 강조", (await page.$(".sidebar .tree-node.cur")) !== null);
  check("페이지 — 워치 버튼", (await bodyText()).includes("워치"));
  await goto("/pages/2");
  await shot("04-page-view");

  /* ── 5. 에디터 — TinyMCE ── */
  await clickNav('.page-actions a[href$="/edit"]');
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body") && tinymce.get("body").initialized, { timeout: 9000 });
  check("에디터 — tinymce 로드", !!(await page.$(".tox-edit-area__iframe")));
  const btnCount = await page.$$eval(".tox-tinymce .tox-toolbar .tox-tbtn", (b) => b.length);
  check("에디터 — 툴바 버튼 충분", btnCount >= 14, `buttons=${btnCount}`);
  const fontsizeBtn = await page.evaluate(() =>
    [...document.querySelectorAll(".tox-tinymce .tox-toolbar .tox-tbtn")].some((b) =>
      /fontsize|글자 크기|font size/i.test(b.title || "")));
  check("에디터 — 글자크기 버튼", fontsizeBtn);
  const krUI = await page.evaluate(() => tinymce.get("body").translate("Bold"));
  check("에디터 — 한국어 UI", krUI === "굵게", String(krUI));
  await shot("05-editor");

  /* ── 6. 키보드 직접 입력 ── */
  const box = await (await page.$(".tox-edit-area__iframe")).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + 50);
  await page.keyboard.type("브라우저 직접 입력 — 검증 코멘트 문장");

  /* ── 7. 표 삽입 — 테이블 버튼 → 계층메뉴 → 그리드 셀 클릭 (유저 플로우) ── */
  const edBox2 = await (await page.$(".tox-edit-area__iframe")).boundingBox();
  await page.mouse.click(edBox2.x + edBox2.width / 2, edBox2.y + 60);
  await new Promise((r) => setTimeout(r, 150));
  const tbtn = await page.evaluate(() => {
    const ed = tinymce.get("body");
    const b = [...ed.container.querySelectorAll(".tox-toolbar .tox-tbtn")].find((x) => {
      const t = x.title || x.getAttribute("aria-label") || "";
      return /테이블|^table$/i.test(t);
    });
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  let gridTable = false;
  if (tbtn) {
    await page.mouse.click(tbtn.x, tbtn.y);
    try {
      await page.waitForFunction(
        () => document.querySelector(".tox-tinymce-aux .tox-collection__item"),
        { timeout: 2500 }
      );
      const first = await page.evaluate(() => {
        const it = document.querySelector(".tox-tinymce-aux .tox-collection__item");
        const r = it.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
      await page.mouse.move(first.x, first.y);
      await page.waitForFunction(() => document.querySelector(".tox-insert-table-picker"), { timeout: 2000 });
      const cell = await page.evaluate(() => {
        const p = document.querySelector(".tox-insert-table-picker");
        const btns = [...p.querySelectorAll('[role="button"][aria-label]')];
        const el =
          btns.find((b) => /3 columns, 2 rows/i.test(b.getAttribute("aria-label"))) ||
          btns[12]; /* 행 나열 가정: 2행×3열 = 인덱스 12 */
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
      if (cell) {
        await page.mouse.click(cell.x, cell.y);
        await new Promise((r) => setTimeout(r, 450));
        gridTable = await page.evaluate(() => {
          const h = tinymce.get("body").getContent();
          return (h.match(/<table/gi) || []).length >= 2;
        });
      }
    } catch { /* 폴백: 아래 evaluate에서 insertContent */ }
  }
  const up = await page.evaluate(async (gridTable) => {
    const ed = tinymce.get("body");
    const csrf = document.querySelector('meta[name="csrf-token"]').content;
    const pid = document.getElementById("editor-form").dataset.pageId;
    const img = ed.getContent().match(/src="(\/attachments\/\d+\/raw)"/);
    let loc = "";
    if (img) {
      const r = await fetch(img[1], { credentials: "same-origin" });
      const blob = await r.blob();
      const fd = new FormData();
      fd.append("file", new File([blob], "업로드-테스트.svg", { type: blob.type || "image/svg+xml" }));
      fd.append("page_id", pid);
      fd.append("csrf", csrf);
      const ur = await fetch("/api/attachments/upload", {
        method: "POST", body: fd, credentials: "same-origin",
        headers: { "X-CSRF-Token": csrf },
      });
      const j = await ur.json();
      loc = j.location || "";
    }
    if (!gridTable) {
      ed.insertContent('<table><tbody><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></tbody></table>');
    }
    const html =
      ed.getContent() +
      '<p><span style="color:#de350b;font-size:24px">색상·크기 테스트</span></p>' +
      (loc ? `<p><img src="${loc}" alt="업로드"></p>` : "");
    ed.setContent(html);
    ed.save();
    return { loc, hadImg: !!img, gridTable };
  }, gridTable);
  check("에디터 — 표 삽입(테이블 버튼+그리드)", up.gridTable);
  check("이미지 업로드 API", up.loc.startsWith("/attachments/"), up.loc);
  await page.keyboard.type(""); // 아무동작
  await clickNav("#editor-form .page-actions button[type=submit]");
  check("저장 후 페이지 뷰로", page.url().includes("/pages/2"));
  txt = await bodyText();
  check("저장 — 직접 입력 반영", txt.includes("브라우저 직접 입력"));
  check("저장 — 색상·크기 반영", txt.includes("색상·크기 테스트"));
  const td2 = await page.$$eval(".wiki-content table td", (els) => els.length);
  check("저장 — 새 표 반영 (td≥12)", td2 >= 12, `td=${td2}`);
  await shot("06-after-edit");

  /* ── 8. 코멘트 ── */
  await setVal(".comment-box textarea[name=body]", "브라우저에서 남긴 코멘트 — 자동 링크 http://example.com 포함");
  await clickNav(".comment-box button[type=submit]");
  txt = await bodyText();
  check("코멘트 등록", txt.includes("브라우저에서 남긴 코멘트"));
  check("코멘트 링크 변환", /href="http:\/\/example\.com"/.test(await bodyHtml()));
  await shot("07-comment");

  /* ── 9. 라벨 붙이기 ── */
  await setVal(".label-form input[name=name]", "검증");
  await clickNav(".label-form button[type=submit]");
  txt = await bodyText();
  check("라벨 칩 추가", txt.includes("#검증"));

  /* ── 10. 첨부파일 패널 업로드 ── */
  const attPath = path.join(TMP, "검증-첨부.txt");
  fs.writeFileSync(attPath, "브라우저 업로드 데모\n줄바꿈 확인\n", "utf8");
  const fileInput = await page.$('input[name="files"]');
  await fileInput.uploadFile(attPath);
  await clickNav(".attach-upload button[type=submit]");
  txt = await bodyText();
  check("첨부 패널 업로드", txt.includes("검증-첨부.txt"));
  await shot("08-attachment");

  /* ── 11. 히스토리 + diff + 복원 ── */
  await goto("/pages/2/history");
  txt = await bodyText();
  check("히스토리 — 버전 3+", txt.includes("v3"));
  const vrows = await page.$$eval(".version-table tbody tr", (r) => r.length);
  check("히스토리 — 행 3개", vrows >= 3, `rows=${vrows}`);
  await shot("09-history");
  await goto("/pages/2/diff/3");
  check("diff — 추가줄", (await bodyHtml()).includes("dl-ins"));
  await shot("10-diff");
  // 최신 복원 (아무것도 안 바뀌어도 행 하나 증가)
  await goto("/pages/2/history");
  const before = await page.$$eval(".version-table tbody tr", (r) => r.length);
  await page.$eval(".version-table tbody tr:last-child form button", (b) => b.click());
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  await goto("/pages/2/history");
  const after = await page.$$eval(".version-table tbody tr", (r) => r.length);
  check("복원 — 버전 증가", after === before + 1, `${before}→${after}`);

  /* ── 12. 검색 ── */
  await goto("/");
  await setVal(".topsearch input[name=q]", "표와");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".result-title", { timeout: 6000 });
  txt = await bodyText();
  check("검색 — 결과", txt.includes("표와 이미지"));
  check("검색 — 하이라이트", /<mark>/i.test(await bodyHtml()));
  await shot("11-search");

  /* ── 13. 새 스페이스 + 새 페이지 + 하위 페이지 ── */
  const KEY = "T" + String(Date.now() % 1000000);
  await goto("/spaces/new");
  await setVal('input[name="name"]', "테스트 스페이스");
  await setVal('input[name="key"]', KEY);
  await setVal('input[name="icon"]', "🧪");
  await clickNav(".grid-form button[type=submit]");
  check("스페이스 생성", page.url().includes("/spaces/" + KEY), KEY);
  await goto(`/spaces/${KEY}/pages/new`);
  await page.waitForSelector(".title-input", { timeout: 4000 });
  await setVal('input[name="title"]', "첫 페이지");
  await clickNav("#editor-form .page-actions button[type=submit]");
  check("페이지 생성 → 뷰", /\/pages\/\d+/.test(page.url()), page.url());
  txt = await bodyText();
  check("빈 페이지 뷰", txt.includes("첫 페이지"));
  // 하위 페이지 (트리 ＋ 버튼)
  await goto(`/spaces/${KEY}`);
  const childBtn = await page.$("[data-child]");
  await childBtn.click();
  await page.waitForSelector('input[name="title"]');
  const parentVal = await page.$eval('select[name="parent_id"]', (s) => s.value);
  check("하위 페이지 — 부모 사전선택", parentVal !== "");
  await setVal('input[name="title"]', "하위 페이지");
  await clickNav("#editor-form .page-actions button[type=submit]");
  await goto(`/spaces/${KEY}`);
  const detailsOpen = await page.$$eval(".sidebar-tree details", (d) => d.length);
  check("트리 —details 서브트리", detailsOpen >= 1);
  await shot("12-newspace");

  /* ── 14. 스페이스 스위처 전환 ── */
  await goto("/");
  await page.click(".space-switcher");
  const swSel = ".menu-wrap.open .menu-pop a[href='/spaces/" + KEY + "']";
  await page.waitForSelector(swSel, { timeout: 2000 });
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    page.$eval(swSel, (a) => a.click()),
  ]);
  txt = await bodyText();
  check("셀렉터 전환", txt.includes("테스트 스페이스"));

  /* ── 15. 트리 정렬 (▲) — 표와이미지 행Explicit, 제자리면 루프 ── */
  await goto("/spaces/DEV");
  let firstTitle = "";
  for (let k = 0; k < 3; k++) {
    firstTitle = await page.$eval(".sidebar-tree .page-tree > li .tree-title", (a) => a.textContent);
    if (firstTitle.includes("표와 이미지")) break;
    await page.evaluate(() => {
      const row = [...document.querySelectorAll(".sidebar-tree .tree-row")]
        .find((r) => r.textContent.includes("표와 이미지"));
      const up = row && row.querySelector('[data-reorder][data-dir="up"]');
      if (up) up.click();
    });
    await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  }
  check("정렬 — 표와이미지가 위로", firstTitle.includes("표와 이미지"), firstTitle.trim());

  /* ── 16. 하정 — 테스트 페이지 삭제 ── */
  await goto(`/spaces/${KEY}`);
  const childLink = await page.$('.sidebar-tree a[href*="/pages/"]');
  const childHref = await page.evaluate((a) => a.getAttribute("href"), childLink);
  await goto(childHref);
  await goto(childHref.replace(/\/pages\/(\d+)/, "/pages/$1/edit"));
  await clickNav("form[data-confirm] button[type=submit]");
  await goto(`/spaces/${KEY}`);
  const liLeft = await page.$$eval(".sidebar-tree .page-tree li", (l) => l.length);
  const delTree = await page.$eval(".sidebar-tree", (m) => m.textContent);
  check("삭제 — 트리에서 사라짐", liLeft === 0 && !delTree.includes("하위 페이지"), `li=${liLeft}`);

  /* ── 16.5 컨플루언스 갭: 슬래시/목차/펼침/패널/인라인/이동/트리dnd/이름/정보/버전 ── */
  await goto("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  const edb = await (await page.$(".tox-edit-area__iframe")).boundingBox();
  await page.mouse.click(edb.x + edb.width / 2, edb.y + edb.height - 50);
  await page.keyboard.press("End");
  await page.keyboard.type("/");
  await page.waitForSelector(".slashmenu .srow", { timeout: 2500 });
  check("슬래시 메뉴", true);
  await shot("17-slash");
  await page.keyboard.type("표");
  await new Promise((r) => setTimeout(r, 200));
  await page.keyboard.press("Enter");
  await new Promise((r) => setTimeout(r, 350));
  const tbls = await page.evaluate(() => (tinymce.get("body").getContent().match(/<table/gi) || []).length);
  check("슬래시 — 표 삽입", tbls >= 2, `tables=${tbls}`);
  await page.keyboard.type("/목차");
  await page.waitForSelector(".slashmenu .srow", { timeout: 2000 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("/펼침");
  await page.waitForSelector(".slashmenu .srow", { timeout: 2000 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("/주의");
  await page.waitForSelector(".slashmenu .srow", { timeout: 2000 });
  await page.keyboard.press("Enter");
  await clickNav("#editor-form .page-actions button[type=submit]");
  await goto("/pages/2");
  let bhv = await bodyHtml();
  check("뷰 — 목차", bhv.includes("wiki-toc") && bhv.includes("<nav"));
  check("뷰 — 펼침", bhv.includes("<details>"));
  check("뷰 — 주의 패널", bhv.includes("wiki-callout"));
  await shot("18-toc-expand");

  /* 인라인 코멘트 — '주황색' 선택 */
  await goto("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  const selOk = await page.evaluate(() => {
    const ed = tinymce.get("body");
    const doc = ed.getDoc();
    const w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const i = n.textContent.indexOf("주황색");
      if (i >= 0) {
        const r = doc.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + 3);
        ed.selection.setRng(r);
        return true;
      }
    }
    return false;
  });
  check("인라인 — 텍스트 선택", selOk);
  await page.waitForSelector(".inline-bubble", { timeout: 2500 });
  check("인라인 — 버블", !!(await page.$(".inline-bubble")));
  await page.click(".inline-bubble");
  await page.waitForSelector(".inline-pop textarea", { timeout: 2000 });
  await page.type(".inline-pop textarea", "이 색 시연 코멘트");
  await page.click(".inline-pop .icok");
  await new Promise((r) => setTimeout(r, 600));
  await clickNav("#editor-form .page-actions button[type=submit]");
  await goto("/pages/2");
  bhv = await bodyHtml();
  check("인라인 — 마커", bhv.includes("data-mark="));
  check("인라인 — 패널", bhv.includes("이 색 시연 코멘트"));
  await shot("19-inline");

  /* 이동 — 팀 위키 → 개발 노트 */
  const moveOnce = async (spaceName) => {
    if (!(await page.$(".page-head [data-menu-wrap-btn]"))) await goto("/pages/2");
    await page.click(".page-head [data-menu-wrap-btn]");
    await page.click(".page-head [data-move]");
    await page.waitForSelector('.modal[data-modal="move"]:not([hidden])', { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 350));
    const val = await page.$$eval('.modal[data-modal="move"] [data-move-space] option',
      (os, name) => (os.find((o) => o.textContent.includes(name)) || {}).value, spaceName);
    await page.select('.modal[data-modal="move"] [data-move-space]', val);
    await page.click('.modal[data-modal="move"] .move-form button[type="submit"]');
    await page.waitForNavigation({ waitUntil: "domcontentloaded" });
    console.log("   moveOnce(" + spaceName + ") →", page.url());
  };
  await moveOnce("팀 위키");
  txt = await bodyText();
  check("이동 — 팀 위키", txt.includes("팀 위키"));
  await shot("20-move");
  await moveOnce("개발 노트");
  txt = await bodyText();
  check("이동 — 복귀", txt.includes("개발 노트"));

  /* 트리 dnd: 표와이미지 → 시작하기 안쪽 → 시작하기 앞 */
  await goto("/spaces/DEV");
  const ids = await page.$$eval(".sidebar-tree .tree-row", (rs) =>
    rs.map((r) => ({ id: r.dataset.row, t: r.textContent })));
  const pidOf = (name) => (ids.find((x) => x.t.includes(name)) || {}).id;
  const pTable = pidOf("표와 이미지");
  const pStart = pidOf("시작하기");
  const dnd = async (from, to, frac) => {
    await page.evaluate(([f, t2, fr]) => {
      const li = document.querySelector(`li.tree-node[data-page="${f}"]`);
      const row = document.querySelector(`.tree-row[data-row="${t2}"]`);
      const dt = new DataTransfer();
      li.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
      const r = row.getBoundingClientRect();
      const y = r.top + r.height * fr;
      row.dispatchEvent(new DragEvent("dragover", { bubbles: true, dataTransfer: dt, clientY: y }));
      row.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: dt, clientY: y }));
    }, [from, to, frac]);
    await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  };
  await dnd(pTable, pStart, 0.5);
  const nested = await page.$$eval(`li.tree-node[data-page="${pStart}"] details .tree-title`,
    (ts) => ts.map((x) => x.textContent));
  check("트리 dnd — 안쪽", nested.some((x) => x.includes("표와 이미지")), nested.join(","));
  await dnd(pTable, pStart, 0.1);
  const tops = await page.$$eval(
    ".sidebar-tree > .page-tree > li > summary .tree-title, .sidebar-tree > .page-tree > li > .tree-row .tree-title, .sidebar-tree > .page-tree > li > details > summary .tree-title",
    (ts) => ts.map((x) => x.textContent.trim()));
  check("트리 dnd — 밖(앞)", tops[0] && tops[0].includes("표와 이미지"), tops.join(" | "));
  await shot("21-dnd");

  /* 이름 변경 */
  await page.click(`li.tree-node[data-page="${pStart}"] .tree-btn.menu`);
  await page.click(`li.tree-node[data-page="${pStart}"] [data-rename]`);
  await page.waitForSelector(`li.tree-node[data-page="${pStart}"] input.rename:not([hidden])`, { timeout: 2000 });
  await page.$eval(`li.tree-node[data-page="${pStart}"] input.rename`, (i) => { i.value = "시작하기2"; });
  await page.keyboard.press("Enter");
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  txt = await bodyText();
  check("이름 변경", txt.includes("시작하기2"));
  await page.click(`li.tree-node[data-page="${pStart}"] .tree-btn.menu`);
  await page.click(`li.tree-node[data-page="${pStart}"] [data-rename]`);
  await page.$eval(`li.tree-node[data-page="${pStart}"] input.rename`, (i) => { i.value = "시작하기"; });
  await page.keyboard.press("Enter");
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  txt = await bodyText();
  check("이름 되돌리기", txt.includes("시작하기") && !txt.includes("시작하기2"));

  /* 페이지 정보 모달 */
  await goto("/pages/2");
  await page.click(".page-head [data-menu-wrap-btn]");
  await page.click("[data-pageinfo]");
  await page.waitForSelector('.modal[data-modal="info"]:not([hidden])', { timeout: 2000 });
  const infoTxt = await page.$eval('.modal[data-modal="info"]', (m) => m.textContent);
  check("페이지 정보", infoTxt.includes("단어") && infoTxt.includes("버전"));
  await shot("22-info");
  await page.click('.modal[data-modal="info"] [data-modal-close]');

  /* 히스토리: 메모 칩 / 복원 메모 / 버전 삭제 재번등 */
  await goto("/pages/2/history");
  txt = await bodyText();
  bhv = await bodyHtml();
  check("히스토리 — 메모 칩", bhv.includes("version-summary"));
  await page.$eval(".version-table tbody tr:nth-child(2) .version-restore input[name=comment]", (i) => { i.value = "복원 시연"; });
  await page.click(".version-table tbody tr:nth-child(2) .version-restore button");
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  await goto("/pages/2/history");
  txt = await bodyText();
  check("복원 — 메모 표시", txt.includes("복원 시연"));
  const n2 = await page.$$eval(".version-table tbody tr", (r) => r.length);
  await page.click(".version-table tbody tr:last-child button.btn-danger-ghost");
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  const n3 = await page.$$eval(".version-table tbody tr", (r) => r.length);
  check("버전 삭제 — 재번등", n3 === n2 - 1, `${n2}→${n3}`);
  await shot("23-history");

  /* ── 16.6 포커스/컬럼/핸들/병합/스레드/제한 ── */
  await goto("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  await page.click(".page-head [data-focus]");
  await new Promise((r) => setTimeout(r, 300));
  check("포커스 — body.focus", await page.evaluate(() => document.body.classList.contains("focus")));
  await shot("24-focus");
  await page.click(".focus-exit");
  await new Promise((r) => setTimeout(r, 300));
  check("포커스 — 해제", await page.evaluate(() => !document.body.classList.contains("focus")));

  /* 슬래시 컬럼 */
  await page.evaluate(() => { tinymce.get("body").focus(); });
  await page.keyboard.press("End");
  await page.keyboard.type("/");
  await page.waitForSelector(".slashmenu .srow", { timeout: 2500 });
  await page.keyboard.type("컬럼");
  await new Promise((r) => setTimeout(r, 200));
  await page.keyboard.press("Enter");
  await new Promise((r) => setTimeout(r, 300));
  check("슬래시 — 컬럼", await page.evaluate(() => tinymce.get("body").getContent().includes("wiki-columns")));
  await clickNav("#editor-form .page-actions button[type=submit]");
  await goto("/pages/2");
  const colGeo = await page.evaluate(() => {
    const w = document.querySelector(".wiki-columns");
    if (!w) return null;
    const cs = w.querySelectorAll(".wiki-col");
    if (cs.length < 2) return null;
    const a = cs[0].getBoundingClientRect(), b = cs[1].getBoundingClientRect();
    return { x1: a.x, x2: b.x, w: a.width };
  });
  check("뷰 — 컬럼 나란히", colGeo && colGeo.x2 > colGeo.x1 + colGeo.w * 0.5, JSON.stringify(colGeo));

  /* 이미지 핸들 드래그 */
  await goto("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  const edb2 = await (await page.$(".tox-edit-area__iframe")).boundingBox();
  const ib2 = await page.evaluate(() => {
    const ed = tinymce.get("body");
    const n = ed.dom.select("img", ed.getBody())[0];
    if (!n) return null;
    n.scrollIntoView({ block: "center" });
    const r = n.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await new Promise((r) => setTimeout(r, 250));
  const ib3 = await page.evaluate(() => {
    const ed = tinymce.get("body");
    const n = ed.dom.select("img", ed.getBody())[0];
    const r = n.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(edb2.x + ib3.x, edb2.y + ib3.y);
  await page.waitForSelector(".resize-overlay", { timeout: 2500 });
  check("핸들 — 표시", !!(await page.$(".resize-overlay")));
  const w0 = await page.evaluate(() => tinymce.get("body").dom.select("img", tinymce.get("body").getBody())[0].width);
  const hb2 = await (await page.$(".resize-handle-se")).boundingBox();
  await page.mouse.move(hb2.x + hb2.width / 2, hb2.y + hb2.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb2.x + 60, hb2.y + 40, { steps: 6 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 300));
  const w1 = await page.evaluate(() => tinymce.get("body").dom.select("img", tinymce.get("body").getBody())[0].width);
  check("핸들 — 드래그 크기", w1 !== w0, `${w0}→${w1}`);

  /* 셀 병합/분할 — 선택은 API로 (헤드리스 드래그는 한 칸으로 수렴) */
  const waitBar = async () => {
    const ok = await page.waitForSelector(".table-bar", { timeout: 2500 }).then(() => true).catch(() => false);
    if (!ok) {
      const d = await page.evaluate(() => ({
        sc: window.__lastSc,
        s: tinymce.get("body").selection.getRng().startContainer.nodeName,
        e: tinymce.get("body").selection.getRng().endContainer.nodeName,
      }));
      console.log("   TBAR-DBG", JSON.stringify(d));
    }
    return ok;
  };
  await page.evaluate(() => {
    const ed = tinymce.get("body");
    const tds = ed.dom.select("table td", ed.getBody());
    const a = tds[0], b = tds[1] || tds[0];
    const rng = ed.dom.createRng();
    rng.setStart(a, 0);
    const bEnd = b.childNodes[b.childNodes.length - 1] || b;
    if (bEnd.nodeType === 3) rng.setEnd(bEnd, bEnd.length);
    else rng.setEnd(b, b.childNodes.length);
    ed.selection.setRng(rng);
  });
  check("병합 — 컨텍스트 바", await waitBar());
  await page.evaluate(() => {
    [...document.querySelectorAll(".table-bar button")].find((b) => b.textContent.includes("병합")).click();
  });
  await new Promise((r) => setTimeout(r, 400));
  const colspan = await page.evaluate(() => {
    const ed = tinymce.get("body");
    const c = ed.dom.select("td,th", ed.getBody()).find((t) => parseInt(t.getAttribute("colspan") || "1") > 1);
    return c ? c.getAttribute("colspan") : null;
  });
  check("병합 — colspan", colspan === "2", String(colspan));
  await page.evaluate(() => {
    const ed = tinymce.get("body");
    const c = ed.dom.select("td,th", ed.getBody())
      .find((t) => parseInt(t.getAttribute("colspan") || "1") > 1);
    const rng = ed.dom.createRng();
    rng.setStart(c, 0);
    rng.setEnd(c, c.childNodes.length);
    ed.selection.setRng(rng);
  });
  check("분할 — 바", await waitBar());
  await page.evaluate(() => {
    [...document.querySelectorAll(".table-bar button")].find((b) => b.textContent.includes("분할")).click();
  });
  await new Promise((r) => setTimeout(r, 400));
  const tdsAfter = await page.evaluate(() => tinymce.get("body").dom.select("table td", tinymce.get("body").getBody()).length);
  check("분할 — 칸 부활", tdsAfter >= 2, String(tdsAfter));
  await shot("25-merge");

  /* 코멘트 스레드 */
  await goto("/pages/1");
  await page.click(".comment [data-reply-for]");
  await page.waitForSelector(".comment .reply-form:not([hidden])", { timeout: 2000 });
  await page.type(".comment .reply-form:not([hidden]) textarea", "대답 시연");
  await page.click(".comment .reply-form:not([hidden]) button[type=submit]");
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  txt = await bodyText();
  check("스레드 — 대답", txt.includes("대답 시연"));
  check("스레드 — 중첩", (await page.$$eval(".comment.reply", (r) => r.length)) >= 1);
  await shot("26-thread");

  /* 제한 모달 (시드: 권한 시연 = 페이지 4) */
  await goto("/pages/4");
  txt = await bodyText();
  check("제한 — 배지", txt.includes("제한"));
  await page.click(".page-head [data-menu-wrap-btn]");
  await page.click("[data-restrict]");
  await page.waitForSelector('.modal[data-modal="restrict"]:not([hidden])', { timeout: 2000 });
  const rTxt = await page.$eval('.modal[data-modal="restrict"]', (m) => m.textContent);
  check("제한 모달", rTxt.includes("보기 제한") && rTxt.includes("편집 제한"));
  check("제한 모달 — 시드 허용", await page.$eval('input[name="role_view_editor"]', (i) => i.checked));
  await page.click('.modal[data-modal="restrict"] [data-modal-close]');
  await shot("27-restrict-modal");

  /* ── 17. 뷰어 권한 ── */
  await loginAs("viewer", "viewer123");
  await goto("/pages/2");
  const editLink = await page.$('.page-actions a[href$="/edit"]');
  check("뷰어 — 편집 버튼 없음", editLink === null);
  txt = await bodyText();
  check("뷰어 — 코멘트 박스 있음", txt.includes("코멘트"));
  await goto("/pages/2/edit");
  txt = await bodyText();
  check("뷰어 — 직접 진입 403", txt.includes("편집자") || txt.includes("권한"));
  await shot("13-viewer-403");
  await goto("/pages/2");
  await setVal(".comment-box textarea[name=body]", "구경꾼 코멘트");
  await clickNav(".comment-box button[type=submit]");
  txt = await bodyText();
  check("뷰어 — 코멘트 가능", txt.includes("구경꾼 코멘트"));
  await goto("/spaces/DEV");
  const treeTxt = await page.$eval(".sidebar-tree", (m) => m.textContent);
  check("뷰어 — 트리에서 제한 페이지 숨김", !treeTxt.includes("권한 시연"), treeTxt.slice(0, 60));
  await goto("/pages/4");
  txt = await bodyText();
  check("뷰어 — 제한 페이지 403", txt.includes("막혔어") || txt.includes("제한"));
  await shot("28-restrict-viewer");

  /* ── 18. 편집자 계정 ── */
  await loginAs("editor", "editor123");
  await goto("/pages/1");
  await clickNav('.page-actions a[href$="/edit"]');
  await page.$eval(".title-input", (i) => { i.value = "시작하기 ✎"; });
  await clickNav("#editor-form .page-actions button[type=submit]");
  txt = await bodyText();
  check("편집자 — 제목 수정", txt.includes("시작하기 ✎"));
  await shot("14-editor-user");
  await goto("/pages/4");
  check("편집자 — 제한 페이지 열림", (await bodyText()).includes("편집"));

  /* ── 19. 첨부 다운로드 헤더 ── */
  await goto("/pages/2");
  const heads = await page.evaluate(async () => {
    const dl = document.querySelector('.panel a[href^="/attachments/"]');
    const img = document.querySelector(".wiki-content img");
    const r1 = await fetch(dl.getAttribute("href"), { credentials: "same-origin" });
    const r2 = await fetch(img.getAttribute("src"), { credentials: "same-origin" });
    return {
      dl: r1.headers.get("content-disposition"),
      dlType: r1.headers.get("content-type"),
      rawType: r2.headers.get("content-type"),
      rawStatus: r2.status,
    };
  });
  check("다운로드 — attachment 헤더", /attachment/i.test(heads.dl || ""), heads.dl);
  check("인라인 — svg content-type", (heads.rawType || "").startsWith("image/"), heads.rawType);
  check("인라인 — 200", heads.rawStatus === 200);

  /* ── 20. 관리자 — 사용자 관리 ── */
  await loginAs("admin", "admin123");
  const badge1 = await page.$eval(".notif-badge", (b) => b.textContent).catch(() => null);
  check("벨 — 배지", badge1 && parseInt(badge1) >= 1, badge1);
  await page.click(".notif-bell").catch(() => page.$eval(".notif-bell", (b) => b.click()));
  await page.waitForSelector(".notif-pop", { timeout: 2000 });
  const popTxt = await page.$eval(".notif-pop", (m) => m.textContent);
  check("벨 — 목록", popTxt.includes("코멘트") || popTxt.includes("수정"));
  await page.click(".notif-pop .notif-head button")
    .catch(() => page.$eval(".notif-pop .notif-head button", (b) => b.form.requestSubmit()));
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  await goto("/");
  check("벨 — 모두 읽음", (await page.$(".notif-badge")) === null);
  await goto("/admin/users");
  await setVal('input[name="username"]', "testuser");
  await setVal('input[name="display_name"]', "이서기");
  await setVal('input[name="password"]', "test1234");
  await clickNav(".panel button[type=submit]");
  txt = await bodyText();
  check("사용자 생성", txt.includes("이서기") && txt.includes("testuser"));
  await shot("15-admin");

  /* ── 21. 테스트유저 로그인 ── */
  await loginAs("testuser", "test1234");
  txt = await bodyText();
  check("신규 유저 대시보드", txt.includes("이서기"));

  /* ── 23. 드래프트 생성 — 저장 전에는 페이지가 없다 (컨플루언스식) ── */
  await loginAs("admin", "admin123");
  await goto("/spaces/DEV/pages/new");
  await page.waitForSelector(".title-input", { timeout: 4000 });
  const draftHead = await bodyText();
  check("드래프트 — 에디터 즉시", draftHead.includes("저장하고 보기") && draftHead.includes("버릴까요?") === false);
  await setVal(".title-input", "프로브 드래프트");
  const selParent = await page.$eval("select[name=parent_id]", (s) => {
    const o = [...s.options].find((x) => x.textContent.includes("시작하기"));
    if (o) { s.value = o.value; return o.value; }
    return "";
  });
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  const bodyFrame23 = page.frames().find((f) => f !== page.mainFrame());
  const focusEnd23 = () => page.evaluate(() => {
    const ed = tinymce.get("body");
    ed.focus();
    const body = ed.getBody();
    const rng = ed.dom.createRng();
    rng.selectNodeContents(body);
    rng.collapse(false);
    ed.selection.setRng(rng);
  });
  const slashOpen23 = async () => {
    await focusEnd23();
    await page.evaluate(() => {
      const ed = tinymce.get("body");
      ed.dispatch("KeyDown", {
        key: "/", preventDefault: function () {},
        isImmediatePropagationStopped: function () { return false; },
        isPropagationStopped: function () { return false; },
        isDefaultPrevented: function () { return false; },
      });
    });
    await page.waitForSelector(".slashmenu .srow", { timeout: 2000 });
  };
  const slashType23 = async (q) => {
    for (const ch of q) {
      await page.evaluate((c) => {
        const ed = tinymce.get("body");
        ed.getDoc().dispatchEvent(new InputEvent("input", { data: c, bubbles: true }));
      }, ch);
      await new Promise((r) => setTimeout(r, 80));
    }
  };
  const slashEnter23 = async () => {
    await page.evaluate(() => {
      const ed = tinymce.get("body");
      ed.dispatch("KeyDown", {
        key: "Enter", preventDefault: function () {},
        isImmediatePropagationStopped: function () { return false; },
        isPropagationStopped: function () { return false; },
        isDefaultPrevented: function () { return false; },
      });
    });
    await new Promise((r) => setTimeout(r, 450));
  };
  await bodyFrame23.click("body");
  await focusEnd23();
  await page.keyboard.type("드래프트");
  await page.evaluate(() => tinymce.get("body").insertContent(" "));
  await page.keyboard.type("본문");
  await page.evaluate(() => tinymce.get("body").insertContent(" "));
  await page.keyboard.type("시연");
  await new Promise((r) => setTimeout(r, 200));
  const spHtml23 = await page.evaluate(() => tinymce.get("body").getContent());
  check("드래프트 — 키보드 공백", spHtml23.includes("드래프트 본문 시연"), spHtml23.slice(0, 30));
  /* 슬래시 — 클릭 실행 (코드 블록) */
  await slashOpen23();
  const preBefore = await page.evaluate(() => (tinymce.get("body").getContent().match(/<pre/g) || []).length);
  await page.evaluate(() => {
    [...document.querySelectorAll(".slashmenu .srow")].find((x) => x.textContent.includes("코드 블록")).click();
  });
  await new Promise((r) => setTimeout(r, 450));
  const preAfter = await page.evaluate(() => (tinymce.get("body").getContent().match(/<pre/g) || []).length);
  check("슬래시 — 코드 블록 실행", preAfter === preBefore + 1, preBefore + "→" + preAfter);
  /* 슬래시 — 쿼리 유지 + Enter 실행 (표) */
  await slashOpen23();
  await slashType23("표");
  const sNames = await page.$$eval(".slashmenu .sname", (ns) => ns.map((n) => n.textContent));
  check("슬래시 — 쿼리 필터 유지", sNames.length > 0 && sNames.some((n) => n.includes("표")), sNames.join(","));
  const tbBefore = await page.evaluate(() => (tinymce.get("body").getContent().match(/<table/g) || []).length);
  await slashEnter23();
  const tbAfter = await page.evaluate(() => (tinymce.get("body").getContent().match(/<table/g) || []).length);
  check("슬래시 — Enter 실행(표)", tbAfter === tbBefore + 1, tbBefore + "→" + tbAfter);
  /* 표 — 호버 ＋존 → 행 추가 */
  const z23 = await page.evaluate(() => {
    const t = tinymce.get("body");
    const ts = t.dom.select("table", t.getBody());
    const tb = ts[ts.length - 1];
    const trs = tb.querySelectorAll("tr");
    const c = trs[trs.length - 1].lastElementChild;
    const r = c.getBoundingClientRect();
    const fr = document.querySelector(".tox-edit-area__iframe").getBoundingClientRect();
    return { x: fr.x + r.right + 12, y: fr.y + r.top + r.height / 2,
             ix: fr.x + r.left + r.width / 2, iy: fr.y + r.top + r.height / 2,
             rows: trs.length };
  });
  await page.evaluate(() => { window.__hm = 0; document.addEventListener("mousemove", () => window.__hm++); });
  await page.mouse.move(z23.ix, z23.iy);
  await new Promise((r) => setTimeout(r, 450));
  const zoneReal = await page.$$eval(".table-zone", (z) => z.length);
  console.log("ZONE-REAL", zoneReal, "HM", await page.evaluate(() => window.__hm));
  /* 헤드리스 진입 이벤트가 BODY에 앉는 경우 대비 — 셀 위 실제 호버 합성 */
  await page.evaluate(() => {
    const t = tinymce.get("body");
    const ts = t.dom.select("table", t.getBody());
    const tb = ts[ts.length - 1];
    const trs = tb.querySelectorAll("tr");
    const c = trs[trs.length - 1].lastElementChild;
    c.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 450));
  const zoneCount = await page.$$eval(".table-zone", (z) => z.length);
  if (!zoneCount) {
    console.log("   ZONE-DBG", JSON.stringify(Object.assign(await page.evaluate(() => ({ z: window.__zdbg, mv: window.__zmove })), { z23 })));
  }
  check("표 — 호버 ＋존", zoneCount >= 1, zoneCount);
  await page.evaluate(() => document.querySelector(".table-zone").click());
  await new Promise((r) => setTimeout(r, 450));
  const rowsAfter = await page.evaluate(() => {
    const t = tinymce.get("body");
    const ts = t.dom.select("table", t.getBody());
    return ts[ts.length - 1].querySelectorAll("tr").length;
  });
  check("표 — ＋존 행 추가", rowsAfter === z23.rows + 1, z23.rows + "→" + rowsAfter);
  /* 표 — 셀 바 (너비 동일/배경색) */
  await page.evaluate(() => {
    const t = tinymce.get("body");
    const ts = t.dom.select("table", t.getBody());
    const td = ts[ts.length - 1].querySelector("td,th");
    const rng = t.dom.createRng();
    rng.selectNodeContents(td);
    rng.collapse(true);
    t.selection.setRng(rng);
    t.nodeChanged();
  });
  await page.waitForSelector(".table-bar", { timeout: 2500 });
  check("표 — 셀 바", true);
  await page.evaluate(() => document.querySelector(".table-bar .bar-sw").click());
  await new Promise((r) => setTimeout(r, 400));
  const bg23 = await page.evaluate(() => {
    const t = tinymce.get("body");
    const ts = t.dom.select("table", t.getBody());
    const tb = ts[ts.length - 1];
    const c = [...tb.querySelectorAll("td,th")].find((x) => x.style.backgroundColor);
    return c ? c.style.backgroundColor : "";
  });
  check("표 — 배경색", bg23 !== "", bg23);
  if (!bg23) {
    console.log("BG-DBG", JSON.stringify(await page.evaluate(() => ({
      bar: [...document.querySelectorAll(".table-bar button")].map((b) => (b.title || b.className).slice(0, 14)),
      styles: [...tinymce.get("body").dom.select("td,th", tinymce.get("body").getBody()).slice(0, 3)].map((x) => x.getAttribute("style") || ""),
    }))));
  }
  await page.waitForSelector(".table-bar", { timeout: 2500 });
  await page.evaluate(() => {
    document.querySelector(".table-bar button[title='컬럼 너비 동일하게']").click();
  });
  await new Promise((r) => setTimeout(r, 400));
  /* 위젯 — 하위 페이지 */
  await slashOpen23();
  await slashType23("하위");
  await page.evaluate(() => {
    [...document.querySelectorAll(".slashmenu .srow")].find((x) => x.textContent.includes("하위 페이지")).click();
  });
  /* 표 안 펼침 + 펼침 안 이미지 — 메뉴 연 뒤 셀 안 포커스 */
  await slashOpen23();
  await page.evaluate(() => {
    const t = tinymce.get("body");
    const ts = t.dom.select("table", t.getBody());
    const td = ts[ts.length - 1].querySelector("tbody td");
    const rng = t.dom.createRng();
    rng.selectNodeContents(td);
    rng.collapse(true);
    t.selection.setRng(rng);
  });
  await slashType23("펼");
  await page.evaluate(() => {
    [...document.querySelectorAll(".slashmenu .srow")].find((x) => x.textContent.includes("펼침")).click();
  });
  await new Promise((r) => setTimeout(r, 350));
  const detInCell = await page.evaluate(() => {
    const t = tinymce.get("body");
    const ts = t.dom.select("table", t.getBody());
    return !!ts[ts.length - 1].querySelector("td details, th details");
  });
  check("표 안 펼침", detInCell);
  await slashOpen23();
  await page.evaluate(() => {
    const t = tinymce.get("body");
    const ts = t.dom.select("table", t.getBody());
    const det = ts[ts.length - 1].querySelector("details");
    const p = det.querySelector("p") || det;
    const rng = t.dom.createRng();
    rng.selectNodeContents(p);
    rng.collapse(false);
    t.selection.setRng(rng);
  });
  await slashType23("이미지");
  await page.evaluate(() => {
    [...document.querySelectorAll(".slashmenu .srow")].find((x) => x.textContent.includes("이미지")).click();
  });
  const imgInput23 = await page.$("#slash-image");
  await imgInput23.uploadFile(path.resolve("data/shots/17-draft.png"));
  await new Promise((r) => setTimeout(r, 1200));
  const imgInDet = await page.evaluate(() => {
    const t = tinymce.get("body");
    const ts = t.dom.select("table", t.getBody());
    const det = ts[ts.length - 1].querySelector("details");
    return !!(det && det.querySelector("img"));
  });
  check("펼침 안 이미지", imgInDet);
  /* 설정 창 끌기/접기 */
  const cardBox = await page.$eval("[data-draft-card]", (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.x, y: r.y };
  });
  const barBox23 = await page.$eval("[data-drag-handle]", (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.x, y: r.y, h: r.height };
  });
  console.log("CARD-BOX", JSON.stringify(cardBox), JSON.stringify(barBox23));
  await page.mouse.move(barBox23.x + 50, barBox23.y + barBox23.h / 2);
  console.log("CARD-AT", await page.evaluate((x, y) => {
    const el = document.elementFromPoint(x, y);
    return el ? el.className || el.nodeName : "null";
  }, barBox23.x + 50, barBox23.y + barBox23.h / 2));
  await page.mouse.down();
  await page.mouse.move(barBox23.x + 110, barBox23.y + barBox23.h + 20, { steps: 4 });
  await page.mouse.up();
  let cardMoved = await page.$eval("[data-draft-card]", (e) => e.style.left !== "");
  if (!cardMoved) {
    await page.evaluate((x, y) => {
      const h = document.querySelector("[data-drag-handle]");
      h.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: x, clientY: y }));
      document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: x + 60, clientY: y + 40 }));
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    }, barBox23.x + 50, barBox23.y + barBox23.h / 2);
    cardMoved = await page.$eval("[data-draft-card]", (e) => e.style.left !== "");
  }
  console.log("CARD-DRAG", JSON.stringify(await page.$eval("[data-draft-card]", (e) => ({ l: e.style.left, t: e.style.top }))),
    "DBG", JSON.stringify(await page.evaluate(() => ({ dd: window.__dd, dm: window.__dm }))));
  check("드래프트 — 설정 창 끌기", cardMoved);
  await page.click("[data-draft-toggle]");
  let collapsed23 = await page.$eval("[data-draft-card]", (e) => e.classList.contains("draft-collapsed"));
  if (!collapsed23) {
    await page.evaluate(() => document.querySelector("[data-draft-toggle]").click());
    collapsed23 = await page.$eval("[data-draft-card]", (e) => e.classList.contains("draft-collapsed"));
  }
  check("드래프트 — 설정 창 접기", collapsed23);
  await page.click("[data-draft-toggle]");
  /* 발행 */
  console.log("PUB-ED", JSON.stringify(await page.evaluate(() => tinymce.get("body").getContent().slice(0, 36))));
  let navp23 = page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 9000 }).catch(() => null);
  await page.evaluate(() => document.getElementById("editor-form").requestSubmit());
  let navr23 = await navp23;
  if (!navr23) {
    await page.evaluate(() => document.getElementById("editor-form").requestSubmit());
    navr23 = await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 9000 }).catch(() => null);
  }
  txt = await bodyText();
  console.log("PUB-URL", page.url(), "| TXT", txt.slice(0, 60).replace(/\n/g, " "),
    "| FLASH", await page.$eval(".flash", (e) => e.textContent).catch(() => "-"),
    "| TITLE", await page.$eval(".title-input", (i) => i.value).catch(() => "-"));
  check("드래프트 — 저장 후 뷰", txt.includes("프로브 드래프트") && txt.includes("드래프트") && txt.includes("시연"));
  check("위젯 — 하위 페이지", txt.includes("하위 페이지"), selParent);
  await page.waitForFunction(() => {
    const e = document.querySelector(".wiki-children");
    return e && !e.textContent.includes("저장하면");
  }, { timeout: 4000 }).catch(() => {});
  const wcTxt = await page.$eval(".wiki-children", (e) => e.textContent);
  check("위젯 — 드래프트 재부속", wcTxt.includes("하위 페이지가 없어요"), wcTxt.slice(0, 30));
  await page.click("[data-expand='open']");
  await new Promise((r) => setTimeout(r, 200));
  let exN = await page.evaluate(() => window.__ex || 0);
  if (!exN) {
    await page.evaluate(() => document.querySelector("[data-expand='open']").click());
    await new Promise((r) => setTimeout(r, 200));
    exN = await page.evaluate(() => window.__ex || 0);
  }
  const opened23 = await page.evaluate(() => [...document.querySelectorAll("details")]
    .filter((d) => !d.closest(".sidebar") && !d.closest(".sidebar-tree")).every((d) => d.open));
  if (!opened23) {
    console.log("EXP-DBG", JSON.stringify(await page.evaluate(() =>
      [...document.querySelectorAll("details")].map((d) => ({
        o: d.open, side: !!d.closest(".sidebar"), in: (d.closest("td,th") ? "td" : "") , cls: (d.className || "").slice(0, 12),
      })))));
  }
  check("펼침 — 전체 펼치기", opened23);
  const tree23 = await page.$eval(".sidebar-tree", (e) => e.textContent);
  check("트리 — 드래프트", tree23.includes("프로브 드래프트"));
  await shot("17-draft");
  /* 위젯 — 실제 자식 링크 (자식 가진 페이지에 심고 발행) */
  const kidOwner = await page.evaluate(async () => {
    for (const pid of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const r = await fetch("/pages/" + pid + "/children.json", { credentials: "same-origin" });
      if (r.ok) {
        const rows = await r.json();
        if (rows.length) return pid;
      }
    }
    return 0;
  });
  await goto("/pages/" + kidOwner + "/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  await slashOpen23();
  await slashType23("하위");
  await page.evaluate(() => {
    [...document.querySelectorAll(".slashmenu .srow")].find((x) => x.textContent.includes("하위 페이지")).click();
  });
  const navpK = page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 9000 }).catch(() => null);
  await page.evaluate(() => document.getElementById("editor-form").requestSubmit());
  await navpK;
  await page.waitForFunction(() => {
    const e = document.querySelector(".wiki-children");
    return e && e.querySelector("ul li a");
  }, { timeout: 4000 }).catch(() => {});
  const kidLinks = await page.$$eval(".wiki-children ul li a", (as) => as.map((a) => a.textContent.trim()));
  check("위젯 — 자식 링크", kidLinks.length >= 1, kidLinks.join(","));
  await shot("18-widget");

  /* ── 24. 드래프트 취소 — 아무것도 남지 않는다 ── */
  await goto("/spaces/DEV/pages/new");
  await page.waitForSelector(".title-input", { timeout: 4000 });
  const cntBefore = await page.$$eval(".sidebar-tree .tree-title", (n) => n.length);
  await setVal(".title-input", "버릴 드래프트");
  await page.click(".editor-actions a.btn");
  await new Promise((r) => setTimeout(r, 700));
  const cntAfter = await page.$$eval(".sidebar-tree .tree-title", (n) => n.length);
  check("드래프트 — 취소 무손실", cntAfter === cntBefore, cntBefore + "→" + cntAfter);

  /* ── 22. 마무리 ── */
  await goto("/");
  await shot("16-dashboard-final");
  check("페이지 에러 없음", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "));
} catch (e) {
  let u = "?";
  try { u = await page.url(); } catch (e2) {}
  console.log("CATCH:", u, "|", String(e && e.stack || e).slice(0, 300));
  check("스크립트 예외", false, u + " | " + String(e.stack || e).slice(0, 1600));
  try { await shot("99-crash"); } catch (e3) {}
} finally {
  console.log("\n─── 스크린샷:", SHOTS);
  const pass = results.filter((r) => r.ok).length;
  console.log(`─── ${pass}/${results.length} PASS · 실패 ${failures}`);
  if (pageErrors.length) console.log("─── pageErrors:", pageErrors.slice(0, 5));
  process.exitCode = failures ? 1 : 0;
  try { await browser.close(); } catch (e4) {}
}

