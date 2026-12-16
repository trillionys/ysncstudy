// 학습기록 동기화 엔진(PC 웹). 형식·흐름은 cpa-concept-lab/docs/SYNC.md.
import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator, getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signInWithRedirect, signOut, type Auth, type User,
} from 'firebase/auth';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, initializeFirestore, onSnapshot, query, serverTimestamp, setDoc,
  Timestamp, where, writeBatch, type Firestore, type Unsubscribe,
} from 'firebase/firestore';
import type { Kind } from '../domain/types';
import type { UserStore } from '../store/user';
import { firebaseConfig, useEmulators } from './config';
import { SCHEMA, sameRecord, shardOf } from './format';

export type SyncState = 'off' | 'connecting' | 'syncing' | 'synced' | 'offline' | 'error';
export interface SyncStatus { state: SyncState; label: string; detail?: string; user?: { name: string; email: string; photo?: string }; lastSyncedAt?: number }

const KINDS: Kind[] = ['qp', 'cp', 'wn', 'sd', 'st'];
const PUSH_DELAY = 2500;

export class SyncEngine {
  status: SyncStatus = { state: 'off', label: '동기화 꺼짐 · 로그인 안 함' };
  private listeners = new Set<(s: SyncStatus) => void>();
  private app?: FirebaseApp;
  private auth?: Auth;
  private db?: Firestore;
  private user: User | null = null;
  private unsubs: Unsubscribe[] = [];
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private pushing = false;

  constructor(private store: UserStore) {}

  onStatus(f: (s: SyncStatus) => void) { this.listeners.add(f); f(this.status); return () => { this.listeners.delete(f); }; }
  private set(s: Partial<SyncStatus>) { this.status = { ...this.status, ...s }; this.listeners.forEach((f) => f(this.status)); }

  get signedIn() { return !!this.user; }

  init() {
    try {
      this.app = initializeApp(firebaseConfig);
      this.auth = getAuth(this.app);
      this.auth.languageCode = 'ko';
      this.db = initializeFirestore(this.app, { ignoreUndefinedProperties: true });
      if (useEmulators) {
        connectAuthEmulator(this.auth, 'http://127.0.0.1:9099', { disableWarnings: true });
        connectFirestoreEmulator(this.db, '127.0.0.1', 8080);
      }
    } catch (e) {
      this.set({ state: 'error', label: '동기화를 시작하지 못했습니다', detail: String(e) });
      return;
    }
    this.store.onLocalChange = () => this.schedulePush();
    addEventListener('online', () => { if (this.user) { this.set({ state: 'syncing', label: '다시 연결됨 · 보내는 중…' }); void this.push(); } });
    addEventListener('offline', () => { if (this.user) this.set({ state: 'offline', label: '오프라인 · 연결되면 보냅니다' }); });
    addEventListener('beforeunload', () => { void this.store.flush(); });
    onAuthStateChanged(this.auth, (u) => { void (u ? this.start(u) : this.stop()); });
  }

