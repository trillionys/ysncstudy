import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { chosungHint, grade, gradeChoice, gradeSlots, normalize } from './grader';
import { computeMastery, schedule } from './scheduler';
import { Content } from './content';
import { search } from './search';
import { candidatesFor, scope, select, decodeScope, encodeScope } from './selector';
import { conceptsPerDay, daysLeft, ddayLabel, examSummary, isCompleted, overview } from './stats';
import { UserStore } from '../store/user';
import type { QP } from './types';

describe('채점(앱 AnswerGrader 와 같은 규칙)', () => {
  it('공백·괄호·대소문자·끝 문장부호를 무시한다', () => {
    expect(normalize(' (정보 비대칭) ')).toBe('정보비대칭');
    expect(normalize('정보 비대칭.')).toBe('정보비대칭');
    // 앱과 같이 괄호를 먼저 벗기고 끝 문장부호를 지우므로 '(…).' 는 괄호가 남는다
    expect(normalize('(정보 비대칭).')).toBe('(정보비대칭)');
    expect(grade('정보비대칭', '정보 비대칭').isCorrect).toBe(true);
    expect(grade('IFRS', 'ifrs').isCorrect).toBe(true);
  });
  it('등록된 동의어만 인정하고 부분일치는 오답', () => {
    expect(grade('비대칭정보', '정보 비대칭', ['비대칭정보']).isCorrect).toBe(true);
    expect(grade('비대칭', '정보 비대칭').isCorrect).toBe(false);
  });
  it('수치는 쉼표·단위·소수 끝자리를 허용한다', () => {
    expect(grade('415000', '415,000', [], '원').isCorrect).toBe(true);
    expect(grade('415,000원', '415,000', [], '원').isCorrect).toBe(true);
    expect(grade('400억', '400', [], '억 원').isCorrect).toBe(true);
    expect(grade('8.50', '8.5').isCorrect).toBe(true);
    expect(grade('415001', '415,000', [], '원').isCorrect).toBe(false);
  });
  it('선택형·슬롯형', () => {
    expect(gradeChoice('상품', '상품').isCorrect).toBe(true);
    expect(gradeChoice(null, '상품').isCorrect).toBe(false);
    expect(gradeSlots(['상품', '제품'], ['상품', '제품']).isCorrect).toBe(true);
    expect(gradeSlots(['상품', null], ['상품', '제품']).isCorrect).toBe(false);
  });
  it('초성 힌트', () => {
    expect(chosungHint('목적적합성')).toBe('ㅁㅈㅈㅎㅅ');
    expect(chosungHint('K-IFRS 1,000')).toBe('K-I___ #,###');
  });
});

describe('복습 일정·숙달 단계', () => {
  const iv = [1, 3, 7, 14, 30, 60];
  it('정답이면 단계가 오르고 오답이면 0으로', () => {
    const a = schedule(undefined, true, 5000, 0, iv);
    expect(a.stage).toBe(1); expect(a.nextReviewAt).toBe(86_400_000);
    const prev: QP = { t: 0, fa: 0, ta: 1, ca: 1, wa: 0, sk: 1, lc: true, rm: 1, sg: 1, nr: 0, m: 0 };
    expect(schedule(prev, true, 5000, 0, iv).stage).toBe(2);
    expect(schedule(prev, true, 90_000, 0, iv).stage).toBe(1);   // 느린 회상은 단계 유지
    expect(schedule(prev, false, 5000, 0, iv).stage).toBe(0);
  });
  it('숙달 단계', () => {
    const m = new Map<string, QP>();
    expect(computeMastery(['q1'], m, false, 0)).toBe('NOT_STARTED');
    expect(computeMastery(['q1'], m, true, 0)).toBe('STARTED');
    m.set('q1|BASIC', { t: 1, fa: 1, ta: 1, ca: 1, wa: 0, sk: 1, lc: true, rm: 1, sg: 1, nr: 10_000, m: 0 });
    expect(computeMastery(['q1'], m, true, 0)).toBe('BASIC_MASTERED');
    expect(computeMastery(['q1'], m, true, 20_000)).toBe('REVIEW_NEEDED');
  });
});

describe('실제 콘텐츠로 검색·출제·기록', () => {
  let c: Content;
  beforeAll(() => {
    const r = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8'));
    const st = r('structure.json');
    c = new Content(st.contentVersion, st.subjects, st.chapters, st.sections, st.curriculumItems, st.examAreas, r('concepts.json'), r('questions.json'));
  });

  it('콘텐츠 수가 앱과 같다', () => {
    expect(c.concepts.length).toBe(1414);
    expect(c.questions.length).toBe(4626);
  });

  it('검색: 이름·초성·코드', () => {
    expect(search(c.concepts, '금융상품의 유효이자율')[0].concept.id).toBe('IA099');
    expect(search(c.concepts, 'ㄱㅁㅅㅅ').some((h) => h.concept.id === 'M001')).toBe(true);
    expect(search(c.concepts, 'ia203')[0].concept.id).toBe('IA203');
  });

  it('범위 인코딩과 출제: 미출제 개념 우선, 중복 없음', async () => {
    expect(decodeScope(encodeScope(scope('CHAPTER', 'FA-L', { min: 2, max: 3, kind: 'CHOICE' })))).toEqual(scope('CHAPTER', 'FA-L', { min: 2, max: 3, kind: 'CHOICE' }));
    const u = new UserStore(); await u.load();
    const cands = candidatesFor(scope('CHAPTER', 'FA-L'), c, u, Date.now());
    expect(cands.length).toBeGreaterThan(20);
    const picked = select(cands, 'BASIC', 'CHAPTER', 10, u, Date.now());
    expect(picked.length).toBe(10);
    expect(new Set(picked.map((q) => q.primaryConceptId)).size).toBe(10);
  });

  it('답안 기록 → 진도·오답·학습일·개념 완료', async () => {
    const u = new UserStore(); await u.load();
    const now = Date.now();
    const q = c.byPrimary.get('M001')!;
    u.markViewed('M001', now);
    u.recordAnswer(q[0], 'BASIC', '오답', false, 3000, now, c);
    expect(u.wn.get(`${q[0].id}|BASIC`)!.rs).toBe(false);
    u.recordAnswer(q[0], 'BASIC', q[0].blankAnswer, true, 3000, now + 1, c);
    expect(u.wn.get(`${q[0].id}|BASIC`)!.rs).toBe(true);
    expect(isCompleted(u.cp.get('M001'))).toBe(false);
    u.recordAnswer(q[0], 'ADVANCED', q[0].blankAnswer, true, 3000, now + 2, c);
    expect(isCompleted(u.cp.get('M001'))).toBe(true);
    const ov = overview(c, u, now + 3);
    expect(ov.todaySolved).toBe(3);
    expect(ov.todayUniqueSolved).toBe(1);
    expect(ov.streak).toBe(1);
    expect(examSummary(c, u).find((s) => s.id === 'ACC')!.completed).toBe(1);
    expect(u.dirty.size).toBeGreaterThan(0);
    await u.flush();
    // 다시 읽으면 같은 기록
    const u2 = new UserStore(); await u2.load();
    expect(u2.qp.get(`${q[0].id}|ADVANCED`)!.ca).toBe(1);
    expect(u2.sync.deviceId).toBe(u.sync.deviceId);
  });

  it('D-day', () => {
    const now = new Date(2027, 0, 29, 15).getTime();
    expect(daysLeft('2027-02-28', now)).toBe(30);
    expect(ddayLabel(30)).toBe('D-30');
    expect(conceptsPerDay(1000, 30)).toBe(34);
  });
});
