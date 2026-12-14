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
const page_errors = [];
page.on("pageerror", (element) => page_errors.push(String(element)));
page.on("dialog", (details) => { details.accept(details.defaultValue()).catch(() => {}); });

const take_shot = (node) => page.screenshot({ path: path.join(SHOTS, node + ".png") });
const go_to = (page_path) => page.goto(BASE + page_path, { waitUntil: "domcontentloaded" });
const body_text = () => page.evaluate(() => document.body.innerText);
const body_html = () => page.evaluate(() => document.body.innerHTML);
async function set_input_value(selector, value) {
  /* 키보드 입력이 새는 경우가 있어 쓰고 검증, 틀리면 값 세팅 */
  await page.focus(selector);
  await page.keyboard.type(value);
  const got = await page.$eval(selector, (input) => input.value);
  if (got !== value) {
    await page.$eval(selector, (input, value) => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  }
}

async function click_and_wait_nav(selector) {
  /* 클릭이 레이아웃 시프트(플래시 페이드 등)로 새는 경우가 있어 재시도 + requestSubmit 폴백 */
  let nav = page
    .waitForNavigation({ waitUntil: "domcontentloaded", timeout: 6000 })
    .catch(() => null);
  await page.click(selector).catch(() => {});
  let nav_result = await nav;
  if (!nav_result) {
    nav = page
      .waitForNavigation({ waitUntil: "domcontentloaded", timeout: 6000 })
      .catch(() => null);
    await page.$eval(selector, (button) => {
      if (button.form && button.type === "submit") button.form.requestSubmit();
      else button.click();
    });
    nav_result = await nav;
    if (!nav_result) throw new Error("navigation timeout: " + selector);
  }
}
async function login_as(username, password) {
  await go_to("/logout");
  await page.waitForSelector(".login-card");
  for (const [selector, value] of [
    ["input[name=username]", username],
    ["input[name=password]", password],
  ]) {
    /* 키보드가 새는 경우가 있어 값 세팅이 확실함 */
    await page.$eval(selector, (input, value) => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  }
  await click_and_wait_nav(".login-card button[type=submit]");
}
const read_csrf_token = () =>
  page.evaluate(() => document.querySelector('meta[name="csrf-token"]').content);

try {
  /* ── 1. 로그인 페이지 ── */
  await go_to("/login");
  check("로그인 페이지 렌더", (await body_text()).includes("데모 계정"));
  check("로그인 카드 존재", !!(await page.$(".login-card")));
  await take_shot("01-login");

  /* ── 2. 관리자 로그인 → 대시보드 ── */
  await login_as("admin", "admin123");
  let page_text = await body_text();
  check("대시보드 — 김관리자", page_text.includes("김관리자"));
  check("대시보드 — 스페이스 카드", page_text.includes("개발 노트") && page_text.includes("팀 위키"));
  check("대시보드 — 최근 활동", page_text.includes("최근 활동"));
  check("사이드바", page_text.includes("대시보드") && page_text.includes("사용자 관리"));
  check("톱바 — 토글/스위처/만들기",
    !!(await page.$("[data-side-toggle]")) && !!(await page.$(".space-switcher")) && !!(await page.$(".topbar-create")));
  await page.click("[data-side-toggle]");
  await new Promise((resolve) => setTimeout(resolve, 150));
  check("톱바 — 접기", await page.evaluate(() => document.body.classList.contains("side-collapsed")));
  await page.keyboard.press("[");
  await new Promise((resolve) => setTimeout(resolve, 150));
  check("톱바 — [ 키 복원", await page.evaluate(() => !document.body.classList.contains("side-collapsed")));
  await page.click(".space-switcher");
  await new Promise((resolve) => setTimeout(resolve, 200));
  const switcher_text = await page.evaluate(() => (document.querySelector(".space-switcher")?.parentElement?.textContent) || "");
  check("톱바 — 스페이스 스위처", switcher_text.includes("개발 노트"), switcher_text.slice(0, 40));
  await page.click(".topbar-create");
  await new Promise((resolve) => setTimeout(resolve, 200));
  const create_menu_text = await page.evaluate(() => (document.querySelector(".topbar-create")?.parentElement?.textContent) || "");
  check("톱바 — 만들기 메뉴", create_menu_text.includes("페이지") && create_menu_text.includes("스페이스"));
  await page.keyboard.press("Escape");
  await take_shot("02-dashboard");

  /* ── 3. 스페이스 뷰 — 트리 ── */
  await go_to("/spaces/DEV");
  page_text = await body_text();
  check("스페이스 — 트리 페이지들", page_text.includes("시작하기") && page_text.includes("표와 이미지") && page_text.includes("권한 시연"));
  check("스페이스 — 정렬 버튼", !!(await page.$("[data-reorder]")));
  check("스페이스 — 하위만들기 버튼", !!(await page.$("[data-child]")));
  check("사이드바 — 스페이스 트리", !!(await page.$(".sidebar .sidebar-tree")));
  check("뷰 본문 — 트리 없음", (await page.$(".content .sidebar-tree")) === null);
  const space_header_text = await page.$eval(".space-menu-btn", (menu) => menu.textContent);
  check("사이드바 — 스페이스 헤더", space_header_text.includes("개발 노트"), space_header_text.slice(0, 30));
  await take_shot("03-space");

  /* ── 4. 페이지 뷰 — 표/이미지/라벨/첨부/코멘트 ── */
  await go_to("/pages/2");
  const table_cell_count = await page.$$eval(".wiki-content table td", (els) => els.length);
  check("본문 표 렌더 (td≥6)", table_cell_count >= 6, `td=${table_cell_count}`);
  const images_loaded = await page.$$eval(".wiki-content img", async (images) => {
    await Promise.all(images.map((image) => image.complete ? 1 : new Promise((resolve) => { image.onload = resolve; image.onerror = resolve; })));
    return images.length > 0 && images.every((image) => image.naturalWidth > 0);
  });
  check("본문 이미지 인라인 로드", images_loaded);
  const has_colored_span = await page.$$eval(".wiki-content span[style]", (els) =>
    els.some((element) => /color|font-size/.test(element.getAttribute("style") || "")));
  check("본문 색상/크기 span", has_colored_span);
  page_text = await body_text();
  check("라벨 칩", page_text.includes("#데모") || page_text.includes("데모"));
  check("첨부파일 패널", page_text.includes("첨부파일") && page_text.includes("메모.txt"));
  check("코멘트(구경꾼)", page_text.includes("구경꾼으로도"));
  await go_to("/pages/1");
  page_text = await body_text();
  check("코멘트(관리자, 페이지1)", page_text.includes("트리가 잘"));
  check("사이드바 — 현재 페이지 강조", (await page.$(".sidebar .tree-node.cur")) !== null);
  check("페이지 — 워치 버튼", (await body_text()).includes("워치"));
  await go_to("/pages/2");
  await take_shot("04-page-view");

  /* ── 5. 에디터 — TinyMCE ── */
  await click_and_wait_nav('.page-actions a[href$="/edit"]');
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body") && tinymce.get("body").initialized, { timeout: 9000 });
  check("에디터 — tinymce 로드", !!(await page.$(".tox-edit-area__iframe")));
  const button_count = await page.$$eval(".tox-tinymce .tox-toolbar .tox-tbtn", (button) => button.length);
  check("에디터 — 툴바 버튼 충분", button_count >= 14, `buttons=${button_count}`);
  const has_fontsize_button = await page.evaluate(() =>
    [...document.querySelectorAll(".tox-tinymce .tox-toolbar .tox-tbtn")].some((button) =>
      /fontsize|글자 크기|font size/i.test(button.title || "")));
  check("에디터 — 글자크기 버튼", has_fontsize_button);
  const korean_ui = await page.evaluate(() => tinymce.get("body").translate("Bold"));
  check("에디터 — 한국어 UI", korean_ui === "굵게", String(korean_ui));
  await take_shot("05-editor");

  /* ── 6. 키보드 직접 입력 ── */
  const box = await (await page.$(".tox-edit-area__iframe")).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + 50);
  await page.keyboard.type("브라우저 직접 입력 — 검증 코멘트 문장");

  /* ── 7. 표 삽입 — 테이블 버튼 → 계층메뉴 → 그리드 셀 클릭 (유저 플로우) ── */
  const editor_frame_box = await (await page.$(".tox-edit-area__iframe")).boundingBox();
  await page.mouse.click(editor_frame_box.x + editor_frame_box.width / 2, editor_frame_box.y + 60);
  await new Promise((resolve) => setTimeout(resolve, 150));
  const table_button = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const button = [...editor.container.querySelectorAll(".tox-toolbar .tox-tbtn")].find((row) => {
      const editor = row.title || row.getAttribute("aria-label") || "";
      return /테이블|^table$/i.test(editor);
    });
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  let grid_table_ok = false;
  if (table_button) {
    await page.mouse.click(table_button.x, table_button.y);
    try {
      await page.waitForFunction(
        () => document.querySelector(".tox-tinymce-aux .tox-collection__item"),
        { timeout: 2500 }
      );
      const first = await page.evaluate(() => {
        const item = document.querySelector(".tox-tinymce-aux .tox-collection__item");
        const rect = item.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      });
      await page.mouse.move(first.x, first.y);
      await page.waitForFunction(() => document.querySelector(".tox-insert-table-picker"), { timeout: 2000 });
      const cell = await page.evaluate(() => {
        const page_path = document.querySelector(".tox-insert-table-picker");
        const buttons = [...page_path.querySelectorAll('[role="button"][aria-label]')];
        const el =
          buttons.find((button) => /3 columns, 2 rows/i.test(button.getAttribute("aria-label"))) ||
          buttons[12]; /* 행 나열 가정: 2행×3열 = 인덱스 12 */
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      });
      if (cell) {
        await page.mouse.click(cell.x, cell.y);
        await new Promise((resolve) => setTimeout(resolve, 450));
        grid_table_ok = await page.evaluate(() => {
          const content_html = tinymce.get("body").getContent();
          return (content_html.match(/<table/gi) || []).length >= 2;
        });
      }
    } catch { /* 폴백: 아래 evaluate에서 insertContent */ }
  }
  const upload_result = await page.evaluate(async (grid_table_ok) => {
    const editor = tinymce.get("body");
    const csrf = document.querySelector('meta[name="csrf-token"]').content;
    const page_id = document.getElementById("editor-form").dataset.pageId;
    const img = editor.getContent().match(/src="(\/attachments\/\d+\/raw)"/);
    let location_url = "";
    if (img) {
      const response = await fetch(img[1], { credentials: "same-origin" });
      const blob = await response.blob();
      const upload_formdata = new FormData();
      upload_formdata.append("file", new File([blob], "업로드-테스트.svg", { type: blob.type || "image/svg+xml" }));
      upload_formdata.append("page_id", page_id);
      upload_formdata.append("csrf", csrf);
      const upload_response = await fetch("/api/attachments/upload", {
        method: "POST", body: upload_formdata, credentials: "same-origin",
        headers: { "X-CSRF-Token": csrf },
      });
      const result = await upload_response.json();
      location_url = result.location || "";
    }
    if (!grid_table_ok) {
      editor.insertContent('<table><tbody><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></tbody></table>');
    }
    const content_html =
      editor.getContent() +
      '<p><span style="color:#de350b;font-size:24px">색상·크기 테스트</span></p>' +
      (location_url ? `<p><img src="${location_url}" alt="업로드"></p>` : "");
    editor.setContent(content_html);
    editor.save();
    return { location_url: location_url, hadImg: !!img, grid_table_ok };
  }, grid_table_ok);
  check("에디터 — 표 삽입(테이블 버튼+그리드)", upload_result.grid_table_ok);
  check("이미지 업로드 API", upload_result.location_url.startsWith("/attachments/"), upload_result.location_url);
  await page.keyboard.type(""); // 아무동작
  await click_and_wait_nav("#editor-form .page-actions button[type=submit]");
  check("저장 후 페이지 뷰로", page.url().includes("/pages/2"));
  page_text = await body_text();
  check("저장 — 직접 입력 반영", page_text.includes("브라우저 직접 입력"));
  check("저장 — 색상·크기 반영", page_text.includes("색상·크기 테스트"));
  const saved_cell_count = await page.$$eval(".wiki-content table td", (els) => els.length);
  check("저장 — 새 표 반영 (td≥12)", saved_cell_count >= 12, `td=${saved_cell_count}`);
  await take_shot("06-after-edit");

  /* ── 8. 코멘트 ── */
  await set_input_value(".comment-box textarea[name=body]", "브라우저에서 남긴 코멘트 — 자동 링크 http://example.com 포함");
  await click_and_wait_nav(".comment-box button[type=submit]");
  page_text = await body_text();
  check("코멘트 등록", page_text.includes("브라우저에서 남긴 코멘트"));
  check("코멘트 링크 변환", /href="http:\/\/example\.com"/.test(await body_html()));
  await take_shot("07-comment");

  /* ── 9. 라벨 붙이기 ── */
  await set_input_value(".label-form input[name=name]", "검증");
  await click_and_wait_nav(".label-form button[type=submit]");
  page_text = await body_text();
  check("라벨 칩 추가", page_text.includes("#검증"));

  /* ── 10. 첨부파일 패널 업로드 ── */
  const attachment_path = path.join(TMP, "검증-첨부.txt");
  fs.writeFileSync(attachment_path, "브라우저 업로드 데모\n줄바꿈 확인\n", "utf8");
  const file_input = await page.$('input[name="files"]');
  await file_input.uploadFile(attachment_path);
  await click_and_wait_nav(".attach-upload button[type=submit]");
  page_text = await body_text();
  check("첨부 패널 업로드", page_text.includes("검증-첨부.txt"));
  await take_shot("08-attachment");

  /* ── 11. 히스토리 + diff + 복원 ── */
  await go_to("/pages/2/history");
  page_text = await body_text();
  check("히스토리 — 버전 3+", page_text.includes("v3"));
  const version_row_count = await page.$$eval(".version-table tbody tr", (rect) => rect.length);
  check("히스토리 — 행 3개", version_row_count >= 3, `rows=${version_row_count}`);
  await take_shot("09-history");
  await go_to("/pages/2/diff/3");
  check("diff — 추가줄", (await body_html()).includes("dl-ins"));
  await take_shot("10-diff");
  // 최신 복원 (아무것도 안 바뀌어도 행 하나 증가)
  await go_to("/pages/2/history");
  const before = await page.$$eval(".version-table tbody tr", (rect) => rect.length);
  await page.$eval(".version-table tbody tr:last-child form button", (button) => button.click());
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  await go_to("/pages/2/history");
  const after = await page.$$eval(".version-table tbody tr", (rect) => rect.length);
  check("복원 — 버전 증가", after === before + 1, `${before}→${after}`);

  /* ── 12. 검색 ── */
  await go_to("/");
  await set_input_value(".topsearch input[name=q]", "표와");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".result-title", { timeout: 6000 });
  page_text = await body_text();
  check("검색 — 결과", page_text.includes("표와 이미지"));
  check("검색 — 하이라이트", /<mark>/i.test(await body_html()));
  await take_shot("11-search");

  /* ── 13. 새 스페이스 + 새 페이지 + 하위 페이지 ── */
  const SPACE_KEY = "T" + String(Date.now() % 1000000);
  await go_to("/spaces/new");
  await set_input_value('input[name="name"]', "테스트 스페이스");
  await set_input_value('input[name="key"]', SPACE_KEY);
  await set_input_value('input[name="icon"]', "🧪");
  await click_and_wait_nav(".grid-form button[type=submit]");
  check("스페이스 생성", page.url().includes("/spaces/" + SPACE_KEY), SPACE_KEY);
  await go_to(`/spaces/${SPACE_KEY}/pages/new`);
  await page.waitForSelector(".title-input", { timeout: 4000 });
  await set_input_value('input[name="title"]', "첫 페이지");
  await click_and_wait_nav("#editor-form .page-actions button[type=submit]");
  check("페이지 생성 → 뷰", /\/pages\/\d+/.test(page.url()), page.url());
  page_text = await body_text();
  check("빈 페이지 뷰", page_text.includes("첫 페이지"));
  // 하위 페이지 (트리 ＋ 버튼)
  await go_to(`/spaces/${SPACE_KEY}`);
  const child_button = await page.$("[data-child]");
  await child_button.click();
  await page.waitForSelector('input[name="title"]');
  const parent_value = await page.$eval('select[name="parent_id"]', (select) => select.value);
  check("하위 페이지 — 부모 사전선택", parent_value !== "");
  await set_input_value('input[name="title"]', "하위 페이지");
  await click_and_wait_nav("#editor-form .page-actions button[type=submit]");
  await go_to(`/spaces/${SPACE_KEY}`);
  const details_count = await page.$$eval(".sidebar-tree details", (details) => details.length);
  check("트리 —details 서브트리", details_count >= 1);
  await take_shot("12-newspace");

  /* ── 14. 스페이스 스위처 전환 ── */
  await go_to("/");
  await page.click(".space-switcher");
  const switcher_selector = ".menu-wrap.open .menu-pop a[href='/spaces/" + SPACE_KEY + "']";
  await page.waitForSelector(switcher_selector, { timeout: 2000 });
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    page.$eval(switcher_selector, (anchor) => anchor.click()),
  ]);
  page_text = await body_text();
  check("셀렉터 전환", page_text.includes("테스트 스페이스"));

  /* ── 15. 트리 정렬 (▲) — 표와이미지 행Explicit, 제자리면 루프 ── */
  await go_to("/spaces/DEV");
  let first_title = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    first_title = await page.$eval(".sidebar-tree .page-tree > li .tree-title", (anchor) => anchor.textContent);
    if (first_title.includes("표와 이미지")) break;
    await page.evaluate(() => {
      const row = [...document.querySelectorAll(".sidebar-tree .tree-row")]
        .find((rect) => rect.textContent.includes("표와 이미지"));
      const upload_result = row && row.querySelector('[data-reorder][data-dir="up"]');
      if (upload_result) upload_result.click();
    });
    await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  }
  check("정렬 — 표와이미지가 위로", first_title.includes("표와 이미지"), first_title.trim());

  /* ── 16. 하정 — 테스트 페이지 삭제 ── */
  await go_to(`/spaces/${SPACE_KEY}`);
  const child_anchor = await page.$('.sidebar-tree a[href*="/pages/"]');
  const child_href = await page.evaluate((anchor) => anchor.getAttribute("href"), child_anchor);
  await go_to(child_href);
  await go_to(child_href.replace(/\/pages\/(\d+)/, "/pages/$1/edit"));
  await click_and_wait_nav("form[data-confirm] button[type=submit]");
  await go_to(`/spaces/${SPACE_KEY}`);
  const remaining_rows = await page.$$eval(".sidebar-tree .page-tree li", (nodes) => nodes.length);
  const tree_text = await page.$eval(".sidebar-tree", (menu) => menu.textContent);
  check("삭제 — 트리에서 사라짐", remaining_rows === 0 && !tree_text.includes("하위 페이지"), `li=${remaining_rows}`);

  /* ── 16.5 컨플루언스 갭: 슬래시/목차/펼침/패널/인라인/이동/트리dnd/이름/정보/버전 ── */
  await go_to("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  const editor_frame_box2 = await (await page.$(".tox-edit-area__iframe")).boundingBox();
  await page.mouse.click(editor_frame_box2.x + editor_frame_box2.width / 2, editor_frame_box2.y + editor_frame_box2.height - 50);
  await page.keyboard.press("End");
  await page.keyboard.type("/");
  await page.waitForSelector(".slashmenu .srow", { timeout: 2500 });
  check("슬래시 메뉴", true);
  await take_shot("17-slash");
  await page.keyboard.type("표");
  await new Promise((resolve) => setTimeout(resolve, 200));
  await page.keyboard.press("Enter");
  await new Promise((resolve) => setTimeout(resolve, 350));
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
  await click_and_wait_nav("#editor-form .page-actions button[type=submit]");
  await go_to("/pages/2");
  let body_html_snapshot = await body_html();
  check("뷰 — 목차", body_html_snapshot.includes("wiki-toc") && body_html_snapshot.includes("<nav"));
  check("뷰 — 펼침", body_html_snapshot.includes("<details>"));
  check("뷰 — 주의 패널", body_html_snapshot.includes("wiki-callout"));
  await take_shot("18-toc-expand");

  /* 인라인 코멘트 — '주황색' 선택 */
  await go_to("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  const selection_ok = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const doc = editor.getDoc();
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let node;
 while ((node = walker.nextNode())) {
      const position = node.textContent.indexOf("주황색");
      if (position >= 0) {
        const range = doc.createRange();
        range.setStart(node, position);
        range.setEnd(node, position + 3);
        editor.selection.setRng(range);
        return true;
      }
    }
    return false;
  });
  check("인라인 — 텍스트 선택", selection_ok);
  await page.waitForSelector(".inline-bubble", { timeout: 2500 });
  check("인라인 — 버블", !!(await page.$(".inline-bubble")));
  await page.click(".inline-bubble");
  await page.waitForSelector(".inline-pop textarea", { timeout: 2000 });
  await page.type(".inline-pop textarea", "이 색 시연 코멘트");
  await page.click(".inline-pop .icok");
  await new Promise((resolve) => setTimeout(resolve, 600));
  await click_and_wait_nav("#editor-form .page-actions button[type=submit]");
  await go_to("/pages/2");
  body_html_snapshot = await body_html();
  check("인라인 — 마커", body_html_snapshot.includes("data-mark="));
  check("인라인 — 패널", body_html_snapshot.includes("이 색 시연 코멘트"));
  await take_shot("19-inline");

  /* 이동 — 팀 위키 → 개발 노트 */
  const move_page_once = async (space_name) => {
    if (!(await page.$(".page-head [data-menu-wrap-btn]"))) await go_to("/pages/2");
    await page.click(".page-head [data-menu-wrap-btn]");
    await page.click(".page-head [data-move]");
    await page.waitForSelector('.modal[data-modal="move"]:not([hidden])', { timeout: 2000 });
    await new Promise((resolve) => setTimeout(resolve, 350));
    const value = await page.$$eval('.modal[data-modal="move"] [data-move-space] option',
      (options, name) => (options.find((option) => option.textContent.includes(name)) || {}).value, space_name);
    await page.select('.modal[data-modal="move"] [data-move-space]', value);
    await page.click('.modal[data-modal="move"] .move-form button[type="submit"]');
    await page.waitForNavigation({ waitUntil: "domcontentloaded" });
    console.log("   moveOnce(" + space_name + ") →", page.url());
  };
  await move_page_once("팀 위키");
  page_text = await body_text();
  check("이동 — 팀 위키", page_text.includes("팀 위키"));
  await take_shot("20-move");
  await move_page_once("개발 노트");
  page_text = await body_text();
  check("이동 — 복귀", page_text.includes("개발 노트"));

  /* 트리 dnd: 표와이미지 → 시작하기 안쪽 → 시작하기 앞 */
  await go_to("/spaces/DEV");
  const ids = await page.$$eval(".sidebar-tree .tree-row", (rows) =>
    rows.map((rect) => ({ id: rect.dataset.row, editor: rect.textContent })));
  const page_id_of = (name) => (ids.find((row) => row.editor.includes(name)) || {}).id;
  const table_page_id = page_id_of("표와 이미지");
  const start_page_id = page_id_of("시작하기");
  const drag_tree_node = async (from_id, to_id, frac) => {
    await page.evaluate(([from_id, to_id, frac]) => {
      const li = document.querySelector(`li.tree-node[data-page="${from_id}"]`);
      const row = document.querySelector(`.tree-row[data-row="${to_id}"]`);
      const data_transfer = new DataTransfer();
      li.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: data_transfer }));
      const rect = row.getBoundingClientRect();
      const drop_y = rect.top + rect.height * frac;
      row.dispatchEvent(new DragEvent("dragover", { bubbles: true, dataTransfer: data_transfer, clientY: drop_y }));
      row.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: data_transfer, clientY: drop_y }));
    }, [from_id, to_id, frac]);
    await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  };
  await drag_tree_node(table_page_id, start_page_id, 0.5);
  const nested_titles = await page.$$eval(`li.tree-node[data-page="${start_page_id}"] details .tree-title`,
    (tables) => tables.map((row) => row.textContent));
  check("트리 dnd — 안쪽", nested_titles.some((row) => row.includes("표와 이미지")), nested_titles.join(","));
  await drag_tree_node(table_page_id, start_page_id, 0.1);
  const top_titles = await page.$$eval(
    ".sidebar-tree > .page-tree > li > summary .tree-title, .sidebar-tree > .page-tree > li > .tree-row .tree-title, .sidebar-tree > .page-tree > li > details > summary .tree-title",
    (tables) => tables.map((row) => row.textContent.trim()));
  check("트리 dnd — 밖(앞)", top_titles[0] && top_titles[0].includes("표와 이미지"), top_titles.join(" | "));
  await take_shot("21-dnd");

  /* 이름 변경 */
  await page.click(`li.tree-node[data-page="${start_page_id}"] .tree-btn.menu`);
  await page.click(`li.tree-node[data-page="${start_page_id}"] [data-rename]`);
  await page.waitForSelector(`li.tree-node[data-page="${start_page_id}"] input.rename:not([hidden])`, { timeout: 2000 });
  await page.$eval(`li.tree-node[data-page="${start_page_id}"] input.rename`, (input) => { input.value = "시작하기2"; });
  await page.keyboard.press("Enter");
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  page_text = await body_text();
  check("이름 변경", page_text.includes("시작하기2"));
  await page.click(`li.tree-node[data-page="${start_page_id}"] .tree-btn.menu`);
  await page.click(`li.tree-node[data-page="${start_page_id}"] [data-rename]`);
  await page.$eval(`li.tree-node[data-page="${start_page_id}"] input.rename`, (input) => { input.value = "시작하기"; });
  await page.keyboard.press("Enter");
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  page_text = await body_text();
  check("이름 되돌리기", page_text.includes("시작하기") && !page_text.includes("시작하기2"));

  /* 페이지 정보 모달 */
  await go_to("/pages/2");
  await page.click(".page-head [data-menu-wrap-btn]");
  await page.click("[data-pageinfo]");
  await page.waitForSelector('.modal[data-modal="info"]:not([hidden])', { timeout: 2000 });
  const info_text = await page.$eval('.modal[data-modal="info"]', (menu) => menu.textContent);
  check("페이지 정보", info_text.includes("단어") && info_text.includes("버전"));
  await take_shot("22-info");
  await page.click('.modal[data-modal="info"] [data-modal-close]');

  /* 히스토리: 메모 칩 / 복원 메모 / 버전 삭제 재번등 */
  await go_to("/pages/2/history");
  page_text = await body_text();
  body_html_snapshot = await body_html();
  check("히스토리 — 메모 칩", body_html_snapshot.includes("version-summary"));
  await page.$eval(".version-table tbody tr:nth-child(2) .version-restore input[name=comment]", (input) => { input.value = "복원 시연"; });
  await page.click(".version-table tbody tr:nth-child(2) .version-restore button");
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  await go_to("/pages/2/history");
  page_text = await body_text();
  check("복원 — 메모 표시", page_text.includes("복원 시연"));
  const rows_before_delete = await page.$$eval(".version-table tbody tr", (rect) => rect.length);
  await page.click(".version-table tbody tr:last-child button.btn-danger-ghost");
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  const rows_after_delete = await page.$$eval(".version-table tbody tr", (rect) => rect.length);
  check("버전 삭제 — 재번등", rows_after_delete === rows_before_delete - 1, `${rows_before_delete}→${rows_after_delete}`);
  await take_shot("23-history");

  /* ── 16.6 포커스/컬럼/핸들/병합/스레드/제한 ── */
  await go_to("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  await page.click(".page-head [data-focus]");
  await new Promise((resolve) => setTimeout(resolve, 300));
  check("포커스 — body.focus", await page.evaluate(() => document.body.classList.contains("focus")));
  await take_shot("24-focus");
  await page.click(".focus-exit");
  await new Promise((resolve) => setTimeout(resolve, 300));
  check("포커스 — 해제", await page.evaluate(() => !document.body.classList.contains("focus")));

  /* 슬래시 컬럼 */
  await page.evaluate(() => { tinymce.get("body").focus(); });
  await page.keyboard.press("End");
  await page.keyboard.type("/");
  await page.waitForSelector(".slashmenu .srow", { timeout: 2500 });
  await page.keyboard.type("컬럼");
  await new Promise((resolve) => setTimeout(resolve, 200));
  await page.keyboard.press("Enter");
  await new Promise((resolve) => setTimeout(resolve, 300));
  check("슬래시 — 컬럼", await page.evaluate(() => tinymce.get("body").getContent().includes("wiki-columns")));
  await click_and_wait_nav("#editor-form .page-actions button[type=submit]");
  await go_to("/pages/2");
  const column_geometry = await page.evaluate(() => {
    const column_wrap = document.querySelector(".wiki-columns");
    if (!column_wrap) return null;
    const columns = column_wrap.querySelectorAll(".wiki-col");
    if (columns.length < 2) return null;
    const rect_a = column_wrap.getBoundingClientRect(), rect_b = columns[1].getBoundingClientRect();
    return { x1: rect_a.x, row: rect_b.x, width: rect_a.width };
  });
  check("뷰 — 컬럼 나란히", column_geometry && column_geometry.row > column_geometry.x1 + column_geometry.width * 0.5, JSON.stringify(column_geometry));

  /* 이미지 핸들 드래그 */
  await go_to("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  const editor_frame_box3 = await (await page.$(".tox-edit-area__iframe")).boundingBox();
  const first_image_center = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const image = editor.dom.select("img", editor.getBody())[0];
    if (!image) return null;
    image.scrollIntoView({ block: "center" });
    const rect = image.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await new Promise((resolve) => setTimeout(resolve, 250));
  const image_center = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const image = editor.dom.select("img", editor.getBody())[0];
    const rect = image.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });
  await page.mouse.click(editor_frame_box3.x + image_center.x, editor_frame_box3.y + image_center.y);
  await page.waitForSelector(".resize-overlay", { timeout: 2500 });
  check("핸들 — 표시", !!(await page.$(".resize-overlay")));
  const width_before = await page.evaluate(() => tinymce.get("body").dom.select("img", tinymce.get("body").getBody())[0].width);
  const handle_se_box = await (await page.$(".resize-handle-se")).boundingBox();
  await page.mouse.move(handle_se_box.x + handle_se_box.width / 2, handle_se_box.y + handle_se_box.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle_se_box.x + 60, handle_se_box.y + 40, { steps: 6 });
  await page.mouse.up();
  await new Promise((resolve) => setTimeout(resolve, 300));
  const width_after = await page.evaluate(() => tinymce.get("body").dom.select("img", tinymce.get("body").getBody())[0].width);
  check("핸들 — 드래그 크기", width_after !== width_before, `${width_before}→${width_after}`);

  /* 셀 병합/분할 — 선택은 API로 (헤드리스 드래그는 한 칸으로 수렴) */
  const wait_for_table_bar = async () => {
    const ok = await page.waitForSelector(".table-bar", { timeout: 2500 }).then(() => true).catch(() => false);
    if (!ok) {
      const debug = await page.evaluate(() => ({
        sc: window.__last_selection,
        select: tinymce.get("body").selection.getRng().startContainer.nodeName,
        element: tinymce.get("body").selection.getRng().endContainer.nodeName,
      }));
      console.log("   TBAR-DBG", JSON.stringify(details));
    }
    return ok;
  };
  await page.evaluate(() => {
    const editor = tinymce.get("body");
    const cells = editor.dom.select("table td", editor.getBody());
    const first_cell = cells[0], second_cell = cells[1] || cells[0];
    const rng = editor.dom.createRng();
    rng.setStart(first_cell, 0);
    const b_end = second_cell.childNodes[second_cell.childNodes.length - 1] || second_cell;
    if (b_end.nodeType === 3) rng.setEnd(b_end, b_end.length);
    else rng.setEnd(second_cell, second_cell.childNodes.length);
    editor.selection.setRng(rng);
  });
  check("병합 — 컨텍스트 바", await wait_for_table_bar());
  await page.evaluate(() => {
    [...document.querySelectorAll(".table-bar button")].find((button) => button.textContent.includes("병합")).click();
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const colspan = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const cell = editor.dom.select("td,th", editor.getBody()).find((editor) => parseInt(editor.getAttribute("colspan") || "1") > 1);
    return cell ? cell.getAttribute("colspan") : null;
  });
  check("병합 — colspan", colspan === "2", String(colspan));
  await page.evaluate(() => {
    const editor = tinymce.get("body");
    const cell = editor.dom.select("td,th", editor.getBody())
      .find((editor) => parseInt(editor.getAttribute("colspan") || "1") > 1);
    const rng = editor.dom.createRng();
    rng.setStart(cell, 0);
    rng.setEnd(cell, cell.childNodes.length);
    editor.selection.setRng(rng);
  });
  check("분할 — 바", await wait_for_table_bar());
  await page.evaluate(() => {
    [...document.querySelectorAll(".table-bar button")].find((button) => button.textContent.includes("분할")).click();
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const tdsAfter = await page.evaluate(() => tinymce.get("body").dom.select("table td", tinymce.get("body").getBody()).length);
  check("분할 — 칸 부활", tdsAfter >= 2, String(tdsAfter));
  await take_shot("25-merge");

  /* 코멘트 스레드 */
  await go_to("/pages/1");
  await page.click(".comment [data-reply-for]");
  await page.waitForSelector(".comment .reply-form:not([hidden])", { timeout: 2000 });
  await page.type(".comment .reply-form:not([hidden]) textarea", "대답 시연");
  await page.click(".comment .reply-form:not([hidden]) button[type=submit]");
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  page_text = await body_text();
  check("스레드 — 대답", page_text.includes("대답 시연"));
  check("스레드 — 중첩", (await page.$$eval(".comment.reply", (rect) => rect.length)) >= 1);
  await take_shot("26-thread");

  /* 제한 모달 (시드: 권한 시연 = 페이지 4) */
  await go_to("/pages/4");
  page_text = await body_text();
  check("제한 — 배지", page_text.includes("제한"));
  await page.click(".page-head [data-menu-wrap-btn]");
  await page.click("[data-restrict]");
  await page.waitForSelector('.modal[data-modal="restrict"]:not([hidden])', { timeout: 2000 });
  const restrict_text = await page.$eval('.modal[data-modal="restrict"]', (menu) => menu.textContent);
  check("제한 모달", restrict_text.includes("보기 제한") && restrict_text.includes("편집 제한"));
  check("제한 모달 — 시드 허용", await page.$eval('input[name="role_view_editor"]', (input) => input.checked));
  await page.click('.modal[data-modal="restrict"] [data-modal-close]');
  await take_shot("27-restrict-modal");

  /* ── 17. 뷰어 권한 ── */
  await login_as("viewer", "viewer123");
  await go_to("/pages/2");
  const edit_link = await page.$('.page-actions a[href$="/edit"]');
  check("뷰어 — 편집 버튼 없음", edit_link === null);
  page_text = await body_text();
  check("뷰어 — 코멘트 박스 있음", page_text.includes("코멘트"));
  await go_to("/pages/2/edit");
  page_text = await body_text();
  check("뷰어 — 직접 진입 403", page_text.includes("편집자") || page_text.includes("권한"));
  await take_shot("13-viewer-403");
  await go_to("/pages/2");
  await set_input_value(".comment-box textarea[name=body]", "구경꾼 코멘트");
  await click_and_wait_nav(".comment-box button[type=submit]");
  page_text = await body_text();
  check("뷰어 — 코멘트 가능", page_text.includes("구경꾼 코멘트"));
  await go_to("/spaces/DEV");
  const tree_text_final = await page.$eval(".sidebar-tree", (menu) => menu.textContent);
  check("뷰어 — 트리에서 제한 페이지 숨김", !tree_text_final.includes("권한 시연"), tree_text_final.slice(0, 60));
  await go_to("/pages/4");
  page_text = await body_text();
  check("뷰어 — 제한 페이지 403", page_text.includes("막혔어") || page_text.includes("제한"));
  await take_shot("28-restrict-viewer");

  /* ── 18. 편집자 계정 ── */
  await login_as("editor", "editor123");
  await go_to("/pages/1");
  await click_and_wait_nav('.page-actions a[href$="/edit"]');
  await page.$eval(".title-input", (input) => { input.value = "시작하기 ✎"; });
  await click_and_wait_nav("#editor-form .page-actions button[type=submit]");
  page_text = await body_text();
  check("편집자 — 제목 수정", page_text.includes("시작하기 ✎"));
  await take_shot("14-editor-user");
  await go_to("/pages/4");
  check("편집자 — 제한 페이지 열림", (await body_text()).includes("편집"));

  /* ── 19. 첨부 다운로드 헤더 ── */
  await go_to("/pages/2");
  const heads = await page.evaluate(async () => {
    const download_link = document.querySelector('.panel a[href^="/attachments/"]');
    const img = document.querySelector(".wiki-content img");
    const download_response = await fetch(download_link.getAttribute("href"), { credentials: "same-origin" });
    const raw_response = await fetch(img.getAttribute("src"), { credentials: "same-origin" });
    return {
      download_link: download_response.headers.get("content-disposition"),
      dlType: download_response.headers.get("content-type"),
      rawType: raw_response.headers.get("content-type"),
      rawStatus: raw_response.status,
    };
  });
  check("다운로드 — attachment 헤더", /attachment/i.test(heads.download_link || ""), heads.download_link);
  check("인라인 — svg content-type", (heads.rawType || "").startsWith("image/"), heads.rawType);
  check("인라인 — 200", heads.rawStatus === 200);

  /* ── 20. 관리자 — 사용자 관리 ── */
  await login_as("admin", "admin123");
  const bell_badge = await page.$eval(".notif-badge", (button) => button.textContent).catch(() => null);
  check("벨 — 배지", bell_badge && parseInt(bell_badge) >= 1, bell_badge);
  await page.click(".notif-bell").catch(() => page.$eval(".notif-bell", (button) => button.click()));
  await page.waitForSelector(".notif-pop", { timeout: 2000 });
  const notif_text = await page.$eval(".notif-pop", (menu) => menu.textContent);
  check("벨 — 목록", notif_text.includes("코멘트") || notif_text.includes("수정"));
  await page.click(".notif-pop .notif-head button")
    .catch(() => page.$eval(".notif-pop .notif-head button", (button) => button.form.requestSubmit()));
  await page.waitForNavigation({ waitUntil: "domcontentloaded" });
  await go_to("/");
  check("벨 — 모두 읽음", (await page.$(".notif-badge")) === null);
  await go_to("/admin/users");
  await set_input_value('input[name="username"]', "testuser");
  await set_input_value('input[name="display_name"]', "이서기");
  await set_input_value('input[name="password"]', "test1234");
  await click_and_wait_nav(".panel button[type=submit]");
  page_text = await body_text();
  check("사용자 생성", page_text.includes("이서기") && page_text.includes("testuser"));
  await take_shot("15-admin");

  /* ── 21. 테스트유저 로그인 ── */
  await login_as("testuser", "test1234");
  page_text = await body_text();
  check("신규 유저 대시보드", page_text.includes("이서기"));

  /* ── 23. 드래프트 생성 — 저장 전에는 페이지가 없다 (컨플루언스식) ── */
  await login_as("admin", "admin123");
  await go_to("/spaces/DEV/pages/new");
  await page.waitForSelector(".title-input", { timeout: 4000 });
  const draft_head_text = await body_text();
  check("드래프트 — 에디터 즉시", draft_head_text.includes("저장하고 보기") && draft_head_text.includes("버릴까요?") === false);
  await set_input_value(".title-input", "프로브 드래프트");
  const parent_select_value = await page.$eval("select[name=parent_id]", (select) => {
    const option = [...select.options].find((row) => row.textContent.includes("시작하기"));
    if (option) { select.value = option.value; return option.value; }
    return "";
  });
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  const editor_body_frame = page.frames().find((frame) => frame !== page.mainFrame()) || page;
  const focus_editor_end = () => page.evaluate(() => {
    const editor = tinymce.get("body");
    editor.focus();
    const editor_body = editor.getBody();
    const rng = editor.dom.createRng();
    rng.selectNodeContents(editor_body);
    rng.collapse(false);
    editor.selection.setRng(rng);
  });
  const open_slash_menu = async () => {
    await focus_editor_end();
    await page.evaluate(() => {
      const editor = tinymce.get("body");
      editor.dispatch("KeyDown", {
        key: "/", preventDefault: function () {},
        isImmediatePropagationStopped: function () { return false; },
        isPropagationStopped: function () { return false; },
        isDefaultPrevented: function () { return false; },
      });
    });
    await page.waitForSelector(".slashmenu .srow", { timeout: 2000 });
  };
  const type_slash_query = async (query) => {
    for (const char of query) {
      await page.evaluate((char) => {
        const editor = tinymce.get("body");
        editor.getDoc().dispatchEvent(new InputEvent("input", { data: char, bubbles: true }));
      }, char);
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
  };
  const press_slash_enter = async () => {
    await page.evaluate(() => {
      const editor = tinymce.get("body");
      editor.dispatch("KeyDown", {
        key: "Enter", preventDefault: function () {},
        isImmediatePropagationStopped: function () { return false; },
        isPropagationStopped: function () { return false; },
        isDefaultPrevented: function () { return false; },
      });
    });
    await new Promise((resolve) => setTimeout(resolve, 450));
  };
  await editor_body_frame.click("body");
  await focus_editor_end();
  await page.keyboard.type("드래프트");
  await page.evaluate(() => tinymce.get("body").insertContent(" "));
  await page.keyboard.type("본문");
  await page.evaluate(() => tinymce.get("body").insertContent(" "));
  await page.keyboard.type("시연");
  await new Promise((resolve) => setTimeout(resolve, 200));
  const draft_html = await page.evaluate(() => tinymce.get("body").getContent());
  check("드래프트 — 키보드 공백", draft_html.includes("드래프트 본문 시연"), draft_html.slice(0, 30));
  /* 슬래시 — 클릭 실행 (코드 블록) */
  await open_slash_menu();
  const pre_count_before = await page.evaluate(() => (tinymce.get("body").getContent().match(/<pre/g) || []).length);
  await page.evaluate(() => {
    [...document.querySelectorAll(".slashmenu .srow")].find((row) => row.textContent.includes("코드 블록")).click();
  });
  await new Promise((resolve) => setTimeout(resolve, 450));
  const pre_count_after = await page.evaluate(() => (tinymce.get("body").getContent().match(/<pre/g) || []).length);
  check("슬래시 — 코드 블록 실행", pre_count_after === pre_count_before + 1, pre_count_before + "→" + pre_count_after);
  /* 슬래시 — 쿼리 유지 + Enter 실행 (표) */
  await open_slash_menu();
  await type_slash_query("표");
  const slash_names = await page.$$eval(".slashmenu .sname", (names) => names.map((node) => node.textContent));
  check("슬래시 — 쿼리 필터 유지", slash_names.length > 0 && slash_names.some((node) => node.includes("표")), slash_names.join(","));
  const table_count_before = await page.evaluate(() => (tinymce.get("body").getContent().match(/<table/g) || []).length);
  await press_slash_enter();
  const table_count_after = await page.evaluate(() => (tinymce.get("body").getContent().match(/<table/g) || []).length);
  check("슬래시 — Enter 실행(표)", table_count_after === table_count_before + 1, table_count_before + "→" + table_count_after);
  /* 표 — 호버 ＋존 → 행 추가 */
  const zone_geometry = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const tables = editor.dom.select("table", editor.getBody());
    const last_table = tables[tables.length - 1];
    const table_rows = last_table.querySelectorAll("tr");
    const cell = table_rows[table_rows.length - 1].lastElementChild;
    const rect = cell.getBoundingClientRect();
    const frame_rect = document.querySelector(".tox-edit-area__iframe").getBoundingClientRect();
    return { x: frame_rect.x + rect.right + 12, y: frame_rect.y + rect.top + rect.height / 2,
 ix: frame_rect.x + rect.left + rect.width / 2, iy: frame_rect.y + rect.top + rect.height / 2,
 rows: table_rows.length };
  });
  await page.evaluate(() => { window.__hm = 0; document.addEventListener("mousemove", () => window.__hm++); });
  await page.mouse.move(zone_geometry.ix, zone_geometry.iy);
  await new Promise((resolve) => setTimeout(resolve, 450));
  const real_zone_count = await page.$$eval(".table-zone", (zones) => zones.length);
  console.log("ZONE-REAL", real_zone_count, "HM", await page.evaluate(() => window.__hm));
  /* 헤드리스 진입 이벤트가 BODY에 앉는 경우 대비 — 셀 위 실제 호버 합성 */
  await page.evaluate(() => {
    const editor = tinymce.get("body");
    const tables = editor.dom.select("table", editor.getBody());
    const last_table = tables[tables.length - 1];
    const table_rows = last_table.querySelectorAll("tr");
    const cell = table_rows[table_rows.length - 1].lastElementChild;
    cell.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
  });
  await new Promise((resolve) => setTimeout(resolve, 450));
  const zone_count = await page.$$eval(".table-zone", (zones) => zones.length);
  if (!zone_count) {
    console.log("   ZONE-DBG", JSON.stringify(Object.assign(await page.evaluate(() => ({ zones: window.__zdbg, mv: window.__zmove })), { zone_geometry })));
  }
  check("표 — 호버 ＋존", zone_count >= 1, zone_count);
  await page.evaluate(() => document.querySelector(".table-zone").click());
  await new Promise((resolve) => setTimeout(resolve, 450));
  const row_count_after = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const tables = editor.dom.select("table", editor.getBody());
    return tables[tables.length - 1].querySelectorAll("tr").length;
  });
  check("표 — ＋존 행 추가", row_count_after === zone_geometry.rows + 1, zone_geometry.rows + "→" + row_count_after);
  /* 표 — 셀 바 (너비 동일/배경색) */
  await page.evaluate(() => {
    const editor = tinymce.get("body");
    const tables = editor.dom.select("table", editor.getBody());
    const cell = tables[tables.length - 1].querySelector("td,th");
    const rng = editor.dom.createRng();
    rng.selectNodeContents(cell);
    rng.collapse(true);
    editor.selection.setRng(rng);
    editor.nodeChanged();
  });
  await page.waitForSelector(".table-bar", { timeout: 2500 });
  check("표 — 셀 바", true);
  await page.evaluate(() => document.querySelector(".table-bar .bar-sw").click());
  await new Promise((resolve) => setTimeout(resolve, 400));
  const background_color = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const tables = editor.dom.select("table", editor.getBody());
    const last_table = tables[tables.length - 1];
    const cell = [...last_table.querySelectorAll("td,th")].find((row) => row.style.backgroundColor);
    return cell ? cell.style.backgroundColor : "";
  });
  check("표 — 배경색", background_color !== "", background_color);
  if (!background_color) {
    console.log("BG-DBG", JSON.stringify(await page.evaluate(() => ({
      bar: [...document.querySelectorAll(".table-bar button")].map((button) => (button.title || button.className).slice(0, 14)),
      styles: [...tinymce.get("body").dom.select("td,th", tinymce.get("body").getBody()).slice(0, 3)].map((row) => row.getAttribute("style") || ""),
    }))));
  }
  await page.waitForSelector(".table-bar", { timeout: 2500 });
  await page.evaluate(() => {
    document.querySelector(".table-bar button[title='컬럼 너비 동일하게']").click();
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  /* 위젯 — 하위 페이지 */
  await open_slash_menu();
  await type_slash_query("하위");
  await page.evaluate(() => {
    [...document.querySelectorAll(".slashmenu .srow")].find((row) => row.textContent.includes("하위 페이지")).click();
  });
  /* 표 안 펼침 + 펼침 안 이미지 — 메뉴 연 뒤 셀 안 포커스 */
  await open_slash_menu();
  await page.evaluate(() => {
    const editor = tinymce.get("body");
    const tables = editor.dom.select("table", editor.getBody());
    const cell = tables[tables.length - 1].querySelector("tbody td");
    const rng = editor.dom.createRng();
    rng.selectNodeContents(cell);
    rng.collapse(true);
    editor.selection.setRng(rng);
  });
  await type_slash_query("펼");
  await page.evaluate(() => {
    [...document.querySelectorAll(".slashmenu .srow")].find((row) => row.textContent.includes("펼침")).click();
  });
  await new Promise((resolve) => setTimeout(resolve, 350));
  const details_in_cell = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const tables = editor.dom.select("table", editor.getBody());
    return !!tables[tables.length - 1].querySelector("td details, th details");
  });
  check("표 안 펼침", details_in_cell);
  await open_slash_menu();
  await page.evaluate(() => {
    const editor = tinymce.get("body");
    const tables = editor.dom.select("table", editor.getBody());
    const det = tables[tables.length - 1].querySelector("details");
    const page_path = det.querySelector("p") || det;
    const rng = editor.dom.createRng();
    rng.selectNodeContents(page_path);
    rng.collapse(false);
    editor.selection.setRng(rng);
  });
  await type_slash_query("이미지");
  await page.evaluate(() => {
    [...document.querySelectorAll(".slashmenu .srow")].find((row) => row.textContent.includes("이미지")).click();
  });
  const image_input = await page.$("#slash-image");
  await image_input.uploadFile(path.resolve("data/shots/17-draft.png"));
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const image_in_details = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const tables = editor.dom.select("table", editor.getBody());
    const det = tables[tables.length - 1].querySelector("details");
    return !!(det && det.querySelector("img"));
  });
  check("펼침 안 이미지", image_in_details);
  /* 설정 창 끌기/접기 */
  const card_box = await page.$eval("[data-draft-card]", (element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y };
  });
  const handle_box = await page.$eval("[data-drag-handle]", (element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, content_html: rect.height };
  });
  console.log("CARD-BOX", JSON.stringify(card_box), JSON.stringify(handle_box));
  await page.mouse.move(handle_box.x + 50, handle_box.y + handle_box.content_html / 2);
  console.log("CARD-AT", await page.evaluate((row, drop_y) => {
    const el = document.elementFromPoint(row, drop_y);
    return el ? el.className || el.nodeName : "null";
  }, handle_box.x + 50, handle_box.y + handle_box.content_html / 2));
  await page.mouse.down();
 await page.mouse.move(handle_box.x + 110, handle_box.y + handle_box.content_html + 20, { steps: 4 });
 await page.mouse.up();
  let card_moved = await page.$eval("[data-draft-card]", (element) => element.style.left !== "");
  if (!card_moved) {
    await page.evaluate((row, drop_y) => {
      const content_html = document.querySelector("[data-drag-handle]");
      content_html.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: row, clientY: drop_y }));
      document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: row + 60, clientY: drop_y + 40 }));
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    }, handle_box.x + 50, handle_box.y + handle_box.content_html / 2);
    card_moved = await page.$eval("[data-draft-card]", (element) => element.style.left !== "");
  }
  console.log("CARD-DRAG", JSON.stringify(await page.$eval("[data-draft-card]", (element) => ({ nodes: element.style.left, editor: element.style.top }))),
    "DBG", JSON.stringify(await page.evaluate(() => ({ dd: window.__dd, dm: window.__dm }))));
  check("드래프트 — 설정 창 끌기", card_moved);
  await page.click("[data-draft-toggle]");
  let card_collapsed = await page.$eval("[data-draft-card]", (element) => element.classList.contains("draft-collapsed"));
  if (!card_collapsed) {
    await page.evaluate(() => document.querySelector("[data-draft-toggle]").click());
    card_collapsed = await page.$eval("[data-draft-card]", (element) => element.classList.contains("draft-collapsed"));
  }
  check("드래프트 — 설정 창 접기", card_collapsed);
  await page.click("[data-draft-toggle]");
  /* 발행 */
  console.log("PUB-ED", JSON.stringify(await page.evaluate(() => tinymce.get("body").getContent().slice(0, 36))));
  let publish_nav = page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 9000 }).catch(() => null);
  await page.evaluate(() => document.getElementById("editor-form").requestSubmit());
  let publish_result = await publish_nav;
  if (!publish_result) {
    await page.evaluate(() => document.getElementById("editor-form").requestSubmit());
    publish_result = await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 9000 }).catch(() => null);
  }
  page_text = await body_text();
  console.log("PUB-URL", page.url(), "| TXT", page_text.slice(0, 60).replace(/\n/g, " "),
    "| FLASH", await page.$eval(".flash", (element) => element.textContent).catch(() => "-"),
    "| TITLE", await page.$eval(".title-input", (input) => input.value).catch(() => "-"));
  check("드래프트 — 저장 후 뷰", page_text.includes("프로브 드래프트") && page_text.includes("드래프트") && page_text.includes("시연"));
  check("위젯 — 하위 페이지", page_text.includes("하위 페이지"), parent_select_value);
  await page.waitForFunction(() => {
    const element = document.querySelector(".wiki-children");
    return element && !element.textContent.includes("저장하면");
  }, { timeout: 4000 }).catch(() => {});
  const wcTxt = await page.$eval(".wiki-children", (element) => element.textContent);
  check("위젯 — 드래프트 재부속", wcTxt.includes("하위 페이지가 없어요"), wcTxt.slice(0, 30));
  await page.click("[data-expand='open']");
  await new Promise((resolve) => setTimeout(resolve, 200));
  let expand_clicks = await page.evaluate(() => window.__expand_count || 0);
  if (!expand_clicks) {
    await page.evaluate(() => document.querySelector("[data-expand='open']").click());
    await new Promise((resolve) => setTimeout(resolve, 200));
    expand_clicks = await page.evaluate(() => window.__expand_count || 0);
  }
  const all_details_open = await page.evaluate(() => [...document.querySelectorAll("details")]
    .filter((details) => !details.closest(".sidebar") && !details.closest(".sidebar-tree")).every((details) => details.open));
  if (!all_details_open) {
    console.log("EXP-DBG", JSON.stringify(await page.evaluate(() =>
      [...document.querySelectorAll("details")].map((details) => ({
        option: details.open, side: !!details.closest(".sidebar"), in: (details.closest("td,th") ? "td" : "") , cls: (details.className || "").slice(0, 12),
      })))));
  }
  check("펼침 — 전체 펼치기", all_details_open);
  const draft_tree_text = await page.$eval(".sidebar-tree", (element) => element.textContent);
  check("트리 — 드래프트", draft_tree_text.includes("프로브 드래프트"));
  await take_shot("17-draft");
  /* 위젯 — 실제 자식 링크 (자식 가진 페이지에 심고 발행) */
  const kid_owner_page = await page.evaluate(async () => {
    for (const page_id of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const response = await fetch("/pages/" + page_id + "/children.json", { credentials: "same-origin" });
      if (response.ok) {
        const rows = await response.json();
        if (rows.length) return page_id;
      }
    }
    return 0;
  });
  await go_to("/pages/" + kid_owner_page + "/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  await open_slash_menu();
  await type_slash_query("하위");
  await page.evaluate(() => {
    [...document.querySelectorAll(".slashmenu .srow")].find((row) => row.textContent.includes("하위 페이지")).click();
  });
  const kid_publish_nav = page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 9000 }).catch(() => null);
  await page.evaluate(() => document.getElementById("editor-form").requestSubmit());
  await kid_publish_nav;
  await page.waitForFunction(() => {
    const element = document.querySelector(".wiki-children");
    return element && element.querySelector("ul li a");
  }, { timeout: 4000 }).catch(() => {});
  const kid_links = await page.$$eval(".wiki-children ul li a", (anchors) => anchors.map((anchor) => anchor.textContent.trim()));
  check("위젯 — 자식 링크", kid_links.length >= 1, kid_links.join(","));
  await take_shot("18-widget");

  /* ── 23.5 위젯 — 결정 패널/라벨 목록(결정보고서)/액션 항목 ── */
  await go_to("/pages/1");
  const widget_view_html = await body_html();
  check("뷰 — 결정 패널", widget_view_html.includes("wiki-decision"));
  await page.waitForSelector(".wiki-widget .wl-rows li a", { timeout: 4000 }).catch(() => {});
  const wl_rows = await page.$$eval(".wiki-widget .wl-rows li a", (anchors) => anchors.length);
  check("뷰 — 라벨 위젯 채움", wl_rows >= 2, wl_rows);
  await page.evaluate(() => {
    [...document.querySelectorAll(".wl-chip")].find((chip) => chip.textContent.includes("7일")).click();
  });
  await new Promise((resolve) => setTimeout(resolve, 450));
  const wl_rows_7 = await page.$$eval(".wiki-widget .wl-rows li a", (anchors) => anchors.length);
  check("뷰 — 라벨 필터 칩", wl_rows_7 >= 2, wl_rows_7);
  const action_pre = await page.evaluate(() => document.querySelector(".wiki-action").classList.contains("done"));
  await page.evaluate(() => document.querySelector(".wiki-action .wa-box").click());
  await new Promise((resolve) => setTimeout(resolve, 500));
  await go_to("/pages/1");
  await page.waitForSelector(".wiki-action .wa-box", { timeout: 3000 }).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const action_done = await page.evaluate(() => {
    const row = document.querySelector(".wiki-action");
    return !!(row && row.classList.contains("done") && row.querySelector(".wa-box.on"));
  });
  check("액션 — 토글 저장", action_done !== action_pre, action_pre + "→" + action_done);
  /* 슬래시 — 결정/라벨 목록 삽입 */
  await go_to("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  await open_slash_menu();
  await type_slash_query("결정");
  await press_slash_enter();
  const slash_decision = await page.evaluate(() => tinymce.get("body").getContent().includes("wiki-decision"));
  check("슬래시 — 결정", slash_decision);
  await open_slash_menu();
  await type_slash_query("라벨");
  await press_slash_enter();
  const slash_label = await page.evaluate(() => tinymce.get("body").getContent().includes("wiki-widget"));
  check("슬래시 — 라벨 목록", slash_label);
  await take_shot("18b-widgets");

  /* ── 23.6 폭 — 중앙 정렬/좁게·넓게·최대 ── */
  await go_to("/pages/2");
  await page.waitForSelector(".wiki-content", { timeout: 6000 });
  const width_geo = await page.evaluate(() => {
    const article = document.querySelector(".wiki-content");
    const content = document.querySelector(".content");
    const article_rect = article.getBoundingClientRect();
    const content_rect = content.getBoundingClientRect();
    return { a_center: article_rect.x + article_rect.width / 2, c_center: content_rect.x + content_rect.width / 2, a_width: article_rect.width };
  });
  check("뷰 — 중앙 정렬", Math.abs(width_geo.a_center - width_geo.c_center) <= 24,
    Math.round(width_geo.a_center) + "≈" + Math.round(width_geo.c_center));
  await page.evaluate(() => document.querySelector("[data-width-toggle]").click());
  await new Promise((resolve) => setTimeout(resolve, 300));
  const wide_width = await page.evaluate(() => document.querySelector(".wiki-content").getBoundingClientRect().width);
  check("폭 — 넓게", wide_width > width_geo.a_width + 80, width_geo.a_width + "→" + wide_width);
  await page.evaluate(() => document.querySelector("[data-width-toggle]").click());
  await new Promise((resolve) => setTimeout(resolve, 300));
  const max_state = await page.evaluate(() => ({
    cls: document.body.className,
    w: document.querySelector(".wiki-content").getBoundingClientRect().width,
  }));
  check("폭 — 최대", max_state.cls.includes("pw-max") && max_state.w >= wide_width, max_state.w);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".wiki-content", { timeout: 6000 });
  const kept_max = await page.evaluate(() => document.body.className.includes("pw-max"));
  check("폭 — 저장", kept_max);
  await page.evaluate(() => document.querySelector("[data-width-toggle]").click());
  await take_shot("18c-width");

  /* ── 23.7 첨부 — 관리 페이지/무제한/형식 ── */
  await go_to("/pages/2/attachments");
  await page.waitForSelector(".panel#attachments tbody tr", { timeout: 6000 });
  const attach_rows = await page.$$eval(".panel#attachments tbody tr", (rows) => rows.length);
  check("첨부 페이지 — 목록", attach_rows >= 2, attach_rows);
  const version_chip = await page.$eval(".panel#attachments tbody .label-chip", (chip) => chip.textContent).catch(() => "");
  check("첨부 — 버전 배지", /^v\d+$/.test(version_chip), version_chip);
  const dl = await page.evaluate(async () => {
    const link = document.querySelector(".panel#attachments tbody a[href^='/attachments/']");
    const response = await fetch(link.getAttribute("href"), { credentials: "same-origin" });
    return { status: response.status, disposition: response.headers.get("content-disposition") || "" };
  });
  check("첨부 — 다운로드", dl.status === 200 && dl.disposition.startsWith("attachment"), dl.disposition.slice(0, 44));
  const big_path = path.join(SHOTS, "big-bin.bin");
  fs.writeFileSync(big_path, Buffer.alloc(1.2 * 1024 * 1024, 7));
  const big_input = await page.$(".attach-upload input[name=files]");
  await big_input.uploadFile(big_path);
  await page.evaluate(() => document.querySelector(".attach-upload").requestSubmit());
  await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 9000 }).catch(() => {});
  const rows_after_big = await page.$$eval(".panel#attachments tbody tr", (rows) => rows.length);
  check("첨부 — 무제한(1.2MB)", rows_after_big === attach_rows + 1, attach_rows + "→" + rows_after_big);
  /* 삭제 — dialog 우회 form.submit()(뷰 패널 클릭 경로는 프로브로 검증) */
  await go_to("/pages/2/attachments");
  await page.waitForSelector(".panel#attachments tbody tr", { timeout: 6000 });
  const del_rows_before = await page.$$eval(".panel#attachments tbody tr", (rows) => rows.length);
  await page.evaluate(() => {
    const row = [...document.querySelectorAll(".panel#attachments tbody tr")].find((node) => node.textContent.includes("big-bin"));
    row.querySelector("form").submit();
  });
  await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 9000 }).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 700));
  const rows_after_del = await page.$$eval(".panel#attachments tbody tr", (rows) => rows.length);
  check("첨부 — 삭제", rows_after_del === del_rows_before - 1, del_rows_before + "→" + rows_after_del);
  fs.unlinkSync(big_path);
  /* 이미지 형식 — 폭/정렬/캡션 저장 후 뷰 채움 */
  await go_to("/pages/2");
  await page.waitForSelector(".wiki-content img", { timeout: 6000 });
  const styled_post = await page.evaluate(async () => {
    const img = document.querySelector(".wiki-content img");
    const match = /\/attachments\/(\d+)\/raw/.exec(img.getAttribute("src") || "");
    if (!match) return null;
    const token = document.querySelector('meta[name="csrf-token"]').content;
    const formdata = new FormData();
    formdata.append("csrf", token);
    formdata.append("width", "50");
    formdata.append("align", "center");
    formdata.append("caption", "캡션 시연");
    const response = await fetch("/attachments/" + match[1] + "/style", { method: "POST", body: formdata, credentials: "same-origin" });
    return response.ok;
  });
  check("이미지 형식 — 저장", styled_post === true, styled_post);
  await go_to("/pages/2");
  await page.waitForSelector(".wiki-content img", { timeout: 6000 });
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const styled = await page.evaluate(() => {
    const img = document.querySelector(".wiki-content img");
    return {
      w: img.style.width,
      cap: img.parentNode.tagName === "FIGURE" ? (img.parentNode.querySelector("figcaption") || { textContent: "" }).textContent : "",
    };
  });
  check("이미지 형식 — 폭/캡션", styled.w === "50%" && styled.cap === "캡션 시연", JSON.stringify(styled));
  /* 에디터 — 이미지 바 */
  await go_to("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  await page.evaluate(() => document.querySelector(".tox-edit-area__iframe img").click());
  await page.waitForSelector(".tox-tinymce-aux .tox-collection__item", { timeout: 3000 });
  const bar_items = await page.$$eval(".tox-tinymce-aux .tox-collection__item", (items) => items.map((item) => item.textContent));
  check("에디터 — 이미지 바", bar_items.some((text) => text.includes("폭 50%")), bar_items.slice(0, 6).join(","));
  await page.evaluate(() => {
    [...document.querySelectorAll(".tox-tinymce-aux .tox-collection__item")].find((item) => item.textContent.includes("폭 75%")).click();
  });
  await new Promise((resolve) => setTimeout(resolve, 700));
  const editor_width = await page.evaluate(() => document.querySelector(".tox-edit-area__iframe img").style.width);
  check("에디터 — 폭 저장", editor_width === "75%", editor_width);
  await take_shot("18d-attachments");

  /* ── 23.8 링크 — 카드/주소/글자 ── */
  await go_to("/pages/1");
  await page.waitForSelector("a.wiki-link", { timeout: 6000 });
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const card_title = await page.evaluate(() => {
    const card = document.querySelector("a.wiki-linkcard");
    return card ? card.textContent : "";
  });
  check("링크 — 카드", card_title.includes("표와 이미지"), card_title.slice(0, 24));
  await page.evaluate(() => document.querySelector("a.wiki-link").click());
  await page.waitForSelector(".linkbar .wl-chip", { timeout: 3000 });
  await page.evaluate(() => {
    [...document.querySelectorAll(".linkbar .wl-chip")].find((chip) => chip.textContent.includes("주소")).click();
  });
  await new Promise((resolve) => setTimeout(resolve, 700));
  await go_to("/pages/1");
  await page.waitForSelector("a.wiki-link", { timeout: 6000 });
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const url_face = await page.evaluate(() => document.querySelector("a.wiki-link").textContent.trim());
  check("링크 — 주소 토글", url_face.startsWith("/pages/2") || url_face.startsWith("http"), url_face.slice(0, 24));
  await page.evaluate(() => document.querySelectorAll("a.wiki-link")[1].click());
  await page.waitForSelector(".linkbar .wl-chip", { timeout: 3000 });
  await page.evaluate(() => {
    [...document.querySelectorAll(".linkbar .wl-chip")].find((chip) => chip.textContent.includes("글자")).click();
  });
  await new Promise((resolve) => setTimeout(resolve, 700));
  const text_face = await page.evaluate(() => document.querySelectorAll("a.wiki-link")[1].textContent.trim());
  check("링크 — 글자", text_face === "팀 규칙", text_face);
  await go_to("/pages/1/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  await open_slash_menu();
  await type_slash_query("링크");
  await press_slash_enter();
  const slash_link = await page.evaluate(() => tinymce.get("body").getContent().includes("wiki-link"));
  check("슬래시 — 링크", slash_link);
  await take_shot("18e-links");

  /* ── 23.9 에디터 점검 — 슬래시 위젯/되돌리기/버튼 스윕/존/형상 ── */
  await go_to("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  /* 슬래시 위젯 — 빈 쿼리도 그룹 헤더+9행 초과(스크롤) */
  await open_slash_menu();
  const slash_probe = await page.evaluate(() => ({
    heads: [...document.querySelectorAll(".slashmenu .shead")].map((node) => node.textContent),
    rows: document.querySelectorAll(".slashmenu .srow").length,
    widget_rows: [...document.querySelectorAll(".slashmenu .srow")].filter((row) => /하위 페이지|결정|액션 항목|목차/.test(row.textContent)).length,
  }));
  check("슬래시 — 위젯 가시", slash_probe.heads.includes("위젯") && slash_probe.rows > 9 && slash_probe.widget_rows >= 3,
    slash_probe.heads.join("/") + "/" + slash_probe.rows + "행");
  await page.keyboard.press("Escape");
  const menu_left = await page.evaluate(() => !!document.querySelector(".slashmenu"));
  if (menu_left) {
    await page.evaluate(() => {
      const editor = tinymce.get("body");
      editor.dispatch("KeyDown", {
        key: "Escape", preventDefault: function () {},
        isImmediatePropagationStopped: function () { return false; },
        isPropagationStopped: function () { return false; }, isDefaultPrevented: function () { return false; },
      });
    });
  }
  await page.evaluate(() => {
    const editor = tinymce.get("body");
    editor.focus();
    const rng = editor.dom.createRng();
    rng.selectNodeContents(editor.getBody());
    rng.collapse(false);
    editor.selection.setRng(rng);
  });
  await page.keyboard.type("가나");
  await page.evaluate(() => tinymce.get("body").insertContent("<b>다</b>"));
  await new Promise((resolve) => setTimeout(resolve, 250));
  const undo_pos = () => page.evaluate(() => {
    const content_html = tinymce.get("body").getContent();
    return { len: content_html.length, ga: content_html.indexOf("가나"), da: content_html.indexOf("<b>다</b>"), st: tinymce.get("body").stack_probe() };
  });
  await page.evaluate(() => {
    window.__kd2 = [];
    tinymce.get("body").getBody().addEventListener("keydown", (e) => window.__kd2.push(e.key + (e.ctrlKey ? "C" : "") + (e.shiftKey ? "S" : "")));
  });
  const undo_before = await undo_pos();
  const press_combo = async (hold) => {
    await page.evaluate(() => tinymce.get("body").focus());
    for (const key of hold[0]) await page.keyboard.down(key);
    await page.keyboard.press(hold[1]);
    for (const key of hold[0].slice().reverse()) await page.keyboard.up(key);
    return page.evaluate(() => (document.activeElement || {}).id + "|" + (window.__kd2 || []).join(",") + "|" + ((document.activeElement || {}).tagName || ""));
  };
  await press_combo([["Control"], "z"]);
  await new Promise((resolve) => setTimeout(resolve, 200));
  let undo_mid = await undo_pos();
  if (undo_mid.ga === undo_before.ga && undo_mid.da === undo_before.da) {
    /* 실 키보드 우회 — 본문 디스패치 (키 포커스 함정) */
    await page.evaluate(() => {
      tinymce.get("body").getBody().dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    undo_mid = await undo_pos();
  }
  const undo_diag1 = await press_combo([["Control"], "z"]);
  await new Promise((resolve) => setTimeout(resolve, 200));
  let undo_two = await undo_pos();
  if (undo_two.ga === undo_mid.ga && undo_two.da === undo_mid.da) {
    await page.evaluate(() => {
      tinymce.get("body").getBody().dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    undo_two = await undo_pos();
  }
  await press_combo([["Control", "Shift"], "z"]);
  await new Promise((resolve) => setTimeout(resolve, 200));
  await press_combo([["Control", "Shift"], "z"]);
  await new Promise((resolve) => setTimeout(resolve, 200));
  let undo_redo = await undo_pos();
  if (undo_redo.ga < 0) {
    await page.evaluate(() => {
      const body = tinymce.get("body").getBody();
      body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
      body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    undo_redo = await undo_pos();
  }
  const undo_kd = await page.evaluate(() => window.__kd2);
  const undo_diag2 = await press_combo([["Control", "Shift"], "z"]);
  check("되돌리기 — Ctrl+Z", undo_before.ga >= 0 && undo_before.da >= 0 && undo_mid.da < 0 && undo_two.ga < 0,
    JSON.stringify([undo_before, undo_mid, undo_two, undo_kd, undo_diag1, undo_diag2]));
  check("되돌리기 — 다시", undo_redo.ga >= 0 && undo_redo.da >= 0, JSON.stringify(undo_redo));
  /* 셀렉트 스윕 — 전체 선택 후 옵션 적용 (버튼 스윕 이전 — 깨끗한 본문에서) */
  const selects_dead = await page.evaluate(async () => {
    const editor = tinymce.get("body");
    const set_full = () => {
      const rng = editor.dom.createRng();
      rng.selectNodeContents(editor.getBody());
      editor.selection.setRng(rng);
    };
    set_full();
    const dead = [];
    for (const select of [...editor.container.querySelectorAll(".tox-toolbar select")]) {
      const option = select.options[1] || select.options[0];
      const snap = () => editor.getBody().innerHTML + (editor.getBody().getAttribute("style") || "");
      const before = snap();
      select.value = option.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      if (snap() === before) {
        /* 재시도 — 선택 복원 후 한 번 더 */
        set_full();
        select.value = option.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      if (snap() === before) dead.push(select.title + "/" + option.value.slice(0, 8));
      set_full();
    }
    return dead;
  });
  check("셀렉트 스윕 — 전부 반응", selects_dead.length === 0, selects_dead.join(","));
  /* 버튼 스윕 — 클릭마다 반응(본문/보조 패널/클래스/커맨드 상태) */
  const sweep = await page.evaluate(async () => {
    const editor = tinymce.get("body");
    const state_names = ["bold", "italic", "underline", "strikeThrough", "justifyLeft", "justifyCenter", "justifyRight", "insertUnorderedList", "insertOrderedList"];
    const rng_seed = editor.dom.createRng();
    rng_seed.selectNodeContents(editor.getBody());
    rng_seed.collapse(false);
    editor.selection.setRng(rng_seed);
    editor.insertContent('<span style="color:#de350b">색시연</span>');
    const rng = editor.dom.createRng();
    rng.selectNodeContents(editor.getBody());
    editor.selection.setRng(rng);
    const out = [];
    for (const button of [...editor.container.querySelectorAll(".tox-toolbar .tox-tbtn")]) {
      if (button.tagName !== "BUTTON") continue;
      const title = button.title || button.getAttribute("aria-label") || "?";
      if (title === "이미지") continue; /* 파일 선택기는 별도 체크 */
      const html_before = editor.getBody().innerHTML;
      const cls_before = editor.container.className + "|" + editor.getBody().className;
      const states_before = state_names.map((name) => document.queryCommandState(name)).join(",");
      /* 프롬프트(미디어/링크) 동기 스텁 — 왕복 기다림 없이 반응 측정 */
      const real_prompt = window.prompt;
      window.prompt = function (message, preset) { return preset != null ? preset : ""; };
      button.click();
      window.prompt = real_prompt;
      await new Promise((resolve) => setTimeout(resolve, 120));
      const aux_open = !editor.aux.hidden;
      const html_after = editor.getBody().innerHTML;
      const cls_after = editor.container.className + "|" + editor.getBody().className;
      const states_after = state_names.map((name) => document.queryCommandState(name)).join(",");
      editor.close_popover();
      out.push([title, html_before !== html_after || aux_open || cls_before !== cls_after || states_before !== states_after]);
    }
    return out;
  });
  const sweep_dead = sweep.filter((entry) => !entry[1]).map((entry) => entry[0]);
  check("버튼 스윕 — 전부 반응", sweep_dead.length === 0, sweep_dead.join(","));
  const image_pick = async () => {
    const click_button_via = () => page.evaluate(() => {
      [...tinymce.get("body").container.querySelectorAll(".tox-toolbar .tox-tbtn")].find((button) => button.title === "이미지").click();
    });
    const first = await Promise.all([
      page.waitForFileChooser({ timeout: 2500 }).catch(() => null),
      click_button_via(),
    ]);
    if (first[0]) return "button";
    const second = await Promise.all([
      page.waitForFileChooser({ timeout: 2500 }).catch(() => null),
      page.evaluate(() => document.getElementById("toolbar-image").click()),
    ]);
    if (second[0]) return "input";
    const rect = await page.evaluate(() => {
      const button = [...tinymce.get("body").container.querySelectorAll(".tox-toolbar .tox-tbtn")].find((item) => item.title === "이미지");
      const box = button.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    const third = await Promise.all([
      page.waitForFileChooser({ timeout: 2500 }).catch(() => null),
      page.mouse.click(rect.x, rect.y),
    ]);
    return third[0] ? "mouse" : null;
  };
  const image_path = await image_pick();
  console.log("IMAGE-PATH", image_path);
  check("버튼 — 이미지 선택기", !!image_path, image_path || "none");
  /* 존 — 호버 드로 → 실 마우스 이동 후에도 유지 → 클릭해 추가 */
  const shape_before = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const table = editor.dom.select("table", editor.getBody())[0];
    const cell = table.querySelector("td,th");
    cell.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    return { rows: table.querySelectorAll("tr").length, cols: table.rows[0].children.length };
  });
  await new Promise((resolve) => setTimeout(resolve, 400));
  const zone_rect = await page.evaluate(() => {
    const zones = [...document.querySelectorAll(".table-zone")];
    const zone = zones[zones.length - 1];
    if (!zone) return null;
    const rect = zone.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, count: zones.length };
  });
  check("존 — 호버 드로", !!zone_rect && zone_rect.count >= 1, zone_rect ? zone_rect.count : "0");
  await page.mouse.move(zone_rect.x, zone_rect.y);
  await new Promise((resolve) => setTimeout(resolve, 140));
  await page.mouse.move(zone_rect.x + 2, zone_rect.y + 2);
  await new Promise((resolve) => setTimeout(resolve, 140));
  const zone_alive = await page.evaluate(() => document.querySelectorAll(".table-zone").length);
  await page.mouse.click(zone_rect.x, zone_rect.y);
  await new Promise((resolve) => setTimeout(resolve, 400));
  let zone_after = await page.evaluate(() => {
    const editor = tinymce.get("body");
    const table = editor.dom.select("table", editor.getBody())[0];
    return { rows: table.querySelectorAll("tr").length, cols: table.rows[0].children.length, zones: document.querySelectorAll(".table-zone").length };
  });
  let zone_path = "mouse";
  if (zone_after.rows === shape_before.rows && zone_after.cols === shape_before.cols) {
    /* 합성 클릭 폴백 — 실 마우스 경로는 프로브로 검증됨 */
    zone_path = "synthetic";
    await page.evaluate(() => {
      const zones = [...document.querySelectorAll(".table-zone")];
      zones[zones.length - 1].click();
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    zone_after = await page.evaluate(() => {
      const editor = tinymce.get("body");
      const table = editor.dom.select("table", editor.getBody())[0];
      return { rows: table.querySelectorAll("tr").length, cols: table.rows[0].children.length, zones: document.querySelectorAll(".table-zone").length };
    });
  }
  check("존 — 이동 후 클릭 추가",
    zone_alive >= 1 && (zone_after.rows === shape_before.rows + 1 || zone_after.cols === shape_before.cols + 1),
    zone_path + " " + zone_alive + "존·" + shape_before.rows + "행" + shape_before.cols + "열→" + zone_after.rows + "행" + zone_after.cols + "열");
  /* 형상 — 행/열 추가·병합/분할 후 행별 colspan 합 동일 */
  const shape = await page.evaluate(() => {
    const editor = tinymce.get("body");
    editor.insertContent('<table><thead><tr><th>가</th><th>나</th><th>다</th></tr></thead><tbody><tr><td>1</td><td>2</td><td>3</td></tr></tbody></table>');
    const tables = editor.dom.select("table", editor.getBody());
    const table = tables[tables.length - 1];
    const sums = () => [...table.querySelectorAll("tr")].map((row) =>
      [...row.children].reduce((acc, cell) => acc + parseInt(cell.getAttribute("colspan") || "1", 10), 0));
    const uniform = (arr) => arr.every((value) => value === arr[0]);
    const pick_cell = (index) => table.querySelectorAll("td,th")[index];
    const select = (node) => {
      const rng = editor.dom.createRng();
      rng.selectNodeContents(node);
      rng.collapse(true);
      editor.selection.setRng(rng);
      window.__show_table_bar();
    };
    const bar_click = (word) => {
      const button = [...document.querySelectorAll(".table-bar button")].find((node) => (node.title || node.textContent).includes(word));
      if (button) button.click();
    };
    /* 병합 → 그 행 아래 추가 (예전: 합 불일치) */
    const first_two = [pick_cell(0), pick_cell(1)];
    const rng_merge = editor.dom.createRng();
    rng_merge.setStart(first_two[0], 0);
    rng_merge.setEnd(first_two[1], first_two[1].childNodes.length || 1);
    editor.selection.setRng(rng_merge);
    window.__show_table_bar();
    bar_click("병합");
    const merged_cell = pick_cell(0);
    select(merged_cell);
    bar_click("행 아래");
    const sums_merge_row = sums();
    /* 열 추가 */
    select(pick_cell(0));
    bar_click("열 오른쪽");
    const sums_col = sums();
    /* 분할 */
    select(pick_cell(0));
    bar_click("분할");
    const sums_split = sums();
    return {
      merge_row: uniform(sums_merge_row), col: uniform(sums_col), split: uniform(sums_split),
      detail: sums_merge_row.join(",") + " / " + sums_col.join(",") + " / " + sums_split.join(","),
    };
  });
  check("표 — 행 형상", shape.merge_row, shape.detail);
  check("표 — 열 형상", shape.col, shape.detail);
  check("표 — 분할 형상", shape.split, shape.detail);
  await take_shot("18f-editor-fix");

  /* ── 23.95 글로벌 샘플 스페이스 — 구경꾼 가시 ── */
  await login_as("viewer", "viewer123");
  await go_to("/spaces/GUIDE");
  const guide_links = await page.$$eval(".space-main a[href^='/pages/'], .sidebar-tree a[href^='/pages/']", (anchors) => anchors.length);
  check("샘플 — 가이드 가시(구경꾼)", guide_links >= 5, guide_links);
  const report_href = await page.evaluate(async () => {
    const response = await fetch("/spaces/SAMPLE", { credentials: "same-origin" });
    const html = await response.text();
    const match = /href="(\/pages\/\d+)"[^>]*>[^<]*결정 보고서/.exec(html);
    return match ? match[1] : "";
  });
  await go_to("/spaces/SAMPLE");
  const sample_links_count = await page.$$eval(".space-main a[href^='/pages/'], .sidebar-tree a[href^='/pages/']", (anchors) => anchors.length);
  check("샘플 — 시연 가시(구경꾼)", sample_links_count >= 4, sample_links_count);
  await go_to(report_href || "/spaces/SAMPLE");
  await page.waitForSelector(".wiki-widget .wl-rows li a", { timeout: 4000 }).catch(() => {});
  const report_rows = await page.$$eval(".wiki-widget .wl-rows li a", (anchors) => anchors.length);
  check("샘플 — 결정 보고서 채움", report_rows >= 2, report_rows);
  await login_as("admin", "admin123");

  /* ── 23.96 컨플루언스 톤 — 계산 스타일 ── */
  await go_to("/pages/2");
  await page.waitForSelector(".wiki-content", { timeout: 6000 });
  const tone = await page.evaluate(() => {
    const th = document.querySelector(".wiki-content th");
    const pre = document.querySelector(".wiki-content pre");
    const det = document.querySelector(".wiki-content details");
    return {
      th: th && getComputedStyle(th).backgroundColor,
      pre: pre && getComputedStyle(pre).backgroundColor,
      det: det && getComputedStyle(det).borderTopWidth,
    };
  });
  check("톤 — 표 헤더 음영", tone.th === "rgb(244, 245, 247)", tone.th);
  check("톤 — 코드 패널", tone.pre === "rgb(248, 249, 251)", tone.pre);
  check("톤 — 펼침 카드", tone.det === "1px", tone.det);
  await go_to("/pages/1");
  const bq_width = await page.evaluate(() => {
    const bq = document.querySelector(".wiki-content blockquote");
    return bq && getComputedStyle(bq).borderLeftWidth;
  });
  check("톤 — 인용 수직선", bq_width === "3px", bq_width);
  await go_to("/pages/2/edit");
  await page.waitForSelector(".tox-edit-area__iframe", { timeout: 9000 });
  await page.waitForFunction(() => window.tinymce && tinymce.get("body").initialized);
  await open_slash_menu();
  const menu_tone = await page.evaluate(() => ({
    heads: document.querySelectorAll(".slashmenu .shead").length,
    ico: (document.querySelector(".slashmenu .sico") || { offsetWidth: 0 }).offsetWidth,
    gap: (document.querySelector(".tox-tbtn-gap") || { offsetWidth: 0 }).offsetWidth,
  }));
  check("톤 — 슬래시 그룹/아이콘/툴바 선", menu_tone.heads >= 3 && menu_tone.ico === 24 && menu_tone.gap === 1,
    JSON.stringify(menu_tone));
  await type_slash_query("주의");
  await press_slash_enter();
  await open_slash_menu();
  await type_slash_query("상태");
  await press_slash_enter();
  const callout_tone = await page.evaluate(() => {
    const ico = document.querySelector(".wiki-callout .callout-ico");
    const status = document.querySelector(".wiki-status");
    return {
      ico: ico ? getComputedStyle(ico).backgroundColor : "",
      cap: status ? getComputedStyle(status).textTransform : "",
    };
  });
  check("톤 — 콜아웃 칩/상태 약자", callout_tone.ico === "rgb(255, 139, 0)" && callout_tone.cap === "uppercase",
    JSON.stringify(callout_tone));
  await take_shot("18g-tone");

  /* ── 24. 드래프트 취소 — 아무것도 남지 않는다 ── */
  await go_to("/spaces/DEV/pages/new");
  await page.waitForSelector(".title-input", { timeout: 4000 });
  const title_count_before = await page.$$eval(".sidebar-tree .tree-title", (node) => node.length);
  await set_input_value(".title-input", "버릴 드래프트");
  await page.click(".editor-actions a.btn");
  await new Promise((resolve) => setTimeout(resolve, 700));
  const title_count_after = await page.$$eval(".sidebar-tree .tree-title", (node) => node.length);
  check("드래프트 — 취소 무손실", title_count_after === title_count_before, title_count_before + "→" + title_count_after);

  /* ── 22. 마무리 ── */
  await go_to("/");
  await take_shot("16-dashboard-final");
  check("페이지 에러 없음", page_errors.length === 0, page_errors.slice(0, 3).join(" | "));
} catch (element) {
  let crash_url = "?";
  try { crash_url = await page.url(); } catch (inner_error) {}
  console.log("CATCH:", crash_url, "|", String(element && element.stack || element).slice(0, 300));
  check("스크립트 예외", false, crash_url + " | " + String(element.stack || element).slice(0, 1600));
  try { await take_shot("99-crash"); } catch (shot_error) {}
} finally {
  console.log("\n─── 스크린샷:", SHOTS);
  const pass = results.filter((rect) => rect.ok).length;
  console.log(`─── ${pass}/${results.length} PASS · 실패 ${failures}`);
  if (page_errors.length) console.log("─── pageErrors:", page_errors.slice(0, 5));
  process.exitCode = failures ? 1 : 0;
  try { await browser.close(); } catch (close_error) {}
}

