// 브라우저 E2E: 모든 문제를 열어 풀고 해설·형광펜·개념 창·모바일 레이아웃을 확인한다.
// 실행: node tests/e2e.mjs  (Playwright 필요. 전역 설치라면 NODE_PATH=$(npm root -g))
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(req.url.split("?")[0]);
  if (rel.endsWith("/")) rel += "index.html";
  const p = path.join(ROOT, rel);
  if (!p.startsWith(ROOT) || !fs.existsSync(p)) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
}).listen(0);
const base = `http://localhost:${server.address().port}`;
const fail = [];
const check = (ok, msg) => { if (!ok) fail.push(msg); };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

await page.goto(base + "/#/");
await page.waitForSelector(".subj");
check((await page.$$(".subj")).length === 3, "홈 과목 카드 3개");

const qs = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "questions.json"), "utf8")).questions;
for (const q of qs) {
  await page.goto(`${base}/#/q/${q.id}`);
  await page.waitForSelector("#qbox .choices");
  check(!(await page.isVisible("sup.badge")), `${q.id}: 해설 전 번호 숨김`);
  const wrong = q.a === 1 ? 2 : 1;
  await page.click(`label[data-i="${wrong}"] .no`);
  await page.click("#check");
  await page.waitForSelector(".step");
  check((await page.textContent(".verdict")).includes("오답"), `${q.id}: 오답 판정`);
  check(await page.isVisible(`label[data-i="${q.a}"].right`), `${q.id}: 정답 표시`);
  const steps = await page.$$eval(".step", (els) => els.map((e) => e.dataset.n));
  check(steps.length === q.steps.length, `${q.id}: 풀이 단계 수`);
  for (const n of steps) {
    const marks = await page.$$eval("#qbox mark.hl", (ms, k) => ms.filter((m) => m.dataset.steps.split(",").includes(k)).length, n);
    check(marks > 0, `${q.id}: ${n}단계 형광펜`);
  }
  await page.click('.step[data-n="1"] h3');
  check(await page.$eval("#qbox", (b) => b.dataset.focus === "1"), `${q.id}: 단계 강조`);
  const used = await page.$$eval(".used .chip", (c) => c.length);
  check(used === q.used.length && used > 0, `${q.id}: 사용된 개념 ${used}`);
}

// 개념 창: 문제 속 단어 클릭
await page.goto(`${base}/#/q/${qs[0].id}`);
await page.waitForSelector(".stem .term");
await page.click(".stem .term");
await page.waitForSelector("#drawer.open");
check((await page.textContent("#drawer-body h2")).length > 1, "개념 창 제목");
await page.keyboard.press("Escape");
check(!(await page.$eval("#drawer", (d) => d.classList.contains("open"))), "Esc로 개념 창 닫기");

// 보기 속 단어를 눌러도 보기가 선택되지 않는다
const lawQ = qs.find((q) => q.g === "LAW" && q.choices.some((c) => c.some((s) => s.cid)));
if (lawQ) {
  await page.goto(`${base}/#/q/${lawQ.id}`);
  await page.waitForSelector(".choice .term");
  await page.click(".choice .term");
  await page.waitForSelector("#drawer.open");
  check((await page.$$(".choice.sel")).length === 0, "보기 속 개념 단어 클릭 시 보기 선택 안 됨");
}

// 개념 목록·검색·개념 페이지
for (const g of ["ACC", "FM", "LAW"]) {
  await page.goto(`${base}/#/c?g=${g}`);
  await page.waitForSelector(".ctree button");
  await page.click(".ctree button >> nth=0");
  await page.waitForSelector(".clist li a");
}
await page.goto(`${base}/#/c?g=LAW&s=${encodeURIComponent("대표소송")}`);
await page.waitForSelector(".clist li a");
await page.click(".clist li a >> nth=0");
await page.waitForSelector(".cpage h1");
check((await page.textContent(".cpage h1")).length > 1, "개념 페이지");

// 목록 필터·진행 기록(위에서 모두 오답으로 풀었다)
await page.goto(`${base}/#/q?g=ACC&st=bad`);
await page.waitForSelector("#f-st");
{
  const n = (await page.$$("#main .qitem")).length, want = qs.filter((q) => q.g === "ACC").length;
  check(n === want, `틀린 문제 필터 ${n}/${want} ${await page.textContent(".sub")}`);
}

