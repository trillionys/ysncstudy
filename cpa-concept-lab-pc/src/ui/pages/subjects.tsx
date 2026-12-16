import { useMemo, useState } from 'preact/hooks';
import { Bar, Modal, pct, TopBar, useApp, go } from '../app';
import { chapterStats, EXAM_SUBJECTS, packStats, ratio } from '../../domain/stats';
import { encodeScope, KIND_LABEL, scope, type Kind, type Scope } from '../../domain/selector';
import { MASTERY } from '../../domain/types';
import { quizHref } from './home';

export function SubjectsPage() {
  const { content, ov } = useApp();
  return (
    <>
      <TopBar title="과목" />
      <div class="page stack">
        {content.visibleSubjects.map((s) => {
          const cs = content.concepts.filter((c) => c.subjectId === s.id);
          const studied = cs.filter((c) => ov.mastery.get(c.id) !== 'NOT_STARTED').length;
          return (
            <a class="card" href={`#/subject/${s.id}`} style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
              <div class="row"><b class="spacer">{s.name}</b><span class="pill">{EXAM_SUBJECTS.find((e) => e.id === s.examSubject)?.name}</span></div>
              <div class="small muted" style={{ margin: '4px 0 8px' }}>{s.description}</div>
              <div class="small">대단원 {content.chaptersOf(s.id).length}개 · 개념 학습 {studied}/{cs.length}</div>
              <Bar v={cs.length ? studied / cs.length : 0} />
            </a>
          );
        })}
      </div>
    </>
  );
}

export function ExamSubjectPage({ id }: { id: string }) {
  const { content, store, version } = useApp();
  const packs = useMemo(() => packStats(id, content, store), [id, version]);
  const name = EXAM_SUBJECTS.find((e) => e.id === id)?.name ?? id;
  return (
    <>
      <TopBar title={`${name} 학습현황`} back />
      <div class="page stack">
        {packs.map(({ subject, stat }) => (
          <a class="card" href={`#/subject/${subject.id}`} style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
            <div class="row"><b class="spacer">{subject.name}</b><b>{pct(ratio(stat.completed, stat.total))}</b></div>
            <div class="small muted">학습 완료 {stat.completed}/{stat.total}개념 · 푼 문제 {stat.solved}/{stat.totalQuestions} · 정답률 {pct(ratio(stat.correct, stat.attempts))}</div>
            <Bar v={ratio(stat.completed, stat.total) ?? 0} />
          </a>
        ))}
      </div>
    </>
  );
}

