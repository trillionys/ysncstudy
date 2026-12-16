import { render } from 'preact';
import './ui/styles.css';
import { loadContent } from './domain/content';
import { UserStore } from './store/user';
import { SyncEngine } from './sync/engine';
import { App } from './ui/app';
import { useEmulators } from './sync/config';

async function boot() {
  const root = document.getElementById('app')!;
  try {
    const store = new UserStore();
    const [content] = await Promise.all([loadContent(), store.load()]);
    document.documentElement.dataset.theme = store.prefs.theme.toLowerCase();
    const sync = new SyncEngine(store);
    sync.init();
    if (useEmulators) Object.assign(window, { __cpa: { store, sync, content } }); // 에뮬레이터 테스트 전용
    root.innerHTML = '';
    render(<App content={content} store={store} sync={sync} />, root);
  } catch (e) {
    root.innerHTML = `<p class="boot">학습 콘텐츠를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.<br><small>${String(e)}</small></p>`;
  }
}
void boot();
