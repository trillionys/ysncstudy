import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { TopBar, useApp } from '../app';
import { isChosungQuery, search } from '../../domain/search';
import { MASTERY, type MasteryLevel } from '../../domain/types';

/** 통합 개념 검색: 이름·초성·영문명·ID·정의, 과목 필터, 최근 검색어 */
export function SearchPage({ initial }: { initial: string }) {
  const { content, store, ov } = useApp();
  const [q, setQ] = useState(initial);
  const [subject, setSubject] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setQ(initial); }, [initial]);
  useEffect(() => { input.current?.focus(); }, []);

  const pool = useMemo(() => content.concepts.filter((c) => !subject || c.subjectId === subject), [subject]);
  const hits = useMemo(() => search(pool, q), [q, pool]);
  const remember = () => store.rememberSearch(q);

  return (
    <>
      <TopBar title="개념 검색" back />
      <div class="page narrow stack">
        <div class="row">
          <input ref={input} type="search" class="spacer" style={{ fontSize: '1.05rem' }} value={q} placeholder="개념 이름, 초성(ㄱㅁㅅㅅ), 영문명, 개념 ID"
            onInput={(e) => setQ((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter') remember(); }} aria-label="검색어" />
          <select value={subject} onChange={(e) => setSubject((e.target as HTMLSelectElement).value)} aria-label="과목 선택">
            <option value="">전체 과목</option>
            {content.visibleSubjects.map((s) => <option value={s.id}>{s.name}</option>)}
          </select>
        </div>

        {!q.trim() ? (
          <div class="card">
            <div class="row"><h2 class="spacer" style={{ margin: 0 }}>최근 검색어</h2>
              {store.prefs.recentSearches.length > 0 && <button class="btn small" onClick={() => store.updatePrefs({ recentSearches: [] })}>모두 지우기</button>}</div>
            {store.prefs.recentSearches.length ? (
              <div class="row" style={{ marginTop: 10 }}>{store.prefs.recentSearches.map((s) => <button class="chip" onClick={() => setQ(s)}>{s}</button>)}</div>
            ) : <p class="small muted">검색어를 입력하세요. 한글 초성만 입력해도 찾을 수 있어요. 예: ㅈㄱㅎㅂ → 자기회복</p>}
          </div>
        ) : (
          <>
            <div class="small muted">
              {hits.length ? `${hits.length}${hits.length >= 80 ? '+' : ''}개 개념` : '검색 결과가 없습니다.'}
              {isChosungQuery(q) && ' · 초성 검색'}
            </div>
            <ul class="list card">
              {hits.map(({ concept: c }) => {
                const lv = (ov.mastery.get(c.id) ?? 'NOT_STARTED') as MasteryLevel;
                return (
                  <li><a class="li" href={`#/concept/${c.id}`} onClick={remember}>
                    <span class="spacer">
                      <span class="t">{c.koreanName}</span>{c.englishName && <span class="small muted"> · {c.englishName}</span>}
                      <br /><span class="small muted">{content.subjects.find((s) => s.id === c.subjectId)?.name} · {content.chapterById.get(c.chapterId)?.title} · {c.id}</span>
                    </span>
                    {store.cp.get(c.id)?.bm && <span>★</span>}
                    <span class={`pill${lv === 'NOT_STARTED' ? '' : ' brand'}`}>{MASTERY[lv].label}</span>
                  </a></li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </>
  );
}
