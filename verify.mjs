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
async function clickNav(sel) {
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    page.click(sel),
  ]);
}
async function loginAs(u, pw) {
  await goto("/logout");
  await page.waitForSelector(".login-card");
  await page.type("input[name=username]", u);
  await page.type("input[name=password]", pw);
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
  await shot("02-dashboard");

  /* ── 3. 스페이스 뷰 — 트리 ── */
  await goto("/spaces/DEV");
  txt = await bodyText();
  check("스페이스 — 트리 페이지들", txt.includes("시작하기") && txt.includes("표와 이미지") && txt.includes("권한 시연"));
  check("스페이스 — 정렬 버튼", !!(await page.$("[data-reorder]")));
  check("스페이스 — 하위만들기 버튼", !!(await page.$("[data-child]")));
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
  check("코멘트 2개", txt.includes("구경꾼으로도") && txt.includes("트리가 잘"));
  await shot("04-page-view");

  /* ── 5. 에디터 — TinyMCE ── */
  await clickNav('.page-actions a[href$="/edit"]');
  check("에디터 — tinymce 로드", !!(await page.$(".tox-tinymce .tox-edit-area__iframe")));
  await page.waitForFunction(() => window.tinymce && tinymce.get("body") && tinymce.get("body").initialized, { timeout: 8000 });
  const btnCount = await page.$$eval(".tox-tinymce .tox-toolbar .tox-tbtn", (b) => b.length);
  check("에디터 — 툴바 버튼 충분", btnCount >= 14, `buttons=${btnCount}`);
  const fontsizeBtn = await page.evaluate(() =>
    [...document.querySelectorAll(".tox-tinymce .tox-tbtn")].some((b) =>
      /글자 크기|fontsize/i.test(b.title || "")));
  check("에디터 — 글자크기 버튼", fontsizeBtn);
  await shot("05-editor");

  /* ── 6. 키보드 직접 입력 ── */
  const box = await (await page.$(".tox-edit-area__iframe")).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + 50);
  await page.keyboard.type("브라우저 직접 입력 — 검증 코멘트 문장");

  /* ── 7. 이미지 업로드 API (TinyMCE 핸들러와 동일 경로) + 표 삽입 + 저장 ── */
  const up = await page.evaluate(async () => {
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
    // 표 삽입 (API 시그니처 변형 대비)
    try { ed.insertTable({ rows: 3, cols: 2 }); }
    catch (e) { try { ed.insertTable(3, 2); } catch (e2) { ed.insertTable(2, 3); } }
    const html =
      ed.getContent() +
      '<p><span style="color:#de350b;font-size:24px">색상·크기 테스트</span></p>' +
      (loc ? `<p><img src="${loc}" alt="업로드"></p>` : "");
    ed.setContent(html);
    ed.save();
    return { loc, hadImg: !!img };
  });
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
  await page.type(".comment-box textarea[name=body]", "브라우저에서 남긴 코멘트 — 자동 링크 http://example.com 포함");
  await clickNav(".comment-box button[type=submit]");
  txt = await bodyText();
  check("코멘트 등록", txt.includes("브라우저에서 남긴 코멘트"));
  check("코멘트 링크 변환", /href="http:\/\/example\.com"/.test(await bodyHtml()));
  await shot("07-comment");

  /* ── 9. 라벨 붙이기 ── */
  await page.type(".label-form input[name=name]", "검증");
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
  await page.type(".topsearch input[name=q]", "표와");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".result-title", { timeout: 6000 });
  txt = await bodyText();
  check("검색 — 결과", txt.includes("표와 이미지"));
  check("검색 — 하이라이트", /<mark>/i.test(await bodyHtml()));
  await shot("11-search");

  /* ── 13. 새 스페이스 + 새 페이지 + 하위 페이지 ── */
  await goto("/spaces/new");
  await page.type('input[name="name"]', "테스트 스페이스");
  await page.type('input[name="key"]', "TEST");
  await page.type('input[name="icon"]', "🧪");
  await clickNav(".grid-form button[type=submit]");
  check("스페이스 생성", page.url().includes("/spaces/TEST"));
  await goto("/spaces/TEST/pages/new");
  await page.type('input[name="title"]', "첫 페이지");
  await clickNav(".grid-form button[type=submit]");
  check("페이지 생성 → 에디터", page.url().includes("/edit"));
  await page.keyboard.type(""); // 포커스
  await clickNav("#editor-form .page-actions button[type=submit]");
  txt = await bodyText();
  check("빈 페이지 뷰", txt.includes("첫 페이지"));
  // 하위 페이지 (트리 ＋ 버튼)
  await goto("/spaces/TEST");
  const childBtn = await page.$("[data-child]");
  await childBtn.click();
  await page.waitForSelector('input[name="title"]');
  const parentVal = await page.$eval('select[name="parent_id"]', (s) => s.value);
  check("하위 페이지 — 부모 사전선택", parentVal !== "");
  await page.type('input[name="title"]', "하위 페이지");
  await clickNav(".grid-form button[type=submit]");
  await clickNav("#editor-form .page-actions button[type=submit]");
  await goto("/spaces/TEST");
  const detailsOpen = await page.$$eval(".tree-panel details", (d) => d.length);
  check("트리 —details 서브트리", detailsOpen >= 1);
  await shot("12-newspace");

  /* ── 14. 스페이스 셀렉터 전환 ── */
  await goto("/");
  await page.select("[data-space-switch]", "/spaces/TEST");
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  txt = await bodyText();
  check("셀렉터 전환", txt.includes("테스트 스페이스"));

  /* ── 15. 트리 정렬 (▲) ── */
  await goto("/spaces/DEV");
  await page.$eval(".tree-panel [data-reorder][data-dir=up]", (b) => {
    const row = b.closest(".pt-row");
    if (row && row.textContent.includes("표와 이미지")) b.click();
    else {
      const all = [...document.querySelectorAll(".tree-panel [data-reorder][data-dir=up]")];
      all.find((x) => x.closest(".pt-row").textContent.includes("표와 이미지"))?.click();
    }
  });
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  const firstTitle = await page.$eval(".tree-panel .ptree > li .pt-title", (a) => a.textContent);
  check("정렬 — 표와이미지가 위로", firstTitle.includes("표와 이미지"), firstTitle.trim());

  /* ── 16. 하정 — 테스트 페이지 삭제 ── */
  await goto("/spaces/TEST");
  const childLink = await page.$('.tree-panel a[href*="/pages/"]');
  const childHref = await page.evaluate((a) => a.getAttribute("href"), childLink);
  await goto(childHref);
  await goto(childHref.replace(/\/pages\/(\d+)/, "/pages/$1/edit"));
  await clickNav("form[data-confirm] button[type=submit]");
  await goto("/spaces/TEST");
  txt = await bodyText();
  check("삭제 — 트리에서 사라짐", !txt.includes("하위 페이지") && !txt.includes("첫 페이지"));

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
  await page.type(".comment-box textarea[name=body]", "구경꾼 코멘트");
  await clickNav(".comment-box button[type=submit]");
  txt = await bodyText();
  check("뷰어 — 코멘트 가능", txt.includes("구경꾼 코멘트"));

  /* ── 18. 편집자 계정 ── */
  await loginAs("editor", "editor123");
  await goto("/pages/1");
  await clickNav('.page-actions a[href$="/edit"]');
  await page.$eval(".title-input", (i) => { i.value = "시작하기 ✎"; });
  await clickNav("#editor-form .page-actions button[type=submit]");
  txt = await bodyText();
  check("편집자 — 제목 수정", txt.includes("시작하기 ✎"));
  await shot("14-editor-user");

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
  await goto("/admin/users");
  await page.type('input[name="username"]', "testuser");
  await page.type('input[name="display_name"]', "이서기");
  await page.type('input[name="password"]', "test1234");
  await clickNav(".panel button[type=submit]");
  txt = await bodyText();
  check("사용자 생성", txt.includes("이서기") && txt.includes("testuser"));
  await shot("15-admin");

  /* ── 21. 테스트유저 로그인 ── */
  await loginAs("testuser", "test1234");
  txt = await bodyText();
  check("신규 유저 대시보드", txt.includes("이서기"));

  /* ── 22. 마무리 ── */
  await goto("/");
  await shot("16-dashboard-final");
  check("페이지 에러 없음", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "));
} catch (e) {
  check("스크립트 예외", false, String(e).slice(0, 220));
  await shot("99-crash");
} finally {
  console.log("\n─── 스크린샷:", SHOTS);
  const pass = results.filter((r) => r.ok).length;
  console.log(`─── ${pass}/${results.length} PASS · 실패 ${failures}`);
  if (pageErrors.length) console.log("─── pageErrors:", pageErrors.slice(0, 5));
  await browser.close();
  process.exitCode = failures ? 1 : 0;
}
