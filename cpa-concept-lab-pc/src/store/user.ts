// 사용자 학습기록 저장소(앱 StudyRepository 대응). 레코드는 동기화 형식 그대로 들고 있고,
// 바뀐 레코드는 'dirty'로 표시해 동기화 엔진이 보낸다.
import { computeMastery, parseIntervals, schedule } from '../domain/scheduler';
import type { Content } from '../domain/content';
import type { CP, Kind, Mode, QP, Question, SD, ST, WN } from '../domain/types';
import { mergeCP, mergeQP, mergeSD, mergeST, mergeWN, sameRecord } from '../sync/format';
import { clearStore, readAll, writeMany } from './idb';

/** 기기마다 다른(동기화하지 않는) 설정 */
export interface Prefs {
  theme: 'SYSTEM' | 'LIGHT' | 'DARK';
  fontScale: number;
  sessionSize: number;
  lastScope: string;
  lastMode: Mode;
  lastDifficulty: string;
  lastKind: string;
  recentSearches: string[];
  conceptTab: 'SUMMARY' | 'DETAIL';
  noticeAcknowledged: boolean;
}

/** 동기화 상태(기기별) */
export interface SyncState { deviceId: string; uid: string | null; seenReset: number; lastPull: number }

export const DEFAULT_PREFS: Prefs = {
  theme: 'SYSTEM', fontScale: 1, sessionSize: 10, lastScope: 'ALL', lastMode: 'BASIC', lastDifficulty: 'ALL', lastKind: 'ALL',
  recentSearches: [], conceptTab: 'SUMMARY', noticeAcknowledged: false,
};
export const DEFAULT_SETTINGS: ST = { t: 0, dg: 30, gu: false, ri: '1,3,7,14,30,60', rp: 'STANDARD', ex: '' };

const DAY = 86_400_000;
export const epochDay = (ms: number) => {
  const d = new Date(ms);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
};
export const dayStart = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

const uuid = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

export class UserStore {
  qp = new Map<string, QP>();
  cp = new Map<string, CP>();
  wn = new Map<string, WN>();
  sd = new Map<string, SD>();
  settings: ST = { ...DEFAULT_SETTINGS };
  prefs: Prefs = { ...DEFAULT_PREFS };
  sync: SyncState = { deviceId: '', uid: null, seenReset: 0, lastPull: 0 };
  /** 아직 보내지 않은 레코드 'kind:key' */
  dirty = new Set<string>();
  /** 화면 갱신용 버전 */
  version = 0;
  private listeners = new Set<() => void>();
  private pending = new Map<string, unknown>();
  private pendingKv = new Map<string, unknown>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  /** 레코드가 바뀌면(로컬 변경) 동기화 엔진에 알린다 */
  onLocalChange: (() => void) | null = null;

  subscribe(f: () => void) { this.listeners.add(f); return () => this.listeners.delete(f); }
  private emit() { this.version++; this.listeners.forEach((f) => f()); }

  async load() {
    for (const [k, v] of await readAll('rec')) {
      const i = k.indexOf(':');
      const kind = k.slice(0, i) as Kind;
      const key = k.slice(i + 1);
      if (kind === 'qp') this.qp.set(key, v as QP);
      else if (kind === 'cp') this.cp.set(key, v as CP);
      else if (kind === 'wn') this.wn.set(key, v as WN);
      else if (kind === 'sd') this.sd.set(key, v as SD);
      else if (kind === 'st') this.settings = { ...DEFAULT_SETTINGS, ...(v as ST) };
    }
    const kv = new Map(await readAll('kv'));
    this.prefs = { ...DEFAULT_PREFS, ...((kv.get('prefs') as Partial<Prefs>) ?? {}) };
    this.sync = { deviceId: '', uid: null, seenReset: 0, lastPull: 0, ...((kv.get('sync') as Partial<SyncState>) ?? {}) };
    this.dirty = new Set((kv.get('dirty') as string[]) ?? []);
    if (!this.sync.deviceId) { this.sync.deviceId = uuid(); this.saveKv('sync', this.sync); }
    this.emit();
  }

