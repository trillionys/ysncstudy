// 출제 범위·문항 선택(앱 QuizViewModel.candidatesFor · QuestionSelector 대응)
import type { Content } from './content';
import { computeMastery } from './scheduler';
import type { Mode, QP, Question, WN } from './types';
import type { UserStore } from '../store/user';

export type ScopeType = 'ALL' | 'SUBJECT' | 'CHAPTER' | 'SECTION' | 'CONCEPT' | 'UNSTUDIED' | 'WRONG' | 'WEAK' | 'BOOKMARK' | 'RECENT' | 'DUE' | 'MOCK' | 'WEIGHTED' | 'QUESTION';
export const SCOPE_LABEL: Record<ScopeType, string> = {
  ALL: '전체 범위', SUBJECT: '과목별 개념 균등학습', CHAPTER: '대단원', SECTION: '중단원', CONCEPT: '특정 개념', UNSTUDIED: '미학습 개념',
  WRONG: '오답 개념', WEAK: '취약 개념', BOOKMARK: '북마크 개념', RECENT: '최근 추가 개념', DUE: '복습 예정', MOCK: '랜덤 모의테스트',
  WEIGHTED: 'CPA 실전 비중 모의', QUESTION: '선택 문항 다시 풀기',
};
export type Kind = 'ALL' | 'BLANK' | 'OPTIONS' | 'CALC' | 'CHOICE' | 'SLOTS';
export const KIND_LABEL: Record<Kind, string> = { ALL: '전체 유형', BLANK: '빈칸', OPTIONS: '보기 선택', CALC: '계산', CHOICE: '4지선다', SLOTS: '매칭·분류·순서' };

export interface Scope { type: ScopeType; id?: string; min: number; max: number; kind: Kind }
export const scope = (type: ScopeType, id?: string, extra: Partial<Scope> = {}): Scope => ({ type, id, min: 1, max: 5, kind: 'ALL', ...extra });
export const encodeScope = (s: Scope) => `${s.type}${s.id ? ':' + s.id : ''}~${s.min}-${s.max}~${s.kind}`;
export function decodeScope(t: string | undefined): Scope {
  if (!t) return scope('ALL');
  const [a, lv, kind] = t.split('~');
  const [type, ...rest] = a.split(':');
  const [min, max] = (lv ?? '1-5').split('-').map(Number);
  return { type: (type as ScopeType) in SCOPE_LABEL ? (type as ScopeType) : 'ALL', id: rest.join(':') || undefined, min: min || 1, max: max || 5, kind: (kind as Kind) in KIND_LABEL ? (kind as Kind) : 'ALL' };
}

const NOT_STUDYABLE = new Set(['DRAFT', 'NEEDS_REVIEW']);
const LAW = 'CPA-LAW';

export function weakConcepts(c: Content, u: UserStore): Set<string> {
  const out = new Set<string>();
  for (const k of c.concepts) {
    const qs = c.byPrimary.get(k.id) ?? [];
    const rows = qs.flatMap((q) => [u.qp.get(`${q.id}|BASIC`), u.qp.get(`${q.id}|ADVANCED`)]).filter((x): x is QP => !!x);
    const t = rows.reduce((a, r) => a + r.ta, 0), cc = rows.reduce((a, r) => a + r.ca, 0);
    const wrong = qs.flatMap((q) => [u.wn.get(`${q.id}|BASIC`), u.wn.get(`${q.id}|ADVANCED`)]).filter((w) => w && !w.rs).length;
    if ((t >= 3 && cc / t < 0.6) || wrong >= 2) out.add(k.id);
  }
  return out;
}