  async signIn() {
    if (!this.auth) return;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await signInWithPopup(this.auth, provider);
    } catch (e: unknown) {
      const code = (e as { code?: string }).code ?? '';
      if (code === 'auth/popup-blocked') await signInWithRedirect(this.auth, provider);
      else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        this.set({ state: 'error', label: '로그인하지 못했습니다', detail: code || String(e) });
        throw e;
      }
    }
  }

  /** 에뮬레이터 전용(자동 테스트): 가짜 Google 계정으로 로그인. 실제 Firebase 에서는 동작하지 않는다. */
  async signInForTest(sub: string, email: string) {
    if (!useEmulators || !this.auth) throw new Error('emulator only');
    await signInWithCredential(this.auth, GoogleAuthProvider.credential(JSON.stringify({ sub, email, email_verified: true, name: sub })));
  }

  async signOutUser() {
    if (!this.auth) return;
    await this.pushNow();
    await signOut(this.auth);
  }

  private async start(u: User) {
    this.user = u;
    this.set({ state: 'connecting', label: '동기화 연결 중…', user: { name: u.displayName ?? '', email: u.email ?? '', photo: u.photoURL ?? undefined } });
    try {
      const db = this.db!;
      // 다른 계정으로 로그인한 브라우저: 이전 계정의 기록이 섞이지 않게 이 기기 기록을 비운다(이전 계정 기록은 그 계정 클라우드에 남아 있음)
      const prev = this.store.sync.uid;
      if (prev && prev !== u.uid) {
        await this.store.clearLearning();
        this.store.setSync({ uid: u.uid, seenReset: 0, lastPull: 0 });
      }
      const firstOnThisDevice = this.store.sync.uid !== u.uid || this.store.sync.lastPull === 0;
      this.store.setSync({ uid: u.uid });
      const metaRef = doc(db, 'users', u.uid);
      const meta = await getDoc(metaRef);
      if (!meta.exists()) await setDoc(metaRef, { schema: SCHEMA, resetAt: 0, updatedAt: serverTimestamp() });
      else await this.checkReset(Number(meta.data().resetAt ?? 0));
      await this.pullOnce();
      if (firstOnThisDevice) this.store.markAllDirty();   // 처음 연결한 기기: 이 기기 기록도 클라우드에 합친다
      await this.push();
      this.listen();
    } catch (e) {
      this.set({ state: navigator.onLine ? 'error' : 'offline', label: navigator.onLine ? '동기화 오류 · 잠시 후 다시 시도합니다' : '오프라인 · 연결되면 보냅니다', detail: String(e) });
      setTimeout(() => { if (this.user === u) void this.start(u); }, 30_000);
    }
  }

  private async stop() {
    this.unsubs.forEach((f) => f()); this.unsubs = [];
    this.user = null;
    this.set({ state: 'off', label: '동기화 꺼짐 · 로그인 안 함', user: undefined });
  }

  private async checkReset(resetAt: number) {
    if (resetAt > this.store.sync.seenReset) {
      await this.store.clearLearning();
      this.store.setSync({ seenReset: resetAt, lastPull: 0 });
    }
  }

  private shardsRef() { return collection(this.db!, 'users', this.user!.uid, 'shards'); }

  private applyDocs(docs: { id: string; data: () => Record<string, unknown> }[]): number {
    let maxU = this.store.sync.lastPull;
    let changed = 0;
    for (const d of docs) {
      const data = d.data();
      const kind = d.id.replace(/\d+$/, '') as Kind;
      if (!KINDS.includes(kind)) continue;
      const u = data.u instanceof Timestamp ? data.u.toMillis() : 0;
      if (u > maxU) maxU = u;
      const r = (data.r ?? {}) as Record<string, unknown>;
      for (const [key, rec] of Object.entries(r)) if (this.store.applyRemote(kind, key, rec)) changed++;
    }
    if (maxU > this.store.sync.lastPull) this.store.setSync({ lastPull: maxU });
    if (changed) this.store.notify();
    return changed;
  }

  private async pullOnce() {
    this.set({ state: 'syncing', label: '가져오는 중…' });
    const q = this.store.sync.lastPull ? query(this.shardsRef(), where('u', '>', Timestamp.fromMillis(this.store.sync.lastPull))) : this.shardsRef();
    const snap = await getDocs(q);
    this.applyDocs(snap.docs);
  }

  /** 실시간: 다른 기기에서 바뀐 조각과 초기화(resetAt)를 받는다 */
  private listen() {
    this.unsubs.forEach((f) => f());
    const from = Timestamp.fromMillis(this.store.sync.lastPull);
    this.unsubs = [
      onSnapshot(query(this.shardsRef(), where('u', '>', from)), (snap) => {
        const docs = snap.docChanges().filter((c) => c.type !== 'removed' && !c.doc.metadata.hasPendingWrites).map((c) => c.doc);
        if (docs.length) this.applyDocs(docs);
        this.synced();
      }, (e) => this.set({ state: 'error', label: '동기화 오류', detail: String(e) })),
      onSnapshot(doc(this.db!, 'users', this.user!.uid), (s) => {
        if (s.exists() && !s.metadata.hasPendingWrites) void this.checkReset(Number(s.data().resetAt ?? 0)).then(() => this.store.notify());
      }),
    ];
  }

  private synced() {
    if (!this.user) return;
    if (!navigator.onLine) { this.set({ state: 'offline', label: '오프라인 · 연결되면 보냅니다' }); return; }
    const t = Date.now();
    const hh = new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    this.set({ state: 'synced', label: this.store.dirty.size ? '보낼 기록 대기 중…' : `동기화됨 · ${hh}`, lastSyncedAt: t });
  }

  schedulePush() {
    if (!this.user) return;
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => { this.pushTimer = null; void this.push(); }, PUSH_DELAY);
  }

  async pushNow() { if (this.pushTimer) { clearTimeout(this.pushTimer); this.pushTimer = null; } await this.push(); }
  async syncNow() { if (!this.user) return; await this.pullOnce(); await this.push(); }

  /** 바뀐 레코드를 조각별로 묶어 merge 쓰기(한 번의 batch) */
  private async push() {
    if (!this.user || !this.db || this.pushing) return;
    const keys = [...this.store.dirty];
    if (!keys.length) { this.synced(); return; }
    this.pushing = true;
    this.set({ state: 'syncing', label: `보내는 중… (${keys.length}건)` });
    try {
      const byShard = new Map<string, Record<string, unknown>>();
      const sent = new Map<string, unknown>();
      for (const k of keys) {
        const i = k.indexOf(':');
        const kind = k.slice(0, i) as Kind;
        const key = k.slice(i + 1);
        const rec = this.store.get(kind, key);
        if (rec === undefined) continue;
        const sid = shardOf(kind, key);
        const m = byShard.get(sid) ?? {};
        m[key] = rec;
        byShard.set(sid, m);
        sent.set(k, rec);
      }
      const entries = [...byShard.entries()];
      for (let i = 0; i < entries.length; i += 400) {
        const batch = writeBatch(this.db);
        for (const [sid, r] of entries.slice(i, i + 400)) batch.set(doc(this.shardsRef(), sid), { u: serverTimestamp(), r }, { merge: true });
        await batch.commit();
      }
      // 보내는 동안 다시 바뀐 레코드는 dirty 로 남긴다
      this.store.clearDirty([...sent.keys()].filter((k) => {
        const i = k.indexOf(':');
        return sameRecord(this.store.get(k.slice(0, i) as Kind, k.slice(i + 1)), sent.get(k));
      }));
      this.synced();
    } catch (e) {
      this.set({ state: navigator.onLine ? 'error' : 'offline', label: navigator.onLine ? '보내지 못했습니다 · 다시 시도합니다' : '오프라인 · 연결되면 보냅니다', detail: String(e) });
      setTimeout(() => this.schedulePush(), 20_000);
    } finally {
      this.pushing = false;
      if (this.store.dirty.size && this.status.state === 'synced') this.schedulePush();
    }
  }

  /** 학습기록 삭제: 로그인 중이면 모든 기기에서 지워지도록 클라우드 조각 삭제 + resetAt 갱신 */
  async clearEverywhere() {
    const now = Date.now();
    await this.store.clearLearning();
    if (!this.user || !this.db) return;
    const shards = await getDocs(this.shardsRef());
    for (let i = 0; i < shards.docs.length; i += 400) {
      const b = writeBatch(this.db);
      shards.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
      await b.commit();
    }
    await setDoc(doc(this.db, 'users', this.user.uid), { schema: SCHEMA, resetAt: now, updatedAt: serverTimestamp() });
    this.store.setSync({ seenReset: now, lastPull: 0 });
    this.listen();
  }

  /** 클라우드의 내 동기화 데이터 전부 삭제 후 로그아웃(이 기기 기록은 남음) */
  async deleteCloudData() {
    if (!this.user || !this.db) return;
    const shards = await getDocs(this.shardsRef());
    await Promise.all(shards.docs.map((d) => deleteDoc(d.ref)));
    await deleteDoc(doc(this.db, 'users', this.user.uid));
    this.store.setSync({ uid: null, lastPull: 0, seenReset: 0 });
    await signOut(this.auth!);
  }
}
