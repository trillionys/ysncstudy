import { describe, expect, it } from 'vitest';
import { fnv1a, mergeCP, mergeQP, sameRecord, shardOf } from './format';
import type { CP, QP } from '../domain/types';

// docs/SYNC.md §6 테스트 벡터 — 앱 SyncFormatTest 와 같은 값
describe('동기화 조각 번호', () => {
  it('FNV-1a 테스트 벡터', () => {
    expect(fnv1a('')).toBe(2166136261);
    expect(fnv1a('a')).toBe(3826002220);
    expect(fnv1a('IA099-Q01|BASIC')).toBe(2846466072);
    expect(fnv1a('M001')).toBe(268388811);
    expect(fnv1a('LD045-Q01|ADVANCED')).toBe(3844529545);
    expect(fnv1a('20500|3f2a')).toBe(1523434814);
  });
  it('조각 이름', () => {
    expect(shardOf('qp', 'IA099-Q01|BASIC')).toBe('qp24');
    expect(shardOf('cp', 'M001')).toBe('cp3');
    expect(shardOf('qp', 'LD045-Q01|ADVANCED')).toBe('qp9');
    expect(shardOf('wn', 'LD045-Q01|ADVANCED')).toBe('wn1');
    expect(shardOf('sd', '20500|3f2a')).toBe('sd0');
  });
});

describe('병합 규칙', () => {
  const qp = (t: number, ta: number): QP => ({ t, fa: 1, ta, ca: 1, wa: ta - 1, sk: 1, lc: true, rm: 1, sg: 1, nr: 2, m: 0.5 });
  it('문항 진도는 나중 풀이가 이긴다', () => {
    expect(mergeQP(qp(10, 1), qp(20, 1)).t).toBe(20);
    expect(mergeQP(qp(30, 1), qp(20, 5)).t).toBe(30);
    expect(mergeQP(qp(20, 2), qp(20, 5)).ta).toBe(5);
  });
  it('개념 진도: 기기마다 따로 쌓은 기본·심화 정답이 사라지지 않는다', () => {
    const base: CP = { t: 0, fs: null, ls: null, vc: 0, bac: 0, bcc: 0, aac: 0, acc: 0, ml: 'NOT_STARTED', nr: null, bm: false, me: '', et: 0 };
    const phone: CP = { ...base, t: 100, fs: 50, ls: 100, vc: 2, bac: 1, bcc: 1, ml: 'BASIC_PRACTICING', nr: 500 };
    const pc: CP = { ...base, t: 300, fs: 80, ls: 200, vc: 1, aac: 1, acc: 1, ml: 'ADVANCED_PRACTICING', nr: 900, bm: true, me: '메모', et: 300 };
    const m = mergeCP(phone, pc);
    expect([m.vc, m.bcc, m.acc]).toEqual([2, 1, 1]);
    expect([m.fs, m.ls, m.ml, m.nr]).toEqual([50, 200, 'ADVANCED_PRACTICING', 900]);
    expect([m.bm, m.me, m.t]).toEqual([true, '메모', 300]);
    // 북마크 해제가 나중이면 해제가 이긴다
    const unmark = mergeCP(m, { ...m, bm: false, et: 400, t: 400 });
    expect(unmark.bm).toBe(false);
    // 교환법칙: 순서를 바꿔도 같다
    expect(mergeCP(pc, phone)).toEqual(m);
  });
});

it('sameRecord 는 키 순서를 무시한다(Firestore 정렬 키)', () => {
  expect(sameRecord({ b: 1, a: { y: 2, x: null } }, { a: { x: null, y: 2 }, b: 1 })).toBe(true);
  expect(sameRecord({ a: 1 }, { a: 2 })).toBe(false);
});
