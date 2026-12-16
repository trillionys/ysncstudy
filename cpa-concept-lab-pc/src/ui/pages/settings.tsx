import { useEffect, useState } from 'preact/hooks';
import { Modal, TopBar, useApp } from '../app';
import { parseIntervals, PRESETS, previewOffsets, validateIntervals } from '../../domain/scheduler';
import { daysLeft, ddayLabel, parseExamDate } from '../../domain/stats';
import type { SyncStatus } from '../../sync/engine';
import type { Prefs } from '../../store/user';

/** 안내 웹사이트(개인정보처리방침·고객지원) 주소 — 배포 시 VITE_SUPPORT_SITE 로 지정 */
const SITE = ((import.meta.env.VITE_SUPPORT_SITE as string | undefined) ?? '').replace(/\/$/, '');

export function SettingsPage() {
  const { store, sync, toast, content } = useApp();
  const [status, setStatus] = useState<SyncStatus>(sync.status);
  useEffect(() => sync.onStatus(setStatus), []);
  const [confirm, setConfirm] = useState<null | 'clear' | 'cloud'>(null);
  const [busy, setBusy] = useState(false);
  const s = store.settings;
  const p = store.prefs;
  const signedIn = !!status.user;

  const run = async (f: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await f(); toast(ok); } catch (e) { toast('실패했습니다: ' + String(e).slice(0, 80)); } finally { setBusy(false); setConfirm(null); }
  };

  return (
    <>
      <TopBar title="설정" />
      <div class="page narrow stack">
        <section class="card">
          <h2>기기 간 동기화</h2>
          {signedIn ? (
            <>
              <div class="row">
                {status.user!.photo && <img src={status.user!.photo} alt="" width={36} height={36} style={{ borderRadius: '50%' }} referrerpolicy="no-referrer" />}
                <div class="spacer"><b>{status.user!.name || 'Google 계정'}</b><div class="small muted">{status.user!.email}</div></div>
                <button class="btn" disabled={busy} onClick={() => run(() => sync.syncNow(), '동기화했습니다')}>지금 동기화</button>
                <button class="btn" onClick={() => run(() => sync.signOutUser(), '로그아웃했습니다. 이 기기의 기록은 남아 있습니다.')}>로그아웃</button>
              </div>
              <p class="small" style={{ marginTop: 10 }}>
                <span class={`pill ${status.state === 'synced' ? 'ok' : status.state === 'error' ? 'bad' : ''}`}>{status.label}</span>
                {status.state === 'error' && status.detail && <span class="small muted"> {status.detail.slice(0, 120)}</span>}
              </p>
              <p class="small muted">같은 Google 계정으로 로그인한 휴대폰 앱·다른 PC와 풀이 기록, 오답노트, 복습 일정, 북마크·메모, 학습 설정이 자동으로 합쳐집니다.</p>
              <button class="btn small danger" onClick={() => setConfirm('cloud')}>클라우드 동기화 데이터 삭제</button>
            </>
          ) : (
            <>
              <p class="small">Google 계정으로 로그인하면 휴대폰 앱(1.2.0 이상)과 학습 기록이 자동으로 연동됩니다. 로그인하지 않아도 이 브라우저에서 모든 기능을 쓸 수 있습니다.</p>
              <button class="btn primary" disabled={busy || status.state === 'connecting'} onClick={() => run(() => sync.signIn(), '로그인했습니다')}>Google로 로그인</button>
              {status.state === 'error' && <p class="small" style={{ color: 'var(--bad)' }}>{status.label}{status.detail ? ` (${status.detail.slice(0, 100)})` : ''}</p>}
              <p class="small muted" style={{ marginTop: 10 }}>
                처음 로그인하면 이 브라우저의 기록이 계정에 올라가고, 계정에 있던 기록과 합쳐집니다. 다른 계정으로 바꿔 로그인하면 이 브라우저의 기록은 지워지고 새 계정의 기록을 받습니다.
              </p>
            </>
          )}
        </section>

        <section class="card">
          <h2>시험일</h2>
          <div class="row">
            <input type="date" value={s.ex} onChange={(e) => { const v = (e.target as HTMLInputElement).value; store.updateSettings({ ex: parseExamDate(v) ?? '' }); }} aria-label="시험일" />
            {parseExamDate(s.ex) && <span class="pill brand">{ddayLabel(daysLeft(s.ex))}</span>}
            {s.ex && <button class="btn small" onClick={() => store.updateSettings({ ex: '' })}>지우기</button>}
          </div>
          <p class="small muted">공인회계사 1차 시험 일정은 금융감독원 공고로 확인하세요.</p>
        </section>

        <section class="card">
          <h2>오늘의 목표</h2>
          <div class="row">
            {[10, 20, 30, 50, 80].map((n) => <button class="chip" aria-pressed={!s.gu && s.dg === n} onClick={() => store.updateSettings({ dg: n, gu: false })}>{n}문제</button>)}
            <input type="number" min={1} max={500} value={s.dg} style={{ width: 90 }} aria-label="직접 입력"
              onChange={(e) => { const n = Math.round(Number((e.target as HTMLInputElement).value)); if (n >= 1 && n <= 500) store.updateSettings({ dg: n, gu: false }); }} />
            <button class="chip" aria-pressed={s.gu} onClick={() => store.updateSettings({ gu: !s.gu })}>목표 없이 자유 학습</button>
          </div>
          <div class="row" style={{ marginTop: 12 }}>
            <span class="small">한 번에 풀 문제 수</span>
            {[5, 10, 20, 30].map((n) => <button class="chip" aria-pressed={p.sessionSize === n} onClick={() => store.updatePrefs({ sessionSize: n })}>{n}</button>)}
          </div>
        </section>

        <ReviewSettings />

        <section class="card">
          <h2>화면</h2>
          <div class="row">
            <span class="small" style={{ width: 70 }}>테마</span>
            {([['SYSTEM', '시스템'], ['LIGHT', '밝게'], ['DARK', '어둡게']] as [Prefs['theme'], string][]).map(([v, l]) =>
              <button class="chip" aria-pressed={p.theme === v} onClick={() => store.updatePrefs({ theme: v })}>{l}</button>)}
          </div>
          <div class="row" style={{ marginTop: 10 }}>
            <span class="small" style={{ width: 70 }}>글자 크기</span>
            {[0.9, 1, 1.1, 1.2, 1.35].map((v) => <button class="chip" aria-pressed={p.fontScale === v} onClick={() => store.updatePrefs({ fontScale: v })}>{Math.round(v * 100)}%</button>)}
          </div>
        </section>

        <section class="card">
          <h2>데이터</h2>
          <p class="small">콘텐츠 v{content.contentVersion} · 개념 {content.concepts.length.toLocaleString()}개 · 문항 {content.questions.length.toLocaleString()}개</p>
          <p class="small muted">학습 기록은 이 브라우저(IndexedDB)에 저장되며, 로그인한 경우에만 Google 계정의 클라우드(Firebase)에 동기화됩니다. 브라우저 데이터를 지우면 로그인하지 않은 기록은 사라집니다.</p>
          <div class="row">
            <button class="btn danger" onClick={() => setConfirm('clear')}>학습 기록 전체 삭제</button>
            {SITE && <a class="btn" href={`${SITE}/privacy`} target="_blank" rel="noopener">개인정보처리방침</a>}
            {SITE && <a class="btn" href={`${SITE}/support`} target="_blank" rel="noopener">문의·오류 신고</a>}
          </div>
          <p class="small muted" style={{ marginTop: 10 }}>이 서비스는 학습 보조 도구이며 공식 기준서·법령·출제기관 자료를 대신하지 않습니다. 최신 기준과 법령은 공식 자료로 확인하세요.</p>
        </section>
      </div>

      {confirm === 'clear' && (
        <Modal title="학습 기록을 모두 지울까요?" onClose={() => setConfirm(null)}>
          <p>풀이 기록, 오답노트, 복습 일정, 북마크·메모가 삭제됩니다. 되돌릴 수 없습니다.</p>
          {signedIn && <p><b>로그인 중이므로 같은 계정의 휴대폰·다른 PC에서도 함께 지워집니다.</b></p>}
          <div class="row"><span class="spacer" /><button class="btn" onClick={() => setConfirm(null)}>취소</button>
            <button class="btn primary" disabled={busy} onClick={() => run(() => sync.clearEverywhere(), '학습 기록을 삭제했습니다')}>삭제</button></div>
        </Modal>
      )}
      {confirm === 'cloud' && (
        <Modal title="클라우드 동기화 데이터를 삭제할까요?" onClose={() => setConfirm(null)}>
          <p>계정에 저장된 동기화 데이터를 서버에서 지우고 로그아웃합니다. 이 브라우저와 각 기기에 저장된 기록은 남지만, 다시 로그인하면 그 기기의 기록이 다시 올라갑니다.</p>
          <div class="row"><span class="spacer" /><button class="btn" onClick={() => setConfirm(null)}>취소</button>
            <button class="btn primary" disabled={busy} onClick={() => run(() => sync.deleteCloudData(), '클라우드 데이터를 삭제했습니다')}>삭제</button></div>
        </Modal>
      )}
    </>
  );
}

