import { createContext } from 'preact';
import { useContext, useEffect, useMemo, useState } from 'preact/hooks';
import type { Content } from '../domain/content';
import { overview, type Overview } from '../domain/stats';
import type { UserStore } from '../store/user';
import type { SyncEngine, SyncStatus } from '../sync/engine';
import { HomePage } from './pages/home';
import { SubjectsPage, SubjectPage, ExamSubjectPage } from './pages/subjects';
import { ConceptPage } from './pages/concept';
import { QuizPage, SetupPage } from './pages/quiz';
import { WrongPage } from './pages/wrong';
import { StatsPage } from './pages/stats';
import { SearchPage } from './pages/search';
import { BookmarksPage } from './pages/bookmarks';
import { SettingsPage } from './pages/settings';

export interface Ctx { content: Content; store: UserStore; sync: SyncEngine; version: number; ov: Overview; now: number; toast: (m: string) => void }
const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppCtx)!;

/* ── 해시 라우터 ── */
export interface Route { path: string; parts: string[]; q: URLSearchParams }
const parse = (): Route => {
  const h = location.hash.replace(/^#/, '') || '/';
  const [p, qs] = h.split('?');
  return { path: p, parts: p.split('/').filter(Boolean).map(decodeURIComponent), q: new URLSearchParams(qs ?? '') };
};
export const go = (h: string) => { location.hash = h; };
/** 문제 풀이처럼 나가기 전에 확인이 필요한 화면이 등록한다(false 를 돌려주면 이동 취소) */
let leaveGuard: (() => boolean) | null = null;
export const setLeaveGuard = (g: (() => boolean) | null) => { leaveGuard = g; };

function useRoute(): Route {
  const [r, setR] = useState(parse);
  useEffect(() => {
    let last = location.hash;
    const on = () => {
      if (leaveGuard && !leaveGuard()) { history.replaceState(null, '', last); return; }
      leaveGuard = null;
      last = location.hash;
      setR(parse());
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return r;
}

const NAV = [
  { h: '#/', k: '', ico: '⌂', label: '홈' },
  { h: '#/subjects', k: 'subjects', ico: '☰', label: '과목' },
  { h: '#/wrong', k: 'wrong', ico: '✎', label: '오답노트' },
  { h: '#/stats', k: 'stats', ico: '▦', label: '학습 통계' },
  { h: '#/bookmarks', k: 'bookmarks', ico: '★', label: '북마크' },
  { h: '#/search', k: 'search', ico: '⌕', label: '개념 검색' },
  { h: '#/settings', k: 'settings', ico: '⚙', label: '설정 · 동기화' },
];

export function App({ content, store, sync }: { content: Content; store: UserStore; sync: SyncEngine }) {
  const [version, setVersion] = useState(store.version);
  const [status, setStatus] = useState<SyncStatus>(sync.status);
  const [toastMsg, setToast] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => store.subscribe(() => setVersion(store.version)), [store]);
  useEffect(() => sync.onStatus(setStatus), [sync]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = store.prefs.theme.toLowerCase();
    document.documentElement.style.setProperty('--fs', String(store.prefs.fontScale));
  }, [version]);
  const ov = useMemo(() => overview(content, store, now), [version, now]);
  const route = useRoute();
  const toast = (m: string) => { setToast(m); setTimeout(() => setToast(null), 2600); };
  const ctx: Ctx = { content, store, sync, version, ov, now, toast };
  const key = route.parts[0] ?? '';

  let page;
  switch (key) {
    case '': page = <HomePage />; break;
    case 'subjects': page = <SubjectsPage />; break;
    case 'subject': page = <SubjectPage id={route.parts[1]} />; break;
    case 'exam': page = <ExamSubjectPage id={route.parts[1]} />; break;
    case 'concept': page = <ConceptPage id={route.parts[1]} />; break;
    case 'setup': page = <SetupPage />; break;
    case 'quiz': page = <QuizPage key={location.hash} q={route.q} />; break;
    case 'wrong': page = <WrongPage />; break;
    case 'stats': page = <StatsPage />; break;
    case 'search': page = <SearchPage initial={route.q.get('q') ?? ''} />; break;
    case 'bookmarks': page = <BookmarksPage />; break;
    case 'settings': page = <SettingsPage />; break;
    default: page = <div class="page"><p class="empty">페이지를 찾을 수 없습니다. <a href="#/">홈으로</a></p></div>;
  }

  return (
    <AppCtx.Provider value={ctx}>
      <div class="shell">
        <aside class="side">
          <a class="logo" href="#/">CPA Concept Lab <b>PC</b></a>
          <nav class="nav" aria-label="주요 메뉴">
            {NAV.map((n) => (
              <a href={n.h} aria-current={(n.k === key || (n.k === 'subjects' && ['subject', 'concept', 'exam'].includes(key))) ? 'page' : undefined}>
                <span class="ico" aria-hidden="true">{n.ico}</span>{n.label}
                {n.k === 'wrong' && ov.unresolvedWrong > 0 && <span class="badge">{ov.unresolvedWrong}</span>}
              </a>
            ))}
          </nav>
          <div class="sync" title={status.detail ?? ''}>
            <span class={`dot ${status.state === 'synced' ? 'on' : status.state === 'error' ? 'err' : ''}`} />
            {status.label}
          </div>
        </aside>
        <div class="main">{page}</div>
      </div>
      {toastMsg && <div class="toast" role="status">{toastMsg}</div>}
    </AppCtx.Provider>
  );
}

export function TopBar({ title, back }: { title: string; back?: boolean }) {
  const [q, setQ] = useState('');
  return (
    <div class="topbar">
      {back && <button class="back" onClick={() => history.back()} aria-label="뒤로">‹ 뒤로</button>}
      <h1>{title}</h1>
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) go(`#/search?q=${encodeURIComponent(q.trim())}`); }}>
        <input class="topsearch" type="search" placeholder="개념 검색 (초성 가능: ㄱㅁㅅㅅ)" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} aria-label="개념 검색" />
      </form>
    </div>
  );
}

export const pct = (v: number | null | undefined, d = 0) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`);
export const Bar = ({ v, ok }: { v: number; ok?: boolean }) => <div class={`bar${ok ? ' ok' : ''}`}><i style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%` }} /></div>;

export function Modal({ title, children, onClose }: { title: string; children: preact.ComponentChildren; onClose: () => void }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  return (
    <div class="modal-bg" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="modal" role="dialog" aria-modal="true" aria-label={title}><h3>{title}</h3>{children}</div>
    </div>
  );
}
