import { useEffect, useRef, useState } from 'preact/hooks';
import { TopBar, useApp, go } from '../app';
import { articleKey, loadLaw } from '../../domain/content';
import { encodeScope, scope } from '../../domain/selector';
import type { LawArticle } from '../../domain/types';
import { MASTERY } from '../../domain/types';
import { StartSheet } from './subjects';
import { quizHref } from './home';

const VERIFY: Record<string, string> = {
  STATUTE_CHECKED: '조문 원문 대조', AUTHOR_REVIEWED: '작성자 검토', NEEDS_REVIEW: '검토 필요', OFFICIAL_VERIFIED: '공식 확인',
};

export function ConceptPage({ id }: { id: string }) {
  const { content, store, ov } = useApp();
  const c = content.conceptById.get(id);
  const [tab, setTab] = useState(store.prefs.conceptTab);
  const [sheet, setSheet] = useState(false);
  const cp = store.cp.get(id);
  const [memo, setMemo] = useState(cp?.me ?? '');
  const [articles, setArticles] = useState<LawArticle[]>([]);
  const memoRef = useRef(memo);
  memoRef.current = memo;

  useEffect(() => { if (c) store.markViewed(id); setMemo(store.cp.get(id)?.me ?? ''); }, [id]);
  // 메모 자동 저장(입력을 멈추면 0.8초 뒤, 화면을 떠날 때)
  useEffect(() => { const t = setTimeout(() => store.saveMemo(id, memo), 800); return () => clearTimeout(t); }, [memo, id]);
  useEffect(() => () => store.saveMemo(id, memoRef.current), [id]);
  useEffect(() => {
    if (!c?.articleRefs?.length) { setArticles([]); return; }
    void loadLaw().then((m) => setArticles([...new Set(c.articleRefs!.map(articleKey).filter(Boolean) as string[])].map((k) => m.get(k)).filter(Boolean) as LawArticle[]));
  }, [id]);

  if (!c) return <div class="page empty">개념을 찾을 수 없습니다: {id}</div>;
  const ch = content.chapterById.get(c.chapterId);
  const sec = content.sectionById.get(c.sectionId);
  const level = ov.mastery.get(id) ?? 'NOT_STARTED';
  const siblings = content.conceptsOfChapter(c.chapterId);
  const pos = siblings.findIndex((x) => x.id === id);
  const prev = siblings[pos - 1], next = siblings[pos + 1];
  const linked = content.byLinked.get(id) ?? [];
  const wrong = linked.filter((q) => ['BASIC', 'ADVANCED'].some((m) => { const w = store.wn.get(`${q.id}|${m}`); return w && !w.rs; })).length;
  const replace = (cid: string) => { history.replaceState(null, '', `#/concept/${cid}`); dispatchEvent(new HashChangeEvent('hashchange')); };

  return (
    <>
      <TopBar title="개념 학습" back />
      <div class="page narrow stack">
        <div class="card">
          <div class="crumb">{content.subjectName(c.subjectId)} › {ch?.partTitle ? `${ch.partTitle} › ` : ''}{ch?.code}. {ch?.title} › {sec?.title}</div>
          <div class="row" style={{ marginTop: 6 }}>
            <div class="spacer"><h2 style={{ margin: 0, fontSize: '1.45rem' }}>{c.koreanName} <span class="small muted">{c.id}</span></h2>
              {c.englishName && <div class="muted">{c.englishName}</div>}</div>
            <button class="btn" onClick={() => store.toggleBookmark(id)} aria-pressed={!!cp?.bm}>{store.cp.get(id)?.bm ? '★ 북마크됨' : '☆ 북마크'}</button>
          </div>
          <div class="row small" style={{ marginTop: 8 }}>
            <span class="pill brand">{MASTERY[level].label}</span>
            <span class="pill">{VERIFY[c.verificationStatus ?? ''] ?? '작성자 검토'}</span>
            {c.standardReference && <span class="muted">{c.standardReference}</span>}
          </div>
          {c.requiresReview && c.revisionNote && <p class="review">확인 필요 · {c.revisionNote}</p>}
          <div class="row" style={{ marginTop: 12 }}>
            <a class="btn primary" href={quizHref('BASIC', encodeScope(scope('CONCEPT', id)))}>기본 문제</a>
            <a class="btn" href={quizHref('ADVANCED', encodeScope(scope('CONCEPT', id)))}>심화 문제</a>
            <button class="btn" onClick={() => setSheet(true)}>난이도·유형 골라 풀기</button>
            {wrong > 0 && <a class="btn tonal" href={quizHref('BASIC', encodeScope(scope('WRONG', id)))}>오답 복습 {wrong}</a>}
            <span class="small muted">연결 문제 {linked.length}개</span>
          </div>
        </div>

        <div class="card">
          <div class="tabs" role="tablist">
            {(['SUMMARY', 'DETAIL'] as const).map((t) => (
              <button role="tab" aria-selected={tab === t} onClick={() => { setTab(t); store.updatePrefs({ conceptTab: t }); }}>{t === 'SUMMARY' ? '간단 요약' : '상세 학습'}</button>
            ))}
          </div>
          {tab === 'SUMMARY' ? (
            <>
              <div class="info"><div class="h">정의</div><div class="b">{c.definition}</div></div>
              {c.shortSummary && <div class="summary" style={{ marginTop: 12 }}>{c.shortSummary}</div>}
            </>
          ) : (
            c.sections.map((s, i) => (
              <details class="sec" open={i < 3}>
                <summary>{s.title}</summary>
                {s.body && <p>{s.body}</p>}
                {s.formulas?.map((f) => <div class="formula">{f}</div>)}
                {s.journal && (
                  <table class="t" style={{ marginTop: 8 }}><thead><tr><th>차변</th><th>대변</th><th>금액</th></tr></thead>
                    <tbody>{s.journal.map((j) => <tr><td>{j.dr}</td><td>{j.cr}</td><td>{j.amount}</td></tr>)}</tbody></table>
                )}
              </details>
            ))
          )}
        </div>

        {articles.length > 0 && (
          <div class="card">
            <h2>근거 조문 원문</h2>
            {articles.map((a) => <details class="sec"><summary>{a.lawName} {a.articleId}{a.title ? `(${a.title})` : ''}</summary><p>{a.text}</p></details>)}
          </div>
        )}

        <div class="card">
          <h2>내 메모</h2>
          <textarea rows={3} value={memo} maxLength={2000} placeholder="헷갈린 점, 암기 요령 등을 기록하세요" onInput={(e) => setMemo((e.target as HTMLTextAreaElement).value)} />
          <div class="small muted">{memo === (store.cp.get(id)?.me ?? '') ? (memo ? '저장됨' : '입력하면 자동으로 저장됩니다.') : '저장 중…'}</div>
        </div>

        {(c.relatedConceptIds?.length ?? 0) > 0 && (
          <div class="card">
            <h2>관련 개념</h2>
            <div class="row">{c.relatedConceptIds!.map((r) => content.conceptById.get(r)).filter(Boolean).map((r) => <a class="chip" href={`#/concept/${r!.id}`}>{r!.koreanName}</a>)}</div>
          </div>
        )}

        <div class="row">
          <button class="btn" disabled={!prev} onClick={() => prev && replace(prev.id)}>‹ 이전 개념</button>
          <span class="spacer small muted" style={{ textAlign: 'center' }}>{pos + 1} / {siblings.length} · {ch?.title}</span>
          <button class="btn" disabled={!next} onClick={() => next && replace(next.id)}>다음 개념 ›</button>
        </div>
      </div>
      {sheet && <StartSheet scope={scope('CONCEPT', id)} title={c.koreanName} onClose={() => setSheet(false)} />}
    </>
  );
}

export const openConcept = (id: string) => go(`#/concept/${id}`);
