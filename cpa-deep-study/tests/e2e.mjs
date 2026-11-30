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
