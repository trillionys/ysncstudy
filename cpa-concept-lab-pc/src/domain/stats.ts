// 통계·시험과목 진도(앱 StatsCalculator · ExamSubjectProgress 대응)
import type { Content } from './content';
import { computeMastery } from './scheduler';
import type { CP, MasteryLevel, QP } from './types';
import { MASTERY } from './types';
import type { UserStore } from '../store/user';
import { dayStart, epochDay } from '../store/user';

export function masteryMap(c: Content, u: UserStore, now: number): Map<string, MasteryLevel> {
  const m = new Map<string, MasteryLevel>();
  for (const k of c.concepts) {
    const qids = (c.byPrimary.get(k.id) ?? []).map((q) => q.id);
    m.set(k.id, computeMastery(qids, u.qp, (u.cp.get(k.id)?.vc ?? 0) > 0, now));
  }
  return m;
}

export interface Overview {
  totalConcepts: number; studiedConcepts: number; unstudiedConcepts: number; totalQuestions: number; solvedQuestions: number;
  totalAttempts: number; overallAccuracy: number | null; basicAccuracy: number | null; advancedAccuracy: number | null;
  reviewNeededConcepts: number; dueQuestions: number; unresolvedWrong: number; studyDays: number; streak: number;
  todaySolved: number; todayCorrect: number; todayUniqueSolved: number;
  last7: { day: number; date: Date; solved: number; correct: number }[]; last30Total: number;
  mastery: Map<string, MasteryLevel>; masteryCounts: Record<MasteryLevel, number>;
  weakest: { id: string; name: string; wrong: number; attempts: number }[];
  mostWrong: { id: string; name: string; wrong: number; attempts: number }[];
}

const acc = (rows: QP[]) => { const t = rows.reduce((a, r) => a + r.ta, 0); return t ? rows.reduce((a, r) => a + r.ca, 0) / t : null; };

export function overview(c: Content, u: UserStore, now: number): Overview {
  const activeIds = new Set(c.questions.map((q) => q.id));
  const rows: [string, QP][] = [...u.qp.entries()].filter(([k]) => activeIds.has(k.slice(0, k.lastIndexOf('|'))));
  const r = rows.map(([, v]) => v);
  const basic = rows.filter(([k]) => k.endsWith('|BASIC')).map(([, v]) => v);
  const adv = rows.filter(([k]) => k.endsWith('|ADVANCED')).map(([, v]) => v);
  const mastery = masteryMap(c, u, now);
  const studied = [...mastery.values()].filter((l) => l !== 'NOT_STARTED').length;
  const days = u.studyDays();
  const today = epochDay(now);
  const start = dayStart(now);
  const end = start + 86_400_000;
  const last7 = [6, 5, 4, 3, 2, 1, 0].map((off) => {
    const d = days.get(today - off);
    return { day: today - off, date: new Date(start - off * 86_400_000), solved: d?.s ?? 0, correct: d?.c ?? 0 };
  });
  let last30 = 0;
  for (let i = 0; i < 30; i++) last30 += days.get(today - i)?.s ?? 0;
  let streak = 0;
  let cur = (days.get(today)?.s ?? 0) > 0 ? today : today - 1;
  while ((days.get(cur)?.s ?? 0) > 0) { streak++; cur--; }
  const counts = Object.fromEntries(Object.keys(MASTERY).map((k) => [k, 0])) as Record<MasteryLevel, number>;
  mastery.forEach((l) => counts[l]++);
  const weakness = c.concepts.flatMap((k) => {
    const qids = new Set((c.byPrimary.get(k.id) ?? []).map((q) => q.id));
    const rr = rows.filter(([key]) => qids.has(key.slice(0, key.lastIndexOf('|')))).map(([, v]) => v);
    const attempts = rr.reduce((a, x) => a + x.ta, 0);
    return attempts ? [{ id: k.id, name: k.koreanName, wrong: rr.reduce((a, x) => a + x.wa, 0), attempts }] : [];
  });
  return {
    totalConcepts: c.concepts.length, studiedConcepts: studied, unstudiedConcepts: c.concepts.length - studied,
    totalQuestions: c.questions.length, solvedQuestions: new Set(rows.map(([k]) => k.slice(0, k.lastIndexOf('|')))).size,
    totalAttempts: r.reduce((a, x) => a + x.ta, 0), overallAccuracy: acc(r), basicAccuracy: acc(basic), advancedAccuracy: acc(adv),
    reviewNeededConcepts: counts.REVIEW_NEEDED, dueQuestions: r.filter((x) => x.nr < end).length,
    unresolvedWrong: [...u.wn.entries()].filter(([k, w]) => !w.rs && activeIds.has(k.slice(0, k.lastIndexOf('|')))).length,
    studyDays: [...days.values()].filter((d) => d.s > 0).length, streak,
    todaySolved: days.get(today)?.s ?? 0, todayCorrect: days.get(today)?.c ?? 0,
    todayUniqueSolved: new Set(rows.filter(([, v]) => v.t >= start && v.t < end).map(([k]) => k.slice(0, k.lastIndexOf('|')))).size,
    last7, last30Total: last30, mastery, masteryCounts: counts,
    mostWrong: weakness.filter((w) => w.wrong > 0).sort((a, b) => b.wrong - a.wrong).slice(0, 10),
    weakest: weakness.filter((w) => w.attempts >= 2 && w.wrong > 0).sort((a, b) => b.wrong / b.attempts - a.wrong / a.attempts).slice(0, 10),
  };
}