export function candidatesFor(s: Scope, c: Content, u: UserStore, now: number): Question[] {
  const active = c.questions.filter((q) => c.conceptById.get(q.primaryConceptId)?.isActive && (s.type === 'QUESTION' || !NOT_STUDYABLE.has(q.reviewStatus ?? '')));
  let scoped: Question[];
  switch (s.type) {
    case 'ALL': case 'DUE': case 'MOCK': scoped = active; break;
    case 'SUBJECT': scoped = active.filter((q) => q.subjectId === s.id); break;
    case 'WEIGHTED': scoped = active.filter((q) => q.subjectId === (s.id ?? LAW) && q.examArea); break;
    case 'WRONG': scoped = s.id ? active.filter((q) => q.chapterId === s.id || q.conceptIds.includes(s.id!)) : active; break; // id: 단원 또는 개념
    case 'CHAPTER': scoped = active.filter((q) => q.chapterId === s.id); break;
    case 'SECTION': scoped = active.filter((q) => c.conceptById.get(q.primaryConceptId)?.sectionId === s.id); break;
    case 'CONCEPT': scoped = active.filter((q) => q.conceptIds.includes(s.id!)); break;
    case 'QUESTION': return active.filter((q) => q.id === s.id);
    case 'UNSTUDIED': {
      const lv = (cid: string) => computeMastery((c.byPrimary.get(cid) ?? []).map((q) => q.id), u.qp, (u.cp.get(cid)?.vc ?? 0) > 0, now);
      const memo = new Map<string, string>();
      scoped = active.filter((q) => { let l = memo.get(q.primaryConceptId); if (!l) { l = lv(q.primaryConceptId); memo.set(q.primaryConceptId, l); } return l === 'NOT_STARTED' || l === 'STARTED'; });
      break;
    }
    case 'WEAK': { const w = weakConcepts(c, u); scoped = active.filter((q) => w.has(q.primaryConceptId)); break; }
    case 'BOOKMARK': scoped = active.filter((q) => u.cp.get(q.primaryConceptId)?.bm); break;
    case 'RECENT': {
      const latest = Math.max(...c.concepts.map((k) => k.contentVersion ?? 0));
      const recent = new Set(c.concepts.filter((k) => (k.contentVersion ?? 0) === latest).map((k) => k.id));
      scoped = active.filter((q) => recent.has(q.primaryConceptId));
      break;
    }
  }
  return scoped.filter((q) => q.difficulty >= s.min && q.difficulty <= s.max && kindOk(q, s.kind));
}

function kindOk(q: Question, k: Kind): boolean {
  switch (k) {
    case 'ALL': return true;
    case 'BLANK': return q.inputType === 'text' && q.questionType !== 'calculation';
    case 'CALC': return q.questionType === 'calculation';
    case 'OPTIONS': return q.inputType !== 'text';
    case 'CHOICE': return q.inputType === 'choice';
    case 'SLOTS': return q.inputType === 'slots';
  }
}

export function emptyMessage(s: Scope): string {
  switch (s.type) {
    case 'WRONG': return '현재 모드에서 미해결 오답이 없습니다.';
    case 'DUE': return '오늘 복습할 문항이 없습니다.';
    case 'UNSTUDIED': return '모든 개념을 학습했습니다.';
    case 'WEAK': return '현재 취약 개념이 없습니다. 문제를 더 풀면 정답률 60% 미만 개념이 여기에 모입니다.';
    case 'BOOKMARK': return '북마크한 개념이 없습니다. 개념 화면에서 ☆ 북마크를 누르면 여기에 모입니다.';
    default: return '선택한 범위·난이도·유형에 해당하는 문항이 없습니다.';
  }
}

/* ── 선택 ── */
const rnd = () => Math.random();

interface Pri { id: string; chapter: string; neverSeen: boolean; progress: number; wrong: number; overdue: number; last: number; mastered: boolean; tie: number }
const cmpPri = (a: Pri, b: Pri) =>
  Number(b.neverSeen) - Number(a.neverSeen) || Number(a.mastered) - Number(b.mastered) || a.progress - b.progress ||
  b.wrong - a.wrong || b.overdue - a.overdue || a.last - b.last || a.tie - b.tie;

