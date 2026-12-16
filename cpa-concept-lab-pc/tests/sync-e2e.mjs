// 동기화 E2E: Firebase 에뮬레이터(Auth+Firestore, 실제 보안 규칙) + 브라우저 2개(서로 다른 IndexedDB = 서로 다른 기기).
// 실행: npm run test:sync  (에뮬레이터 빌드 → firebase emulators:exec 로 이 파일 실행)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4176;
const BASE = `http://localhost:${PORT}/`;
const server = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--outDir', 'dist-emu'], { cwd: root, stdio: 'pipe' });
const fail = (m) => { throw new Error(m); };
let passed = 0;
const step = async (name, f) => { await f(); passed++; console.log('✓', name); };
let browser;

/** 조건이 참이 될 때까지 기다림(브라우저 안에서 평가) */
async function until(page, fn, arg, what, ms = 15000) {
  const t0 = Date.now();
  for (;;) {
    if (await page.evaluate(fn, arg)) return;
    if (Date.now() - t0 > ms) fail(`시간 초과: ${what}`);
    await page.waitForTimeout(250);
  }
}
async function settled(p, what) {
  try { await until(p, () => { const { sync, store } = window.__cpa; return sync.status.state === 'synced' && store.dirty.size === 0; }, null, what + ' 동기화 완료'); }
  catch (e) { const st = await p.evaluate(() => ({ ...window.__cpa.sync.status, dirty: [...window.__cpa.store.dirty].map((k) => [k, JSON.stringify(window.__cpa.store.get(k.slice(0, 2), k.slice(3)))]) })); fail(e.message + ' ' + JSON.stringify(st)); }
}

async function device(name) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[${name}] pageerror`, e));
  await page.goto(BASE);
  await page.waitForFunction(() => !!window.__cpa, null, { timeout: 15000 });
  return page;
}

// 브라우저 안에서 실행할 동작들
const answer = ([idx, mode, ok]) => { const { store, content } = window.__cpa; const q = content.questions[idx]; store.recordAnswer(q, mode, ok ? q.blankAnswer : '오답', ok, 3000, Date.now(), content); return q.id; };
const signIn = ([sub]) => window.__cpa.sync.signInForTest(sub, `${sub}@example.com`);

try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE)).ok) break; } catch { /* 대기 */ } await new Promise((r) => setTimeout(r, 200)); }
  browser = await chromium.launch();
  const A = await device('A');
  const B = await device('B');
  let q0, q1, cA, cB;

  await step('로그인 전 각 기기에서 학습(서로 다른 기록)', async () => {
    q0 = await A.evaluate(answer, [0, 'BASIC', false]);
    cA = await A.evaluate(() => { const { store, content } = window.__cpa; const id = content.questions[0].primaryConceptId; store.toggleBookmark(id); return id; });
    q1 = await B.evaluate(answer, [1, 'BASIC', false]);
    cB = await B.evaluate(() => { const { store, content } = window.__cpa; const id = content.concepts[5].id; store.saveMemo(id, 'B에서 쓴 메모'); return id; });
  });

  await step('A 로그인 → 기존 기록 업로드', async () => {
    await A.evaluate(signIn, ['u1']);
    await settled(A, 'A');
  });

  await step('B 로그인 → A 기록 받고 B 기록 업로드(양방향 병합)', async () => {
    await B.evaluate(signIn, ['u1']);
    await settled(B, 'B');
    const b = await B.evaluate(([q0, cA]) => { const s = window.__cpa.store; return { wn: !!s.wn.get(q0 + '|BASIC'), bm: !!s.cp.get(cA)?.bm }; }, [q0, cA]);
    if (!b.wn || !b.bm) fail('B 가 A 기록을 받지 못함 ' + JSON.stringify(b));
    await until(A, ([q1, cB]) => { const s = window.__cpa.store; return !!s.wn.get(q1 + '|BASIC') && s.cp.get(cB)?.me === 'B에서 쓴 메모'; }, [q1, cB], 'A 가 B 기록 수신(실시간)');
  });

  await step('실시간: A 에서 오답을 맞히면 B 오답노트가 해결됨', async () => {
    await A.evaluate(answer, [1, 'BASIC', true]);
    await until(B, (q1) => window.__cpa.store.wn.get(q1 + '|BASIC')?.rs === true, q1, 'B 오답 해결 반영');
    const ta = await B.evaluate((q1) => window.__cpa.store.qp.get(q1 + '|BASIC')?.ta, q1);
    if (ta !== 2) fail('문항 시도 횟수 병합 오류: ' + ta);
  });

  await step('학습일은 기기별 합산, 설정은 최신값', async () => {
    await B.evaluate(() => window.__cpa.store.updateSettings({ dg: 77, ex: '2027-02-28' }));
    await until(A, () => window.__cpa.store.settings.dg === 77 && window.__cpa.store.settings.ex === '2027-02-28', null, 'A 설정 반영');
    const days = await Promise.all([A, B].map((p) => p.evaluate(() => { const m = window.__cpa.store.studyDays(); return [...m.values()].reduce((a, d) => a + d.s, 0); })));
    await until(B, () => [...window.__cpa.store.studyDays().values()].reduce((a, d) => a + d.s, 0) === 3, null, 'B 학습일 합계 3');
    if (days[0] !== 3) fail('A 학습일 합계 ' + days[0]);
  });

  await step('연속 수정: 북마크(A) 후 메모(B) — 같은 개념에서 둘 다 유지', async () => {
    await A.evaluate((c) => window.__cpa.store.toggleBookmark(c), cB);
    await until(B, (c) => window.__cpa.store.cp.get(c)?.bm === true, cB, 'B 북마크 수신');
    await B.evaluate((c) => window.__cpa.store.saveMemo(c, 'B 메모 수정'), cB);
    await settled(A, 'A'); await settled(B, 'B');
    for (const p of [A, B]) await until(p, (c) => { const r = window.__cpa.store.cp.get(c); return r?.bm === true && r?.me === 'B 메모 수정'; }, cB, '북마크+메모 병합');
  });

  await step('새로고침해도 로그인·기록 유지', async () => {
    await B.reload();
    await B.waitForFunction(() => !!window.__cpa, null, { timeout: 15000 });
    await until(B, () => window.__cpa.sync.status.state === 'synced', null, 'B 재연결');
    const n = await B.evaluate(() => window.__cpa.store.qp.size);
    if (n < 2) fail('새로고침 후 기록 수 ' + n);
  });

  await step('전체 삭제(A) → 모든 기기에서 삭제', async () => {
    await A.evaluate(() => window.__cpa.sync.clearEverywhere());
    await until(B, () => window.__cpa.store.qp.size === 0 && window.__cpa.store.wn.size === 0, null, 'B 초기화 반영');
    await B.evaluate(answer, [2, 'ADVANCED', false]);
    await until(A, () => window.__cpa.store.qp.size === 1, null, '초기화 후 새 기록 동기화');
  });

  await step('다른 계정으로 바꾸면 기록이 섞이지 않음', async () => {
    await A.evaluate(() => window.__cpa.sync.signOutUser());
    await A.evaluate(signIn, ['u2']);
    await settled(A, 'A(u2)');
    const n = await A.evaluate(() => window.__cpa.store.qp.size);
    if (n !== 0) fail('계정 전환 후 이전 계정 기록이 남음: ' + n);
    const b = await B.evaluate(() => window.__cpa.store.qp.size);
    if (b !== 1) fail('u1 기록이 영향받음: ' + b);
  });

  console.log(`\n동기화 E2E ${passed}단계 통과`);
} catch (e) {
  console.error('✗', e.message ?? e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