  /* ── 저장(모아서 한 번에) ── */
  private put(kind: Kind, key: string, rec: unknown, markDirty: boolean) {
    this.pending.set(`${kind}:${key}`, rec);
    if (markDirty) { this.dirty.add(`${kind}:${key}`); this.pendingKv.set('dirty', [...this.dirty]); }
    this.scheduleFlush();
  }
  saveKv(k: string, v: unknown) { this.pendingKv.set(k, v); this.scheduleFlush(); }
  private scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => { this.flushTimer = null; void this.flush(); }, 50);
  }
  async flush() {
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = null; }
    const rec = [...this.pending.entries()]; this.pending.clear();
    const kv = [...this.pendingKv.entries()]; this.pendingKv.clear();
    await writeMany('rec', rec);
    await writeMany('kv', kv);
  }

  private local(kind: Kind, key: string, rec: unknown) {
    this.put(kind, key, rec, true);
    this.emit();
    this.onLocalChange?.();
  }

  /* ── 학습 동작 ── */

  /** 답안 제출 결과 저장(앱 recordAnswer 와 같은 순서·규칙) */
  recordAnswer(q: Question, mode: Mode, userAnswer: string, isCorrect: boolean, responseMs: number, now: number, content: Content) {
    const k = `${q.id}|${mode}`;
    const prev = this.qp.get(k);
    const out = schedule(prev, isCorrect, responseMs, now, parseIntervals(this.settings.ri));
    const p: QP = {
      t: now, fa: prev?.fa ?? now, ta: (prev?.ta ?? 0) + 1, ca: (prev?.ca ?? 0) + (isCorrect ? 1 : 0), wa: (prev?.wa ?? 0) + (isCorrect ? 0 : 1),
      sk: isCorrect ? (prev?.sk ?? 0) + 1 : 0, lc: isCorrect, rm: (prev?.rm ?? 0) + responseMs, sg: out.stage, nr: out.nextReviewAt, m: out.mastery,
    };
    this.qp.set(k, p);
    this.put('qp', k, p, true);

    const old = this.wn.get(k);
    let note: WN | undefined = old;
    if (!isCorrect) {
      note = { t: now, ua: userAnswer.slice(0, 200), wc: (old?.wc ?? 0) + 1, fw: old?.fw ?? now, lw: now, rs: false, ra: null };
    } else if (old && !old.rs) {
      note = { ...old, rs: true, ra: now, t: Math.max(old.lw, now) };
    }
    if (note && note !== old) { this.wn.set(k, note); this.put('wn', k, note, true); }

    for (const cid of new Set(q.conceptIds)) {
      const cp = this.cp.get(cid) ?? emptyCP();
      const qids = (content.byPrimary.get(cid) ?? []).map((x) => x.id);
      const level = computeMastery(qids, this.qp, cp.vc > 0, now);
      const nrs = qids.flatMap((id) => (['BASIC', 'ADVANCED'] as Mode[]).map((m) => this.qp.get(`${id}|${m}`)?.nr)).filter((x): x is number => x != null);
      const basic = mode === 'BASIC';
      const next: CP = {
        ...cp, fs: cp.fs ?? now, ls: now,
        bac: cp.bac + (basic ? 1 : 0), bcc: cp.bcc + (basic && isCorrect ? 1 : 0),
        aac: cp.aac + (basic ? 0 : 1), acc: cp.acc + (!basic && isCorrect ? 1 : 0),
        ml: level, nr: nrs.length ? Math.min(...nrs) : null,
      };
      next.t = Math.max(next.ls ?? 0, next.et);
      this.cp.set(cid, next);
      this.put('cp', cid, next, true);
    }

    const dk = `${epochDay(now)}|${this.sync.deviceId}`;
    const sd = this.sd.get(dk);
    const nsd: SD = { t: now, s: (sd?.s ?? 0) + 1, c: (sd?.c ?? 0) + (isCorrect ? 1 : 0), ms: (sd?.ms ?? 0) + Math.min(responseMs, 600_000) };
    this.sd.set(dk, nsd);
    this.put('sd', dk, nsd, true);
    this.emit();
    this.onLocalChange?.();
  }

  markViewed(cid: string, now = Date.now()) {
    const cp = this.cp.get(cid) ?? emptyCP();
    const next: CP = { ...cp, vc: cp.vc + 1, fs: cp.fs ?? now, ls: now, ml: cp.ml === 'NOT_STARTED' ? 'STARTED' : cp.ml };
    next.t = Math.max(next.ls ?? 0, next.et);
    this.cp.set(cid, next);
    this.local('cp', cid, next);
  }

  toggleBookmark(cid: string, now = Date.now()) {
    const cp = this.cp.get(cid) ?? emptyCP();
    const next: CP = { ...cp, bm: !cp.bm, et: now };
    next.t = Math.max(next.ls ?? 0, next.et);
    this.cp.set(cid, next);
    this.local('cp', cid, next);
  }

  saveMemo(cid: string, memo: string, now = Date.now()) {
    const cp = this.cp.get(cid) ?? emptyCP();
    if (cp.me === memo.slice(0, 2000)) return;
    const next: CP = { ...cp, me: memo.slice(0, 2000), et: now };
    next.t = Math.max(next.ls ?? 0, next.et);
    this.cp.set(cid, next);
    this.local('cp', cid, next);
  }

  /** 오답노트 수동 해결/되돌리기 */
  setWrongResolved(key: string, resolved: boolean, now = Date.now()) {
    const w = this.wn.get(key);
    if (!w || w.rs === resolved) return;
    const next: WN = { ...w, rs: resolved, ra: resolved ? now : null, t: Math.max(w.t + 1, now) };
    this.wn.set(key, next);
    this.local('wn', key, next);
  }

  updateSettings(patch: Partial<Omit<ST, 't'>>, now = Date.now()) {
    this.settings = { ...this.settings, ...patch, t: now };
    this.local('st', 'settings', this.settings);
  }

  updatePrefs(patch: Partial<Prefs>) {
    this.prefs = { ...this.prefs, ...patch };
    this.saveKv('prefs', this.prefs);
    this.emit();
  }

  rememberSearch(q: string) {
    const t = q.trim();
    if (!t) return;
    this.updatePrefs({ recentSearches: [t, ...this.prefs.recentSearches.filter((x) => x !== t)].slice(0, 8) });
  }

  setSync(patch: Partial<SyncState>) { this.sync = { ...this.sync, ...patch }; this.saveKv('sync', this.sync); this.emit(); }

  /** 복습 주기 변경 후 예정 일정 다시 계산(지난 일정은 그대로) */
  rescheduleUpcoming(intervals: number[], now = Date.now()): number {
    let n = 0;
    for (const [k, p] of this.qp) {
      if (p.nr <= now) continue;
      const days = intervals[Math.min(Math.max(p.sg - 1, 0), intervals.length - 1)];
      const next = Math.max(now, p.t + days * DAY);
      const np = { ...p, nr: next };
      this.qp.set(k, np); this.put('qp', k, np, true); n++;
    }
    this.emit(); this.onLocalChange?.();
    return n;
  }

  /** 학습기록 삭제(콘텐츠·설정은 유지). 동기화는 엔진이 resetAt 으로 처리한다. */
  async clearLearning() {
    this.qp.clear(); this.cp.clear(); this.wn.clear(); this.sd.clear(); this.dirty.clear();
    this.pending.clear();
    await clearStore('rec');
    await writeMany('rec', [['st:settings', this.settings]]);
    this.saveKv('dirty', []);
    this.emit();
  }

  /* ── 동기화: 원격 레코드 병합 ── */
  applyRemote(kind: Kind, key: string, remote: unknown): boolean {
    let cur: unknown, merged: unknown;
    switch (kind) {
      case 'qp': cur = this.qp.get(key); merged = mergeQP(cur as QP | undefined, remote as QP); break;
      case 'cp': cur = this.cp.get(key); merged = mergeCP(cur as CP | undefined, normalizeCP(remote)); break;
      case 'wn': cur = this.wn.get(key); merged = mergeWN(cur as WN | undefined, remote as WN); break;
      case 'sd': cur = this.sd.get(key); merged = mergeSD(cur as SD | undefined, remote as SD); break;
      case 'st': cur = this.settings.t ? this.settings : undefined; merged = mergeST(cur as ST | undefined, { ...DEFAULT_SETTINGS, ...(remote as ST) }); break;
    }
    if (cur !== undefined && sameRecord(cur, merged)) return false;
    if (kind === 'qp') this.qp.set(key, merged as QP);
    else if (kind === 'cp') this.cp.set(key, merged as CP);
    else if (kind === 'wn') this.wn.set(key, merged as WN);
    else if (kind === 'sd') this.sd.set(key, merged as SD);
    else this.settings = merged as ST;
    // 병합 결과가 원격과 다르면(로컬이 더 최신·필드 병합) 다시 보내야 한다
    this.put(kind, key, merged, !sameRecord(merged, kind === 'cp' ? normalizeCP(remote) : remote));
    return true;
  }
  /** 원격 반영 후 한 번만 화면 갱신 */
  notify() { this.emit(); }

  get(kind: Kind, key: string): unknown {
    switch (kind) {
      case 'qp': return this.qp.get(key);
      case 'cp': return this.cp.get(key);
      case 'wn': return this.wn.get(key);
      case 'sd': return this.sd.get(key);
      case 'st': return this.settings;
    }
  }
  allKeys(): string[] {
    return [
      ...[...this.qp.keys()].map((k) => 'qp:' + k), ...[...this.cp.keys()].map((k) => 'cp:' + k),
      ...[...this.wn.keys()].map((k) => 'wn:' + k), ...[...this.sd.keys()].map((k) => 'sd:' + k),
      ...(this.settings.t ? ['st:settings'] : []),
    ];
  }
  markAllDirty() { for (const k of this.allKeys()) this.dirty.add(k); this.saveKv('dirty', [...this.dirty]); }
  clearDirty(keys: string[]) { keys.forEach((k) => this.dirty.delete(k)); this.saveKv('dirty', [...this.dirty]); }

  /* ── 파생 값 ── */
  /** 하루 합계(모든 기기 합산) */
  studyDays(): Map<number, { s: number; c: number; ms: number }> {
    const m = new Map<number, { s: number; c: number; ms: number }>();
    for (const [k, v] of this.sd) {
      const day = Number(k.split('|')[0]);
      const e = m.get(day) ?? { s: 0, c: 0, ms: 0 };
      e.s += v.s; e.c += v.c; e.ms += v.ms;
      m.set(day, e);
    }
    return m;
  }
}

export const emptyCP = (): CP => ({ t: 0, fs: null, ls: null, vc: 0, bac: 0, bcc: 0, aac: 0, acc: 0, ml: 'NOT_STARTED', nr: null, bm: false, me: '', et: 0 });
const normalizeCP = (r: unknown): CP => ({ ...emptyCP(), ...(r as Partial<CP>) });