export function SubjectPage({ id }: { id: string }) {
  const { content, store, ov, version } = useApp();
  const subject = content.subjects.find((s) => s.id === id);
  const [sheet, setSheet] = useState<{ scope: Scope; title: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const stats = useMemo(() => chapterStats(id, content, store, ov.mastery), [id, version]);
  if (!subject) return <div class="page empty">과목을 찾을 수 없습니다.</div>;
  const chapters = content.chaptersOf(id);
  const parts = [...new Set(chapters.map((c) => c.partTitle || ''))];
  return (
    <>
      <TopBar title={subject.name} back />
      <div class="page stack">
        <div class="row">
          <a class="btn primary" href={quizHref('BASIC', encodeScope(scope('SUBJECT', id)))}>과목 전체 기본 문제</a>
          <a class="btn" href={quizHref('ADVANCED', encodeScope(scope('SUBJECT', id)))}>과목 전체 심화 문제</a>
        </div>
        {parts.map((part) => (
          <div class="card">
            {part && <h2>{part}</h2>}
            <ul class="list">
              {chapters.filter((c) => (c.partTitle || '') === part).map((ch) => {
                const st = stats.find((x) => x.id === ch.id)!;
                const isOpen = open === ch.id;
                return (
                  <li>
                    <div class="li" onClick={() => setOpen(isOpen ? null : ch.id)}>
                      <span class="spacer"><span class="t">{ch.code}. {ch.title}</span><br />
                        <span class="small muted">개념 {st.studied}/{st.concepts} · 문제 {st.solved}/{st.questions} · 정답률 {pct(st.accuracy)}</span></span>
                      <button class="btn small" onClick={(e) => { e.stopPropagation(); setSheet({ scope: scope('CHAPTER', ch.id), title: ch.title }); }}>단원 문제 풀기</button>
                      <span class="muted">{isOpen ? '▾' : '▸'}</span>
                    </div>
                    {isOpen && content.sectionsOf(ch.id).map((sec) => (
                      <div style={{ padding: '4px 8px 10px 18px' }}>
                        <div class="row small" style={{ margin: '6px 0' }}><b class="spacer">{sec.title}</b>
                          <button class="chip" onClick={() => setSheet({ scope: scope('SECTION', sec.id), title: sec.title })}>중단원 문제</button></div>
                        {content.conceptsOfSection(sec.id).map((k) => {
                          const lv = ov.mastery.get(k.id) ?? 'NOT_STARTED';
                          return (
                            <a class="li" href={`#/concept/${k.id}`} style={{ padding: '6px 4px' }}>
                              <span class="spacer">{k.koreanName} <span class="small muted">{k.id}</span></span>
                              {store.cp.get(k.id)?.bm && <span>★</span>}
                              <span class={`pill ${lv === 'REVIEW_NEEDED' ? 'warn' : lv.includes('MASTER') ? 'ok' : lv === 'NOT_STARTED' ? '' : 'brand'}`}>{MASTERY[lv].label}</span>
                            </a>
                          );
                        })}
                      </div>
                    ))}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      {sheet && <StartSheet {...sheet} onClose={() => setSheet(null)} />}
    </>
  );
}

const DIFFS: { label: string; min: number; max: number }[] = [
  { label: '전체', min: 1, max: 5 }, { label: '쉬움', min: 1, max: 1 }, { label: '보통', min: 2, max: 2 }, { label: '어려움', min: 3, max: 3 }, { label: '실전', min: 4, max: 5 },
];

/** 단원 문제 풀기: 모드·난이도·유형 선택 */
export function StartSheet({ scope: base, title, onClose }: { scope: Scope; title: string; onClose: () => void }) {
  const { store } = useApp();
  const [mode, setMode] = useState(store.prefs.lastMode);
  const [diff, setDiff] = useState(DIFFS.find((d) => d.label === store.prefs.lastDifficulty) ?? DIFFS[0]);
  const [kind, setKind] = useState<Kind>((store.prefs.lastKind as Kind) in KIND_LABEL ? (store.prefs.lastKind as Kind) : 'ALL');
  const start = () => {
    store.updatePrefs({ lastDifficulty: diff.label, lastKind: kind });
    onClose();
    go(quizHref(mode, encodeScope({ ...base, min: diff.min, max: diff.max, kind })));
  };
  return (
    <Modal title={`${title} 문제 풀기`} onClose={onClose}>
      <div class="small muted">모드</div>
      <div class="row" style={{ margin: '4px 0 10px' }}>
        {(['BASIC', 'ADVANCED'] as const).map((m) => <button class="chip" aria-pressed={mode === m} onClick={() => setMode(m)}>{m === 'BASIC' ? '기본(초성 힌트)' : '심화(힌트 없음)'}</button>)}
      </div>
      <div class="small muted">난이도</div>
      <div class="row" style={{ margin: '4px 0 10px' }}>{DIFFS.map((d) => <button class="chip" aria-pressed={diff === d} onClick={() => setDiff(d)}>{d.label}</button>)}</div>
      <div class="small muted">문제 유형</div>
      <div class="row" style={{ margin: '4px 0 16px' }}>{(Object.keys(KIND_LABEL) as Kind[]).map((k) => <button class="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{KIND_LABEL[k]}</button>)}</div>
      <div class="row"><span class="spacer" /><button class="btn" onClick={onClose}>취소</button><button class="btn primary" onClick={start}>시작</button></div>
    </Modal>
  );
}
