import { useMemo, useState } from 'preact/hooks';
import { TopBar, useApp } from '../app';
import { encodeScope, scope } from '../../domain/selector';
import { MODE_LABEL, type Mode, type Question, type WN } from '../../domain/types';
import { quizHref } from './home';

type Filter = 'OPEN' | 'DONE' | 'ALL';

/** 오답노트: 과목·단원별 묶음, 단원·개념 단위 다시 풀기, 수동 해결 처리 */
export function WrongPage() {
  const { content, store, version } = useApp();
  const [filter, setFilter] = useState<Filter>('OPEN');
  const [subject, setSubject] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => {
    const out: { key: string; q: Question; mode: Mode; w: WN }[] = [];
    for (const [key, w] of store.wn) {
      const i = key.lastIndexOf('|');
      const q = content.questionById.get(key.slice(0, i));
      if (!q?.isActive) continue;
      out.push({ key, q, mode: key.slice(i + 1) as Mode, w });
    }
    return out.sort((a, b) => b.w.lw - a.w.lw);
  }, [version]);

  const shown = rows.filter((r) => (filter === 'ALL' || (filter === 'OPEN') !== r.w.rs) && (!subject || r.q.subjectId === subject));
  const openCount = rows.filter((r) => !r.w.rs).length;
  const byChapter = new Map<string, typeof shown>();
  shown.forEach((r) => { const l = byChapter.get(r.q.chapterId) ?? []; l.push(r); byChapter.set(r.q.chapterId, l); });
  const chapters = [...byChapter.keys()].map((id) => content.chapterById.get(id)!).filter(Boolean)
    .sort((a, b) => a.subjectId.localeCompare(b.subjectId) || a.sortOrder - b.sortOrder);
  const subjects = content.visibleSubjects.filter((s) => rows.some((r) => r.q.subjectId === s.id));

  return (
    <>
      <TopBar title="오답노트" />
      <div class="page stack">
        <div class="card row">
          <div class="spacer">
            <div class="small muted">미해결 오답</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800 }}>{openCount}문항</div>
            <div class="small muted">다시 풀어 맞히면 자동으로 해결됩니다.</div>
          </div>
          <a class="btn primary" href={quizHref('BASIC', encodeScope(scope('WRONG')))}>기본 오답 다시 풀기</a>
          <a class="btn" href={quizHref('ADVANCED', encodeScope(scope('WRONG')))}>심화 오답 다시 풀기</a>
        </div>

        <div class="row">
          {(['OPEN', 'DONE', 'ALL'] as Filter[]).map((f) => (
            <button class="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>{{ OPEN: '미해결', DONE: '해결됨', ALL: '전체' }[f]}</button>
          ))}
          <span class="spacer" />
          <select value={subject} onChange={(e) => setSubject((e.target as HTMLSelectElement).value)} aria-label="과목 선택">
            <option value="">전체 과목</option>
            {subjects.map((s) => <option value={s.id}>{s.name}</option>)}
          </select>
        </div>

        {!shown.length && <p class="empty">{filter === 'OPEN' ? '미해결 오답이 없습니다. 틀린 문제는 여기에 모입니다.' : '해당하는 오답이 없습니다.'}</p>}

        {chapters.map((ch) => {
          const list = byChapter.get(ch.id)!;
          const unresolved = list.filter((r) => !r.w.rs);
          const isOpen = open === ch.id || chapters.length <= 2;
          const modes = [...new Set(unresolved.map((r) => r.mode))];
          return (
            <div class="card">
              <div class="row" style={{ cursor: 'pointer' }} onClick={() => setOpen(isOpen ? null : ch.id)}>
                <div class="spacer">
                  <div class="small muted">{content.subjects.find((s) => s.id === ch.subjectId)?.name} · {ch.code}</div>
                  <b>{ch.title}</b>
                </div>
                <span class="pill bad">{unresolved.length} 미해결</span>
                <span class="pill">{list.length}건</span>
                {modes.map((m) => (
                  <a class="btn small tonal" href={quizHref(m, encodeScope(scope('WRONG', ch.id)))} onClick={(e) => e.stopPropagation()}
                    title="이 단원의 미해결 오답만 다시 풉니다">{MODE_LABEL[m]} 단원 오답 풀기</a>
                ))}
                <span class="muted">{isOpen ? '▾' : '▸'}</span>
              </div>
              {isOpen && (
                <ul class="list" style={{ marginTop: 10 }}>
                  {list.map(({ key, q, mode, w }) => (
                    <li>
                      <div class="li" style={{ alignItems: 'flex-start' }}>
                        <span class={`pill ${w.rs ? 'ok' : 'bad'}`}>{w.rs ? '해결' : MODE_LABEL[mode]}</span>
                        <div class="spacer">
                          <div class="small">{q.questionText.replace('(______)', '(  ?  )')}</div>
                          <div class="small muted" style={{ marginTop: 4 }}>
                            내 답: <s>{w.ua || '(빈칸)'}</s> · 정답: <b>{q.blankAnswer}</b> · 틀린 횟수 {w.wc}회 · 최근 {new Date(w.lw).toLocaleDateString()}
                          </div>
                        </div>
                        <div class="row" style={{ flexWrap: 'nowrap' }}>
                          <a class="btn small" href={quizHref(mode, encodeScope(scope('QUESTION', q.id)))}>다시 풀기</a>
                          <a class="btn small" href={`#/concept/${q.primaryConceptId}`}>개념</a>
                          <button class="btn small" onClick={() => store.setWrongResolved(key, !w.rs)}>{w.rs ? '미해결로' : '해결 처리'}</button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
