import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Modal, pct, setLeaveGuard, TopBar, useApp, go } from '../app';
import { chosungHint, encodeSlots, grade, gradeChoice, gradeSlots, letterCount, slotHits } from '../../domain/grader';
import { candidatesFor, decodeScope, emptyMessage, encodeScope, KIND_LABEL, scope, SCOPE_LABEL, select, weightedQuota, type Kind, type ScopeType } from '../../domain/selector';
import { articleKey, loadLaw } from '../../domain/content';
import { evaluate, fmtNum } from '../../domain/calc';
import type { LawArticle, Mode, Question } from '../../domain/types';
import { MODE_LABEL } from '../../domain/types';
import { quizHref } from './home';

const TYPE_LABEL: Record<string, string> = {
  definition: '정의', situation: '상황 판단', comparison: '개념 비교', exception: '예외', correction: '잘못된 설명 수정', classification: '분류 판단',
  treatment: '처리방법', formula: '공식 구성', calculation: '계산', choice: '4지선다', matching: '개념 매칭', order: '순서 배열', journal: '분개 계정 선택',
  number: '숫자·기간', effect: '법률효과', procedure: '절차',
};
const DIFF = (d: number) => (d <= 1 ? '쉬움' : d === 2 ? '보통' : d === 3 ? '어려움' : '실전');
const MAX_REQUEUE = 5;

interface Res { ok: boolean; answer: string; skipped: boolean }

