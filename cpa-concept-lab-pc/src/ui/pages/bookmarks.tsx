import { TopBar, useApp } from '../app';
import { encodeScope, scope } from '../../domain/selector';
import { quizHref } from './home';

/** 북마크·메모한 개념 모아보기 */
export function BookmarksPage() {
  const { content, store } = useApp();
  const rows = [...store.cp.entries()]
    .filter(([id, c]) => (c.bm || c.me.trim()) && content.conceptById.get(id)?.isActive)
    .map(([id, c]) => ({ k: content.conceptById.get(id)!, c }))
    .sort((a, b) => a.k.subjectId.localeCompare(b.k.subjectId) || a.k.sortOrder - b.k.sortOrder);
  const marked = rows.filter((r) => r.c.bm);
  const memos = rows.filter((r) => !r.c.bm);

  return (
    <>
      <TopBar title="북마크 · 메모" />
      <div class="page narrow stack">
        <div class="card row">
          <span class="spacer">북마크 {marked.length}개 · 메모만 있는 개념 {memos.length}개</span>
          {marked.length > 0 && <>
            <a class="btn primary" href={quizHref('BASIC', encodeScope(scope('BOOKMARK')))}>북마크 기본 문제</a>
            <a class="btn" href={quizHref('ADVANCED', encodeScope(scope('BOOKMARK')))}>북마크 심화 문제</a>
          </>}
        </div>
        {!rows.length && <p class="empty">아직 북마크나 메모가 없습니다. 개념 화면에서 ☆ 북마크를 누르거나 메모를 남겨 보세요.</p>}
        {[['북마크', marked], ['메모', memos]].map(([title, list]) => (list as typeof rows).length > 0 && (
          <div class="card">
            <h2>{title as string}</h2>
            <ul class="list">
              {(list as typeof rows).map(({ k, c }) => (
                <li>
                  <div class="li" style={{ alignItems: 'flex-start' }}>
                    <a class="spacer" href={`#/concept/${k.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                      <span class="t">{k.koreanName}</span><br />
                      <span class="small muted">{content.subjects.find((s) => s.id === k.subjectId)?.name} · {content.chapterById.get(k.chapterId)?.title}</span>
                      {c.me.trim() && <div class="small" style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>📝 {c.me.length > 160 ? c.me.slice(0, 160) + '…' : c.me}</div>}
                    </a>
                    <button class="btn small" onClick={() => store.toggleBookmark(k.id)} aria-label={c.bm ? '북마크 해제' : '북마크'}>{c.bm ? '★ 해제' : '☆ 북마크'}</button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </>
  );
}