function ReviewSettings() {
  const { store, toast } = useApp();
  const s = store.settings;
  const [custom, setCustom] = useState<(number | null)[]>(parseIntervals(s.ri));
  useEffect(() => setCustom(parseIntervals(s.ri)), [s.ri]);
  const err = validateIntervals(custom);

  const apply = (rp: string, intervals: number[]) => {
    store.updateSettings({ rp, ri: intervals.join(',') });
    const n = store.rescheduleUpcoming(intervals);
    toast(`복습 주기를 바꿨습니다${n ? ` · 예정된 복습 ${n}건 재계산` : ''}`);
  };

  return (
    <section class="card">
      <h2>복습 주기</h2>
      <div class="grid g3">
        {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => (
          <button class="tile" style={{ textAlign: 'left', cursor: 'pointer', border: s.rp === k ? '2px solid var(--brand)' : undefined }} onClick={() => apply(k, [...PRESETS[k].intervals])}>
            <div class="k">{PRESETS[k].label}</div>
            <div class="small">{PRESETS[k].intervals.join(' → ')}일</div>
            <div class="s">{PRESETS[k].description}</div>
          </button>
        ))}
      </div>
      <details style={{ marginTop: 12 }} open={s.rp === 'CUSTOM'}>
        <summary class="small">직접 설정{s.rp === 'CUSTOM' ? ' (사용 중)' : ''}</summary>
        <div class="row" style={{ marginTop: 8 }}>
          {custom.map((v, i) => (
            <input type="number" min={1} max={365} value={v ?? ''} style={{ width: 70 }} aria-label={`${i + 1}단계(일)`}
              onInput={(e) => { const t = (e.target as HTMLInputElement).value; const n = t === '' ? null : Math.round(Number(t)); setCustom(custom.map((x, j) => (j === i ? n : x))); }} />
          ))}
          {custom.length < 8 && <button class="btn small" onClick={() => setCustom([...custom, (custom.at(-1) ?? 30) * 2])}>+ 단계</button>}
          {custom.length > 2 && <button class="btn small" onClick={() => setCustom(custom.slice(0, -1))}>− 단계</button>}
          <button class="btn small primary" disabled={!!err} onClick={() => apply('CUSTOM', custom as number[])}>적용</button>
        </div>
        <p class="small" style={{ color: err ? 'var(--bad)' : undefined }}>
          {err ?? `맞힐 때마다 ${previewOffsets(custom as number[]).map((d) => `${d}일`).join(' · ')} 뒤에 다시 출제됩니다. 틀리면 1단계로 돌아갑니다.`}
        </p>
      </details>
    </section>
  );
}