export function QuizPage({ q: params }: { q: URLSearchParams }) {
  const { content, store, now } = useApp();
  const mode = (params.get('mode') === 'ADVANCED' ? 'ADVANCED' : 'BASIC') as Mode;
  const sc = decodeScope(params.get('scope') ?? undefined);
  const size = Number(params.get('size')) || store.prefs.sessionSize;
  const initial = useMemo(() => {
    const quota = sc.type === 'WEIGHTED' ? weightedQuota(content, sc.id) : {};
    const n = sc.type === 'QUESTION' ? 1 : Object.keys(quota).length ? Object.values(quota).reduce((a, b) => a + b, 0) : size;
    return select(candidatesFor(sc, content, store, Date.now()), mode, sc.type, n, store, Date.now(), quota);
  }, []);
  useEffect(() => { if (sc.type !== 'QUESTION') store.updatePrefs({ lastScope: encodeScope(sc), lastMode: mode }); }, []);

  const [qs, setQs] = useState<Question[]>(initial);
  const [i, setI] = useState(0);
  const [input, setInput] = useState('');
  const [choice, setChoice] = useState<string | null>(null);
  const [slots, setSlots] = useState<(string | null)[]>([]);
  const [res, setRes] = useState<Res | null>(null);
  const [hist, setHist] = useState<{ q: Question; r: Res }[]>([]);
  const [requeued, setRequeued] = useState<Set<string>>(new Set());
  const [finished, setFinished] = useState(false);
  const [calcOpen, setCalcOpen] = useState(true);
  const [peek, setPeek] = useState<string | null>(null);
  const shownAt = useRef(Date.now());
  const start = useRef(Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const q = qs[i];
  const answered = hist.length;
  const correct = hist.filter((h) => h.r.ok).length;

  // 풀던 중 다른 화면으로 가거나 창을 닫으면 확인
  const midSession = !finished && (answered > 0 || !!input.trim() || choice != null);
  useEffect(() => {
    setLeaveGuard(midSession ? () => confirm(answered
      ? `문제 풀이를 그만둘까요?\n지금까지 제출한 ${answered}문제의 기록과 오답은 이미 저장되었습니다.`
      : '문제 풀이를 그만둘까요? 입력하던 답은 저장되지 않습니다.') : null);
    const bu = (e: BeforeUnloadEvent) => { if (midSession) e.preventDefault(); };
    addEventListener('beforeunload', bu);
    return () => removeEventListener('beforeunload', bu);
  }, [midSession, answered]);
  useEffect(() => () => setLeaveGuard(null), []);
  useEffect(() => { shownAt.current = Date.now(); inputRef.current?.focus(); }, [i, qs.length === 0]);

  const canSubmit = q && !res && (q.inputType === 'choice' ? choice != null : q.inputType === 'slots' ? slots.length === (q.slots?.length ?? 0) && slots.every((s) => s) : input.trim() !== '');

  function submit(skip = false) {
    if (!q || res || (!skip && !canSubmit)) return;
    const labels = (q.slots ?? []).map((s) => s[0]);
    const answers = (q.slots ?? []).map((s) => s[1]);
    const answer = skip ? '' : q.inputType === 'choice' ? choice! : q.inputType === 'slots' ? encodeSlots(labels, slots) : input.trim();
    const g = skip ? { isCorrect: false } : q.inputType === 'choice' ? gradeChoice(choice, q.blankAnswer) : q.inputType === 'slots' ? gradeSlots(slots, answers) : grade(answer, q.blankAnswer, q.acceptedAnswers, q.unit);
    const r: Res = { ok: g.isCorrect, answer: skip ? '(모름)' : answer, skipped: skip };
    setRes(r);
    setHist((h) => [...h, { q, r }]);
    if (!r.ok && requeued.size < MAX_REQUEUE && !requeued.has(q.id) && sc.type !== 'WEIGHTED') {
      setQs((x) => [...x, q]);
      setRequeued((s) => new Set([...s, q.id]));
    }
    store.recordAnswer(q, mode, r.answer, r.ok, Date.now() - shownAt.current, Date.now(), content);
  }
  function next() {
    if (i + 1 >= qs.length) { setFinished(true); setLeaveGuard(null); return; }
    setI(i + 1); setInput(''); setChoice(null); setSlots([]); setRes(null);
  }

  // 단축키: 1~9 보기 선택, Enter 제출/다음
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!q || finished || (e.target as HTMLElement).closest?.('.calc')) return;
      const typing = (e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA' || (e.target as HTMLElement).tagName === 'SELECT';
      if (e.key === 'Enter' && !e.isComposing) {
        if (res) { e.preventDefault(); next(); } else if (canSubmit && (!typing || (e.target as HTMLElement) === inputRef.current)) { e.preventDefault(); submit(); }
      } else if (!typing && !res && q.inputType === 'choice' && /^[1-9]$/.test(e.key)) {
        const c = q.choices?.[Number(e.key) - 1];
        if (c) setChoice(c);
      }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });

  if (!qs.length) {
    return (<><TopBar title="문제 풀이" back /><div class="page narrow"><div class="card empty">{emptyMessage(sc)}<div class="row" style={{ justifyContent: 'center', marginTop: 12 }}>
      {(sc.min !== 1 || sc.max !== 5 || sc.kind !== 'ALL') && <a class="btn primary" href={quizHref(mode, encodeScope({ ...sc, min: 1, max: 5, kind: 'ALL' }))}>전체 난이도·유형으로 풀기</a>}
      <a class="btn" href="#/">홈으로</a></div></div></div></>);
  }
  if (finished) return <Summary hist={hist} mode={mode} sc={sc} total={qs.length} />;

  const concept = content.conceptById.get(q.primaryConceptId);
  const isRetry = requeued.has(q.id) && qs.findIndex((x) => x.id === q.id) !== i;
  const labels = (q.slots ?? []).map((s) => s[0]);
  const answers = (q.slots ?? []).map((s) => s[1]);
  const hits = res && q.inputType === 'slots' ? slotHits(slots, answers) : [];
  const text = q.questionText.split('(______)');
  const filled = res && q.inputType === 'text' ? ` ${q.blankAnswer} ` : ' ______ ';

  return (
    <>
      <TopBar title={`문제 풀이 · ${MODE_LABEL[mode]} 모드`} back />
      <div class="page">
        <div class="row small" style={{ marginBottom: 6 }}>
          <b>{i + 1} / {qs.length}</b><span class="muted">· {SCOPE_LABEL[sc.type]}</span><span class="spacer" />
          {(sc.type === 'MOCK' || sc.type === 'WEIGHTED') && <Clock start={start.current} now={now} />}
          <span>정답 {correct}/{answered}</span>
        </div>
        <div class="progress" style={{ marginBottom: 16 }}><i style={{ width: `${((i + (res ? 1 : 0)) / qs.length) * 100}%` }} /></div>
        <div class="qwrap">
          <div class="card">
            <div class="row small" style={{ marginBottom: 10 }}>
              <span class="pill brand">{TYPE_LABEL[q.questionType] ?? q.questionType}</span><span class="pill">{DIFF(q.difficulty)}</span>
              {isRetry && <span class="pill bad">다시 풀기</span>}
              {q.examReferenceNumbers?.length ? <span class="pill">출제범위 {q.examReferenceNumbers.slice(0, 3).join(',')}</span> : null}
              <span class="spacer" /><span class="muted">{concept?.koreanName}</span>
            </div>
            <div class="qtext">
              {text.length > 1 ? <>{text[0]}<span class="blank">{filled}</span>{text.slice(1).join('(______)')}</> : q.questionText}
              {mode === 'BASIC' && q.inputType === 'text' && (
                <div class="hint">초성 힌트 <b>{chosungHint(q.blankAnswer)}</b> <span class="small">({letterCount(q.blankAnswer)}자)</span></div>
              )}
              {q.unit && <div class="small muted" style={{ marginTop: 6 }}>단위: {q.unit} (숫자만 입력해도 됩니다)</div>}
            </div>

            {q.inputType === 'choice' && (q.choices ?? []).map((c, n) => {
              const cls = res ? (c === q.blankAnswer ? 'right' : c === choice ? 'wrong' : '') : c === choice ? 'sel' : '';
              return <button class={`opt ${cls}`} disabled={!!res} onClick={() => setChoice(c)}><span class="n">{n + 1}</span><span>{c}</span></button>;
            })}

            {q.inputType === 'slots' && (
              <div style={{ marginTop: 10 }}>
                {labels.map((l, n) => (
                  <div class={`slot ${res ? (hits[n] ? 'right' : 'wrong') : ''}`}>
                    <span>{q.questionType === 'order' ? `${n + 1}단계` : l}</span>
                    {res ? <span>{hits[n] ? '✓ ' : '✗ '}{slots[n] ?? '(선택 안 함)'}{!hits[n] && <b> → {answers[n]}</b>}</span> : (
                      <select value={slots[n] ?? ''} onChange={(e) => { const v = [...slots]; while (v.length < labels.length) v.push(null); v[n] = (e.target as HTMLSelectElement).value || null; setSlots(v); }}>
                        <option value="">선택</option>{(q.choices ?? []).map((c) => <option value={c}>{c}</option>)}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            )}

            {q.inputType === 'text' && !res && (
              <div class="row" style={{ marginTop: 14 }}>
                <input ref={inputRef} type="text" class="spacer" style={{ minWidth: 240, fontSize: '1.05rem' }} placeholder="빈칸에 들어갈 답 (Enter로 제출)" value={input}
                  onInput={(e) => setInput((e.target as HTMLInputElement).value)} aria-label="답 입력" />
              </div>
            )}

            {!res ? (
              <div class="row" style={{ marginTop: 14 }}>
                <button class="btn" onClick={() => submit(true)}>모르겠음</button>
                <button class="btn primary spacer" disabled={!canSubmit} onClick={() => submit()}>제출</button>
              </div>
            ) : (
              <>
                <div class={`verdict ${res.ok ? 'ok' : 'bad'}`}>{res.ok ? '정답입니다' : res.skipped ? '정답을 확인하세요' : '오답입니다'}
                  {!res.ok && q.inputType === 'text' && !res.skipped && <span style={{ fontWeight: 400 }}> · 내 답: {res.answer}</span>}</div>
                <Explanation q={q} onOpen={setPeek} />
                <div class="row" style={{ marginTop: 14 }}>
                  <button class="btn" onClick={() => setPeek(q.primaryConceptId)}>관련 개념 자세히 보기</button>
                  <span class="spacer" />
                  <button class="btn primary" onClick={next}>{i + 1 >= qs.length ? '결과 보기' : '다음 문제'} <span class="kbd">Enter</span></button>
                </div>
              </>
            )}
          </div>
          <div>
            <div class="row small" style={{ marginBottom: 6 }}><b class="spacer">계산기</b><button class="btn small" onClick={() => setCalcOpen(!calcOpen)}>{calcOpen ? '접기' : '펼치기'}</button></div>
            {calcOpen && <Calculator onInsert={!res && q.inputType === 'text' ? (v) => setInput(v) : undefined} />}
          </div>
        </div>
      </div>
      {peek && <ConceptPeek id={peek} onClose={() => setPeek(null)} onOpen={setPeek} />}
    </>
  );
}

function Clock({ start, now }: { start: number; now: number }) {
  const [t, setT] = useState(Date.now());
  useEffect(() => { const x = setInterval(() => setT(Date.now()), 1000); return () => clearInterval(x); }, []);
  const s = Math.max(0, Math.floor((t - start) / 1000));
  void now;
  return <span style={{ color: 'var(--brand)' }}>⏱ 총 {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}

function Info({ h, b }: { h: string; b?: string | null }) {
  if (!b || !b.trim()) return null;
  return <div class="info"><div class="h">{h}</div><div class="b">{b}</div></div>;
}

export function Explanation({ q, onOpen }: { q: Question; onOpen: (id: string) => void }) {
  const { content } = useApp();
  const c = content.conceptById.get(q.primaryConceptId);
  const [arts, setArts] = useState<LawArticle[]>([]);
  useEffect(() => {
    const refs = [...(q.standardReference ?? '').split(','), ...(c?.articleRefs ?? [])].map((r) => articleKey(r.trim())).filter(Boolean) as string[];
    if (!refs.length) return;
    void loadLaw().then((m) => setArts([...new Set(refs)].map((k) => m.get(k)).filter(Boolean).slice(0, 2) as LawArticle[]));
  }, [q.id]);
  const alts = (q.acceptedAnswers ?? []).filter((a) => a !== q.blankAnswer);
  return (
    <div style={{ marginTop: 10 }}>
      <Info h="[정답]" b={`${q.blankAnswer}${q.unit ? ` (${q.unit})` : ''}${alts.length ? `\n인정 표기: ${alts.join(', ')}` : ''}`} />
      <Info h={`[핵심 개념] ${c?.koreanName ?? ''}`} b={c?.definition} />
      <Info h="[왜 이 답이 정답인지]" b={q.explanation} />
      <Info h="[헷갈리기 쉬운 개념]" b={q.confusion ?? c?.comparison} />
      <Info h="[자주 틀리는 함정]" b={c?.commonMistakes} />
      <Info h="[CPA 출제 포인트]" b={c?.examTips} />
      {(q.calculation || (q.questionType === 'calculation' && c?.formula)) && <Info h="[계산문제] 공식·대입·계산 순서·결과" b={[c?.formula ? `공식: ${c.formula}` : null, q.calculation].filter(Boolean).join('\n')} />}
      {arts.map((a) => <Info h={`[조문 원문] ${a.lawName} ${a.articleId}${a.title ? `(${a.title})` : ''}`} b={a.text.length > 600 ? a.text.slice(0, 600) + ' …' : a.text} />)}
      {q.standardReference && <div class="small muted" style={{ marginTop: 8 }}>기준: {q.standardReference}</div>}
      <div class="row" style={{ marginTop: 10 }}>
        {[...new Set([...q.conceptIds, ...(c?.relatedConceptIds ?? [])])].slice(0, 8).map((id) => content.conceptById.get(id)).filter(Boolean)
          .map((k) => <button class="chip" onClick={() => onOpen(k!.id)}>{k!.koreanName}</button>)}
      </div>
    </div>
  );
}

function Summary({ hist, mode, sc, total }: { hist: { q: Question; r: { ok: boolean; answer: string } }[]; mode: Mode; sc: ReturnType<typeof decodeScope>; total: number }) {
  const correct = hist.filter((h) => h.r.ok).length;
  const acc = hist.length ? correct / hist.length : 0;
  const suggestAdvanced = mode === 'BASIC' && hist.length >= 5 && acc >= 0.8;
  const wrongs = hist.filter((h) => !h.r.ok);
  return (
    <>
      <TopBar title="풀이 결과" />
      <div class="page narrow stack">
        {suggestAdvanced && <div class="card"><b>기본 단계 통과</b><p>이번 세트 정답률이 80% 이상입니다. 같은 범위를 힌트 없는 심화 모드로 이어서 풀어 보세요.</p>
          <a class="btn primary" href={quizHref('ADVANCED', encodeScope(sc))}>심화 모드로 이동</a></div>}
        <div class="card">
          <h2>{sc.type === 'WEIGHTED' ? `CPA 실전 비중 모의 점수: ${((correct * 100) / Math.max(1, total)).toFixed(1)}점 / 100점` : `정답 ${correct} / ${hist.length} (${pct(acc)})`}</h2>
          <ul class="list">
            {hist.map(({ q, r }) => (
              <li><a class="li" href={`#/concept/${q.primaryConceptId}`}><span class={`pill ${r.ok ? 'ok' : 'bad'}`}>{r.ok ? '정답' : '오답'}</span>
                <span class="spacer small">{q.questionText.replace('(______)', '___').slice(0, 90)}</span><span class="small muted">정답: {q.blankAnswer.slice(0, 30)}</span></a></li>
            ))}
          </ul>
        </div>
        <div class="row">
          <a class="btn primary" href={quizHref(mode, encodeScope(sc))}>같은 범위 다시 풀기</a>
          {wrongs.length > 0 && <a class="btn tonal" href={quizHref(mode, encodeScope(scope('WRONG')))}>오답만 다시 풀기</a>}
          <a class="btn" href="#/">홈으로</a>
        </div>
      </div>
    </>
  );
}

/* ── 계산기 ── */
const KEYS = ['C', '(', ')', '⌫', '÷', '7', '8', '9', '%', '×', '4', '5', '6', '^', '−', '1', '2', '3', '±', '+', '0', '00', '.', 'ANS', '='];
export function Calculator({ onInsert }: { onInsert?: (v: string) => void }) {
  const [expr, setExpr] = useState('');
  const [last, setLast] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [hist, setHist] = useState<{ e: string; v: number }[]>([]);
  let preview = '';
  try { preview = expr ? fmtNum(evaluate(expr)) : ''; } catch { preview = ''; }
  const press = (k: string) => {
    setErr('');
    if (k === 'C') setExpr('');
    else if (k === '⌫') setExpr(expr.slice(0, -1));
    else if (k === 'ANS') { if (last != null) setExpr(expr + String(last)); }
    else if (k === '±') setExpr(expr ? `−(${expr})` : '−');
    else if (k === '=') {
      try { const v = evaluate(expr); setHist([{ e: expr, v }, ...hist].slice(0, 5)); setLast(v); setExpr(String(v)); } catch { setErr('계산할 수 없는 식입니다'); }
    } else if ('+−×÷^'.includes(k) && !expr && last != null && k !== '−') setExpr(String(last) + k);
    else setExpr(expr + k);
  };
  const onKey = (e: KeyboardEvent) => {
    const map: Record<string, string> = { Enter: '=', '=': '=', Backspace: '⌫', Escape: 'C', '*': '×', '/': '÷', '-': '−', '+': '+', '%': '%', '(': '(', ')': ')', '.': '.', '^': '^' };
    if (/^[0-9]$/.test(e.key)) { press(e.key); e.preventDefault(); e.stopPropagation(); }
    else if (map[e.key]) { press(map[e.key]); e.preventDefault(); e.stopPropagation(); }
  };
  return (
    <div class="calc" tabIndex={0} onKeyDown={onKey} aria-label="계산기(클릭 후 키보드로 입력)">
      <div class="screen"><div class="expr">{expr || '0'}</div><div class="res">{err || (preview ? `= ${preview}` : '')}</div></div>
      <div class="keys">{KEYS.map((k) => <button class={k === '=' ? 'eq' : /^[0-9.]|00$/.test(k) && k !== 'ANS' ? 'num' : ''} onClick={() => press(k)}>{k}</button>)}</div>
      {onInsert && preview && <button class="btn small block" style={{ marginTop: 6 }} onClick={() => onInsert(preview.replace(/,/g, ''))}>결과를 답에 넣기</button>}
      {hist.map((h) => <div class="small muted" style={{ textAlign: 'right', cursor: 'pointer' }} onClick={() => setExpr(expr + String(h.v))}>{h.e} = <b>{fmtNum(h.v)}</b></div>)}
      <div class="small muted">계산기를 누른 뒤 키보드로 입력할 수 있습니다.</div>
    </div>
  );
}

/* ── 범위 선택 ── */
const SETUP_TYPES: ScopeType[] = ['ALL', 'SUBJECT', 'WEIGHTED', 'CHAPTER', 'UNSTUDIED', 'WRONG', 'WEAK', 'BOOKMARK', 'RECENT', 'DUE', 'MOCK'];
export function SetupPage() {
  const { content, store } = useApp();
  const last = decodeScope(store.prefs.lastScope);
  const [type, setType] = useState<ScopeType>(SETUP_TYPES.includes(last.type) ? last.type : 'ALL');
  const [target, setTarget] = useState<string>(last.id ?? '');
  const [mode, setMode] = useState<Mode>(store.prefs.lastMode);
  const [size, setSize] = useState(store.prefs.sessionSize);
  const [kind, setKind] = useState<Kind>('ALL');
  const needs = type === 'SUBJECT' || type === 'CHAPTER' || type === 'WEIGHTED';
  const ok = !needs || !!target;
  const startQuiz = () => { store.updatePrefs({ sessionSize: size }); go(quizHref(mode, encodeScope(scope(type, target || undefined, { kind })), size)); };
  return (
    <>
      <TopBar title="문제 풀이 범위 선택" back />
      <div class="page narrow stack">
        <div class="card">
          <h2>모드</h2>
          <div class="row">{(['BASIC', 'ADVANCED'] as Mode[]).map((m) => <button class="chip" aria-pressed={mode === m} onClick={() => setMode(m)}>{m === 'BASIC' ? '기본 · 초성 힌트' : '심화 · 힌트 없음'}</button>)}</div>
        </div>
        <div class="card">
          <h2>범위</h2>
          <div class="row">{SETUP_TYPES.map((t) => <button class="chip" aria-pressed={type === t} onClick={() => { setType(t); setTarget(''); }}>{SCOPE_LABEL[t]}</button>)}</div>
          <div style={{ marginTop: 12 }}>
            {type === 'SUBJECT' && <select value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}><option value="">과목 선택</option>{content.visibleSubjects.map((s) => <option value={s.id}>{s.name}</option>)}</select>}
            {type === 'WEIGHTED' && <select value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}><option value="">과목 선택</option><option value="CPA-LAW">기업법(40문항)</option><option value="TX">세법개론(40문항)</option></select>}
            {type === 'CHAPTER' && <select value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}><option value="">대단원 선택</option>
              {content.visibleSubjects.map((s) => <optgroup label={s.name}>{content.chaptersOf(s.id).map((c) => <option value={c.id}>{c.code}. {c.title}</option>)}</optgroup>)}</select>}
          </div>
        </div>
        <div class="card">
          <h2>문제 수 · 유형</h2>
          <div class="row">{[10, 20, 30, 50].map((n) => <button class="chip" aria-pressed={size === n} onClick={() => setSize(n)}>{n}문제</button>)}</div>
          <div class="row" style={{ marginTop: 10 }}>{(Object.keys(KIND_LABEL) as Kind[]).map((k) => <button class="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{KIND_LABEL[k]}</button>)}</div>
        </div>
        <button class="btn primary block" disabled={!ok} onClick={startQuiz}>시작</button>
      </div>
    </>
  );
}
export { Modal };

/** 문제 풀이를 떠나지 않고 개념을 보는 창(같은 탭·같은 저장소) */
function ConceptPeek({ id, onClose, onOpen }: { id: string; onClose: () => void; onOpen: (id: string) => void }) {
  const { content, store } = useApp();
  const c = content.conceptById.get(id);
  useEffect(() => { if (c) store.markViewed(id); }, [id]);
  if (!c) return null;
  return (
    <div class="modal-bg" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="modal" role="dialog" aria-modal="true" aria-label={c.koreanName} style={{ width: 'min(760px, 94vw)', maxHeight: '86vh', overflow: 'auto' }}>
        <div class="row"><h3 class="spacer" style={{ margin: 0 }}>{c.koreanName} <span class="small muted">{c.id}</span></h3>
          <button class="btn small" onClick={() => store.toggleBookmark(id)}>{store.cp.get(id)?.bm ? '★ 북마크됨' : '☆ 북마크'}</button>
          <button class="btn small" onClick={onClose}>닫기</button></div>
        <div class="info"><div class="h">정의</div><div class="b">{c.definition}</div></div>
        {c.shortSummary && <div class="summary" style={{ marginTop: 10 }}>{c.shortSummary}</div>}
        {c.sections.filter((x) => x.type !== 'DEFINITION').map((x) => (
          <details class="sec" style={{ marginTop: 8 }}><summary>{x.title}</summary>{x.body && <p>{x.body}</p>}{x.formulas?.map((f) => <div class="formula">{f}</div>)}</details>
        ))}
        {(c.relatedConceptIds?.length ?? 0) > 0 && <div class="row" style={{ marginTop: 10 }}>{c.relatedConceptIds!.map((r) => content.conceptById.get(r)).filter(Boolean).map((r) => <button class="chip" onClick={() => onOpen(r!.id)}>{r!.koreanName}</button>)}</div>}
      </div>
    </div>
  );
}
