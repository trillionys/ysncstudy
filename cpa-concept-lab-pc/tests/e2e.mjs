// PC 버전 스모크 E2E: 빌드 결과(dist)를 vite preview 로 띄우고 주요 화면·풀이·기록 저장을 확인한다.
// 실행: npm run build:site && npm run e2e
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

// 전역 설치된 Playwright 사용(CJS require 는 NODE_PATH 를 따른다)
const { chromium } = createRequire(import.meta.url)('playwright');

const PORT = 4174;
const BASE = `http://localhost:${PORT}`;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
const fail = (m) => { throw new Error(m); };
let passed = 0;
let browser;
const step = async (name, f) => { await f(); passed++; console.log('✓', name); };

try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE)).ok) break; } catch { /* 대기 */ } await new Promise((r) => setTimeout(r, 200)); }
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 860 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/firebase|googleapis|identitytoolkit|ERR_|net::/i.test(m.text())) errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());

  await step('홈 로드', async () => {
    await page.goto(BASE + '/#/');
    await page.getByRole('heading', { name: '오늘의 학습' }).waitFor({ timeout: 15000 });
    await page.getByText('Google', { exact: false }).count(); // 동기화 상태 표시 존재
    if (!(await page.locator('.sync').innerText()).includes('동기화')) fail('동기화 상태 표시 없음');
  });

  await step('과목 → 단원 → 개념', async () => {
    await page.getByRole('link', { name: /과목/ }).first().click();
    await page.locator('a[href^="#/subject/"], a[href^="#/exam/"]').first().click();
    await page.waitForTimeout(300);
    await page.goto(BASE + '/#/concept/A01');
    await page.locator('h1').filter({ hasText: /./ }).first().waitFor();
    await page.getByRole('button', { name: /북마크/ }).first().click();
  });

  await step('북마크 화면 반영', async () => {
    await page.goto(BASE + '/#/bookmarks');
    await page.getByText('북마크 1개').waitFor();
  });

  await step('검색(초성)', async () => {
    await page.goto(BASE + '/#/search?q=' + encodeURIComponent('ㅈㄱㅎㅂ'));
    await page.locator('.list .li').first().waitFor();
    if (!(await page.getByText('초성 검색').count())) fail('초성 검색 표시 없음');
  });

  let wrongAnswered = 0;
  await step('기본 문제 풀이 5문제(일부러 오답) + 결과', async () => {
    await page.goto(BASE + `/#/quiz?mode=BASIC&scope=${encodeURIComponent('SUBJECT:IA~1-5~BLANK')}&size=5&n=1`);
    for (let k = 0; k < 15; k++) {
      if (await page.getByText(/결과|정답률/).first().isVisible().catch(() => false) && !(await page.getByLabel('답 입력').count())
        && !(await page.getByRole('button', { name: /다음 문제|결과 보기/ }).count())) break;
      const input = page.getByLabel('답 입력');
      if (await input.count()) { await input.fill('틀린답xyz'); await page.getByRole('button', { name: '제출', exact: true }).click(); wrongAnswered++; }
      const nx = page.getByRole('button', { name: /다음 문제|결과 보기/ });
      await nx.waitFor({ timeout: 5000 });
      await nx.click();
    }
    if (wrongAnswered < 5) fail('제출 횟수 부족: ' + wrongAnswered);
  });

  await step('오답노트 반영 + 해결 처리', async () => {
    await page.goto(BASE + '/#/wrong');
    const t = await page.locator('.card').first().innerText();
    if (!/[1-9]\d*문항/.test(t)) fail('미해결 오답 수 없음: ' + t.slice(0, 80));
    if (!(await page.getByRole('button', { name: '해결 처리' }).count())) await page.locator('.card .row[style*="cursor"]').first().click();
    await page.getByRole('button', { name: '해결 처리' }).first().click();
    await page.waitForTimeout(300);
    const after = await page.locator('.card').first().innerText();
    if (after === t) fail('해결 처리 후 미해결 수가 그대로임');
    await page.getByRole('button', { name: '해결됨' }).click();
    await page.getByRole('button', { name: '미해결로' }).first().waitFor();
  });

  await step('통계 화면', async () => {
    await page.goto(BASE + '/#/stats');
    await page.getByRole('heading', { name: '최근 7일 풀이' }).waitFor();
    if (!(await page.getByText('오답이 많은 개념').count())) fail('통계 섹션 없음');
  });

  await step('설정: 목표·테마·복습 주기', async () => {
    await page.goto(BASE + '/#/settings');
    await page.getByRole('button', { name: 'Google로 로그인' }).waitFor();
    await page.getByRole('button', { name: '50문제' }).click();
    await page.getByRole('button', { name: '어둡게' }).click();
    if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== 'dark') fail('다크 테마 미적용');
    await page.getByRole('button', { name: /집중 복습/ }).click();
  });

  await step('새로고침 후 기록 유지(IndexedDB)', async () => {
    await page.waitForTimeout(800);
    await page.reload();
    await page.goto(BASE + '/#/');
    await page.getByRole('heading', { name: '오늘의 학습' }).waitFor({ timeout: 15000 });
    const txt = await page.locator('.main').innerText();
    if (!txt.includes('50문제')) fail('목표 50문제가 유지되지 않음');
    if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== 'dark') fail('테마 유지 안 됨');
  });

  await page.screenshot({ path: 'test-results/home-dark.png' });
  if (errors.length) fail('페이지 오류:\n' + errors.join('\n'));
  console.log(`\nE2E ${passed}단계 통과`);
} catch (e) {
  console.error('✗', e.message ?? e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