export function select(cands: Question[], mode: Mode, type: ScopeType, size: number, u: UserStore, now: number, quota: Record<string, number> = {}): Question[] {
  if (!cands.length || size <= 0) return [];
  const p = (q: Question) => u.qp.get(`${q.id}|${mode}`);
  if (type === 'WRONG') {
    const notes = new Map<string, WN>();
    for (const q of cands) { const w = u.wn.get(`${q.id}|${mode}`); if (w && !w.rs) notes.set(q.id, w); }
    return cands.filter((q) => notes.has(q.id)).sort((a, b) => notes.get(b.id)!.wc - notes.get(a.id)!.wc || notes.get(a.id)!.lw - notes.get(b.id)!.lw).slice(0, size);
  }
  if (type === 'DUE') return cands.filter((q) => (p(q)?.nr ?? Infinity) <= now).sort((a, b) => p(a)!.nr - p(b)!.nr).slice(0, size);
  if (type === 'MOCK' || type === 'QUESTION') return selectMock(cands, size);
  if (type === 'WEIGHTED') {
    const used = new Set<string>();
    return Object.entries(quota).flatMap(([area, n]) => {
      const picked = selectMock(cands.filter((q) => q.examArea === area && !used.has(q.primaryConceptId)), n);
      picked.forEach((q) => used.add(q.primaryConceptId));
      return picked;
    });
  }
  // 균형 출제: 미출제 개념 우선, 대단원 비중 유지, 개념당 1문항씩 순환
  const recent = new Set([...u.qp.entries()].filter(([, v]) => now - v.t < 600_000).map(([k]) => k.slice(0, k.lastIndexOf('|'))));
  const byConcept = new Map<string, Question[]>();
  cands.forEach((q) => byConcept.set(q.primaryConceptId, [...(byConcept.get(q.primaryConceptId) ?? []), q]));
  const pri: Pri[] = [...byConcept.entries()].map(([id, qs]) => {
    const rows = qs.map(p).filter((x): x is QP => !!x);
    const due = rows.filter((r) => r.nr <= now);
    return {
      id, chapter: qs[0].chapterId, neverSeen: !rows.length, progress: rows.filter((r) => r.ca > 0).length / qs.length,
      wrong: rows.reduce((a, r) => a + r.wa, 0), overdue: due.length ? Math.max(...due.map((r) => now - r.nr)) : -1,
      last: rows.length ? Math.max(...rows.map((r) => r.t)) : 0, mastered: rows.length === qs.length && rows.every((r) => r.lc && r.sg >= 2), tie: rnd(),
    };
  }).sort(cmpPri);
  const result: Question[] = [];
  const used = new Set<string>();
  const tiers = [pri.filter((x) => x.neverSeen), pri.filter((x) => !x.neverSeen)].filter((t) => t.length);
  tiers.forEach((tier, ti) => {
    if (result.length >= size) return;
    const single = ti !== tiers.length - 1;
    const share = new Map<string, number>();
    tier.forEach((x) => share.set(x.chapter, (share.get(x.chapter) ?? 0) + 1 / tier.length));
    let rounds = 0;
    while (result.length < size && !(single && rounds >= 1)) {
      rounds++;
      const queues = new Map<string, Pri[]>();
      for (const x of tier) if (byConcept.get(x.id)!.some((q) => !used.has(q.id))) queues.set(x.chapter, [...(queues.get(x.chapter) ?? []), x]);
      if (!queues.size) break;
      const picked = new Map<string, number>();
      let inRound = 0;
      while (result.length < size && queues.size) {
        const ch = [...queues.keys()].sort((a, b) =>
          (2 * (picked.get(a) ?? 0) + 1) / share.get(a)! - (2 * (picked.get(b) ?? 0) + 1) / share.get(b)! || cmpPri(queues.get(a)![0], queues.get(b)![0]))[0];
        const qu = queues.get(ch)!;
        const concept = qu.shift()!;
        if (!qu.length) queues.delete(ch);
        const q = byConcept.get(concept.id)!.filter((x) => !used.has(x.id)).sort((a, b) =>
          Number(recent.has(a.id)) - Number(recent.has(b.id)) || Number(!!p(a)) - Number(!!p(b)) ||
          (p(b)?.wa ?? 0) - (p(a)?.wa ?? 0) || (p(a)?.t ?? 0) - (p(b)?.t ?? 0) || rnd() - 0.5)[0];
        if (!q) continue;
        result.push(q); used.add(q.id); picked.set(ch, (picked.get(ch) ?? 0) + 1); inRound++;
      }
      if (!inRound) break;
    }
  });
  return result;
}

function selectMock(cands: Question[], size: number): Question[] {
  if (!cands.length || size <= 0) return [];
  const shuffled = [...cands].sort(() => rnd() - 0.5);
  const seen = new Set<string>();
  const first = shuffled.filter((q) => (seen.has(q.primaryConceptId) ? false : (seen.add(q.primaryConceptId), true)));
  const byCh = new Map<string, Question[]>();
  first.forEach((q) => byCh.set(q.chapterId, [...(byCh.get(q.chapterId) ?? []), q]));
  const share = new Map([...byCh.entries()].map(([k, v]) => [k, v.length / first.length]));
  const picked: Question[] = [];
  const count = new Map<string, number>();
  while (picked.length < size && byCh.size) {
    const ch = [...byCh.keys()].sort((a, b) => (2 * (count.get(a) ?? 0) + 1) / share.get(a)! - (2 * (count.get(b) ?? 0) + 1) / share.get(b)!)[0];
    const dq = byCh.get(ch)!;
    picked.push(dq.shift()!);
    count.set(ch, (count.get(ch) ?? 0) + 1);
    if (!dq.length) byCh.delete(ch);
  }
  if (picked.length < size) picked.push(...shuffled.filter((q) => !picked.includes(q)).slice(0, size - picked.length));
  return picked.sort(() => rnd() - 0.5);
}

export function weightedQuota(c: Content, subjectId?: string): Record<string, number> {
  const order = ['GENERAL', 'COMPANY', 'CPA_ACT', 'AUDIT_ACT', 'TAX_BASIC', 'CORP', 'INCOME', 'VAT', 'INH_LOCAL'];
  return Object.fromEntries(c.examAreas.filter((a) => a.subjectId === (subjectId ?? LAW)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).map((a) => [a.id, a.mockQuestions]));
}
