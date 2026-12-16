/**
 * 학습기록 동기화(users/{uid}) 보안 규칙 테스트 — 에뮬레이터 전용.
 *   npm run test:rules
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, where, type Firestore,
} from 'firebase/firestore';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-cpa-concept-lab',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
afterAll(async () => env?.cleanup());
beforeEach(async () => env.clearFirestore());

const fs = (x: unknown) => x as Firestore;
const alice = () => fs(env.authenticatedContext('alice').firestore());
const bob = () => fs(env.authenticatedContext('bob').firestore());
const guest = () => fs(env.unauthenticatedContext().firestore());

const meta = () => ({ schema: 1, resetAt: 0, updatedAt: serverTimestamp() });
const qp = { t: 1765000000000, fa: 1765000000000, ta: 1, ca: 1, wa: 0, sk: 1, la: 1765000000000, lc: true, rm: 5000, sg: 1, nr: 1765086400000, m: 0.3 };

describe('동기화 메타 문서', () => {
  it('본인은 만들고 읽을 수 있다', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users', 'alice'), meta()));
    await assertSucceeds(getDoc(doc(alice(), 'users', 'alice')));
  });
  it('남의 문서·비로그인은 막힌다', async () => {
    await assertFails(setDoc(doc(bob(), 'users', 'alice'), meta()));
    await assertFails(setDoc(doc(guest(), 'users', 'alice'), meta()));
    await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(fs(c.firestore()), 'users', 'alice'), { schema: 1, resetAt: 0, updatedAt: Timestamp.now() }); });
    await assertFails(getDoc(doc(bob(), 'users', 'alice')));
    await assertFails(getDocs(collection(alice(), 'users')));
  });
  it('정해진 필드·서버 시각만 허용', async () => {
    await assertFails(setDoc(doc(alice(), 'users', 'alice'), { ...meta(), email: 'x' }));
    await assertFails(setDoc(doc(alice(), 'users', 'alice'), { schema: 1, resetAt: 0, updatedAt: Timestamp.fromMillis(0) }));
    await assertFails(setDoc(doc(alice(), 'users', 'alice'), { schema: 1, resetAt: -5, updatedAt: serverTimestamp() }));
  });
});

describe('동기화 조각', () => {
  const put = (db: Firestore, uid: string, sid: string, r: Record<string, unknown>) =>
    setDoc(doc(db, 'users', uid, 'shards', sid), { u: serverTimestamp(), r }, { merge: true });

  it('본인은 조각을 쓰고(병합) 바뀐 조각만 조회할 수 있다', async () => {
    await assertSucceeds(put(alice(), 'alice', 'qp7', { 'IA099-Q01|BASIC': qp }));
    await assertSucceeds(put(alice(), 'alice', 'qp7', { 'IA099-Q02|BASIC': qp }));
    const snap = await getDoc(doc(alice(), 'users', 'alice', 'shards', 'qp7'));
    expect(Object.keys(snap.data()!.r).sort()).toEqual(['IA099-Q01|BASIC', 'IA099-Q02|BASIC']);
    await assertSucceeds(getDocs(query(collection(alice(), 'users', 'alice', 'shards'), where('u', '>', Timestamp.fromMillis(0)))));
    await assertSucceeds(deleteDoc(doc(alice(), 'users', 'alice', 'shards', 'qp7')));
  });
  it('정해진 조각 이름만 허용', async () => {
    for (const sid of ['cp0', 'cp7', 'wn3', 'sd0', 'st0', 'qp0', 'qp31']) await assertSucceeds(put(alice(), 'alice', sid, { k: qp }));
    for (const sid of ['qp32', 'cp8', 'xx0', 'sd1', 'qp', 'qp07']) await assertFails(put(alice(), 'alice', sid, { k: qp }));
  });
  it('남의 조각은 읽기·쓰기·삭제 불가', async () => {
    await assertSucceeds(put(alice(), 'alice', 'cp1', { IA099: { t: 1 } }));
    await assertFails(put(bob(), 'alice', 'cp1', { IA099: { t: 2 } }));
    await assertFails(getDoc(doc(bob(), 'users', 'alice', 'shards', 'cp1')));
    await assertFails(getDocs(collection(bob(), 'users', 'alice', 'shards')));
    await assertFails(deleteDoc(doc(bob(), 'users', 'alice', 'shards', 'cp1')));
    await assertFails(getDoc(doc(guest(), 'users', 'alice', 'shards', 'cp1')));
  });
  it('필드·서버 시각·크기 검사', async () => {
    await assertFails(setDoc(doc(alice(), 'users', 'alice', 'shards', 'cp1'), { u: Timestamp.fromMillis(1), r: {} }));
    await assertFails(setDoc(doc(alice(), 'users', 'alice', 'shards', 'cp1'), { u: serverTimestamp(), r: {}, extra: 1 }));
    await assertFails(setDoc(doc(alice(), 'users', 'alice', 'shards', 'cp1'), { u: serverTimestamp(), r: 'x' }));
    const big: Record<string, unknown> = {};
    for (let i = 0; i < 3001; i++) big['k' + i] = 1;
    await assertFails(setDoc(doc(alice(), 'users', 'alice', 'shards', 'cp1'), { u: serverTimestamp(), r: big }));
  });
});