// 오답 노트: 단원별 오답 풀기 → 맞히면 오답에서 빠짐
await page.goto(`${base}/#/w`);
await page.waitForSelector(".wsec");
const firstQ = qs[0];
await page.click(`[data-start="${firstQ.g}|${firstQ.ch}"]`);
await page.waitForSelector(".sessbar");
const sessIds = qs.filter((q) => q.g === firstQ.g && q.ch === firstQ.ch).map((q) => q.id);
check((await page.textContent(".sessbar")).includes(`/ ${sessIds.length}`), "오답 학습 진행 표시");
const curId = await page.evaluate(() => location.hash.split("/").pop());
const cur = qs.find((q) => q.id === curId);
await page.click(`label[data-i="${cur.a}"] .no`);
await page.click("#check");
await page.waitForSelector(".verdict.ok");
check((await page.textContent(".verdict")).includes("오답 목록에서 빠졌습니다"), "오답 해결 안내");
await page.goto(`${base}/#/w`);
await page.waitForSelector(".wsec");
check((await page.textContent(".sub")).includes("다시 풀어 맞힌 문제 1문제"), "다시 맞힌 문제 집계");

// 계산기
await page.goto(`${base}/#/q/${qs[0].id}`);
await page.waitForSelector("#t-calc");
await page.click("#t-calc");
await page.waitForSelector(".calc:not([hidden])");
await page.keyboard.type("(500000-81000)-4000");
await page.keyboard.press("Enter");
check((await page.textContent(".calc-expr")) === "415000", "계산기 결과 " + (await page.textContent(".calc-expr")));
for (const k of ["C", "1", "2", "0", "0", "×", "1", ".", "0", "4", "÷", "1", ".", "0", "2", "="]) await page.click(`.calc-keys button[data-k="${k}"]`);
check((await page.textContent(".calc-expr")).startsWith("1223.529"), "계산기 버튼 입력");
await page.click(".calc-x");
check(await page.$eval(".calc", (c) => c.hidden), "계산기 닫기");

// 투명 메모: 펜 + 글상자(누른 곳에 입력) + 새로고침 후 유지 + 메모를 끄면 보기 선택 가능
await page.click("#t-memo");
const bb = await (await page.$("#qbox")).boundingBox();
await page.mouse.move(bb.x + 80, bb.y + 40); await page.mouse.down(); await page.mouse.move(bb.x + 260, bb.y + 70, { steps: 6 }); await page.mouse.up();
await page.click('.memo-bar [data-m="text"]');
await page.mouse.click(bb.x + 300, bb.y + 120);
await page.keyboard.type("감모 먼저 확인");
const tb = await (await page.$(".memo-tb")).boundingBox();
check(Math.abs(tb.x - (bb.x + 300)) < 40 && Math.abs(tb.y - (bb.y + 120)) < 40, "글상자가 누른 위치에 생김");
await page.click('.memo-bar [data-a="done"]');
await page.click('label[data-i="2"] .no');
check((await page.$$(".choice.sel")).length === 1, "메모를 끈 뒤 보기 선택");
await page.reload();
await page.waitForSelector("#qbox");
await page.waitForTimeout(200);
check((await page.$$eval(".memo-tb .tb-body", (e) => e.map((x) => x.textContent))).join() === "감모 먼저 확인", "메모 저장·복원");
check(await page.isVisible("#memo-flag"), "메모 있음 표시");
const inked = await page.$eval(".memo-canvas", (c) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false; });
check(inked, "펜 필기 복원");
await page.click("#t-memo");
await page.click('.memo-bar [data-a="undo"]').catch(() => {});
await page.click('.memo-bar [data-a="done"]');

// 모바일 폭: 가로 넘침 없음
const m = await browser.newPage({ viewport: { width: 375, height: 760 }, deviceScaleFactor: 2 });
for (const id of [qs.find((q) => q.data).id, qs.find((q) => q.g === "LAW").id]) {
  await m.goto(`${base}/#/q/${id}`);
  await m.waitForSelector("#qbox");
  await m.click("#peek");
  await m.waitForSelector(".step");
  const over = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(over <= 0, `모바일 가로 넘침 ${id}: ${over}px`);
}
if (process.env.SHOT) await m.screenshot({ path: process.env.SHOT, fullPage: true });

check(errors.length === 0, "콘솔 오류: " + errors.join(" | "));
await browser.close();
server.close();
console.log(`문제 ${qs.length}개 확인 · 실패 ${fail.length}건`);
if (fail.length) { console.log(fail.join("\n")); process.exit(1); }