/* ── 공식 시험과목별 학습현황 ── */
export const EXAM_SUBJECTS = [
  { id: 'ACC', name: '회계학', points: 150 }, { id: 'BUS', name: '경영학', points: 80 }, { id: 'ECO', name: '경제원론', points: 80 },
  { id: 'LAW', name: '기업법', points: 100 }, { id: 'TAX', name: '세법개론', points: 100 },
];
const FALLBACK: Record<string, string> = { IA: 'ACC', AA: 'ACC', CM: 'ACC', GA: 'ACC', FM: 'BUS', HR: 'BUS', EC: 'ECO', 'CPA-LAW': 'LAW', TX: 'TAX' };
export const examSubjectOf = (id: string, stored: string) => stored || FALLBACK[id] || '';

export interface ExamStat {
  id: string; name: string; completed: number; total: number; solved: number; totalQuestions: number;
  correct: number; attempts: number; reviewNeeded: number; covered: number; curriculumTotal: number;
}
export const ratio = (a: number, b: number) => (b ? a / b : null);

/** 학습 완료: 설명 확인 + 기본 정답 + 심화 정답(이전 버전 심화 숙달 이상 기록 호환) */
export const isCompleted = (cp?: CP) => !!cp && ((cp.vc > 0 && cp.bcc > 0 && cp.acc > 0) || cp.ml === 'ADVANCED_MASTERED' || cp.ml === 'FULL_MASTERY');

function packConcepts(subjectId: string, c: Content) {
  return new Set([...c.concepts.filter((k) => k.subjectId === subjectId).map((k) => k.id), ...c.curriculumItems.filter((i) => i.subjectId === subjectId).flatMap((i) => i.conceptIds)]);
}

export function examStat(id: string, name: string, ids: Set<string>, c: Content, u: UserStore, subjectIds: string[]): ExamStat {
  const concepts = [...ids].filter((x) => c.conceptById.get(x)?.isActive);
  const qs = c.questions.filter((q) => ids.has(q.primaryConceptId));
  let correct = 0, attempts = 0, solved = 0;
  for (const q of qs) {
    const b = u.qp.get(`${q.id}|BASIC`), a = u.qp.get(`${q.id}|ADVANCED`);
    if (b || a) solved++;
    for (const r of [b, a]) if (r) { correct += r.ca; attempts += r.ta; }
  }
  const items = c.curriculumItems.filter((i) => subjectIds.includes(i.subjectId));
  return {
    id, name, completed: concepts.filter((x) => isCompleted(u.cp.get(x))).length, total: concepts.length, solved, totalQuestions: qs.length,
    correct, attempts, reviewNeeded: concepts.filter((x) => u.cp.get(x)?.ml === 'REVIEW_NEEDED').length,
    covered: items.filter((i) => i.covered).length, curriculumTotal: items.length,
  };
}

export function examSummary(c: Content, u: UserStore): ExamStat[] {
  return EXAM_SUBJECTS.map((ex) => {
    const packs = c.subjects.filter((s) => examSubjectOf(s.id, s.examSubject) === ex.id);
    const ids = new Set(packs.flatMap((p) => [...packConcepts(p.id, c)]));
    return examStat(ex.id, ex.name, ids, c, u, packs.map((p) => p.id));
  });
}

export function packStats(examId: string, c: Content, u: UserStore) {
  return c.subjects.filter((s) => examSubjectOf(s.id, s.examSubject) === examId).sort((a, b) => a.sortOrder - b.sortOrder)
    .map((s) => ({ subject: s, stat: examStat(s.id, s.name, packConcepts(s.id, c), c, u, [s.id]) }));
}

export interface ChapterStat { id: string; code: string; title: string; concepts: number; studied: number; questions: number; solved: number; accuracy: number | null; ratio: number }

export function chapterStats(subjectId: string, c: Content, u: UserStore, mastery: Map<string, MasteryLevel>): ChapterStat[] {
  return c.chaptersOf(subjectId).map((ch) => {
    const cs = c.conceptsOfChapter(ch.id);
    const qs = c.questions.filter((q) => q.chapterId === ch.id);
    const rr = qs.flatMap((q) => [u.qp.get(`${q.id}|BASIC`), u.qp.get(`${q.id}|ADVANCED`)]).filter((x): x is QP => !!x);
    const levels = cs.map((k) => mastery.get(k.id) ?? 'NOT_STARTED');
    return {
      id: ch.id, code: ch.code, title: ch.title, concepts: cs.length, studied: levels.filter((l) => l !== 'NOT_STARTED').length,
      questions: qs.length, solved: qs.filter((q) => u.qp.has(`${q.id}|BASIC`) || u.qp.has(`${q.id}|ADVANCED`)).length,
      accuracy: acc(rr), ratio: levels.length ? levels.reduce((a, l) => a + MASTERY[l].score, 0) / levels.length : 0,
    };
  });
}

/* ── 시험일 D-day ── */
export const parseExamDate = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00')) ? s : null);
export function daysLeft(exam: string, now = Date.now()) {
  const [y, m, d] = exam.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) / 86_400_000) - epochDay(now));
}
export const ddayLabel = (days: number) => (days > 0 ? `D-${days}` : days === 0 ? 'D-DAY' : `D+${-days}`);
export const conceptsPerDay = (remaining: number, days: number) => (days <= 0 || remaining <= 0 ? null : Math.ceil(remaining / days));
