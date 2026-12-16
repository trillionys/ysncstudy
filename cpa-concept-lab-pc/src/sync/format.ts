// 동기화 형식(docs/SYNC.md): 조각 번호와 레코드 병합 규칙. 앱(Kotlin)과 반드시 같아야 한다.
import type { CP, Kind, QP, SD, ST, WN } from '../domain/types';

export const SHARDS: Record<Kind, number> = { qp: 32, cp: 8, wn: 8, sd: 1, st: 1 };
export const SCHEMA = 1;

/** FNV-1a 32bit(UTF-8) */
export function fnv1a(key: string): number {
  let h = 2166136261;
  for (const b of new TextEncoder().encode(key)) {
    h ^= b;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export const shardOf = (kind: Kind, key: string) => `${kind}${fnv1a(key) % SHARDS[kind]}`;

export function mergeQP(local: QP | undefined, remote: QP): QP {
  if (!local) return remote;
  if (remote.t !== local.t) return remote.t > local.t ? remote : local;
  return remote.ta > local.ta ? remote : local;
}

export function mergeWN(local: WN | undefined, remote: WN): WN {
  if (!local) return remote;
  if (remote.t !== local.t) return remote.t > local.t ? remote : local;
  return remote.wc > local.wc ? remote : local;
}

const minNullable = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : Math.min(a, b));
const maxNullable = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : Math.max(a, b));

/** 개념 진도: 필드별 병합(누적 수는 큰 값, 북마크·메모는 최근 편집 쪽, 숙달 단계는 최근 학습 쪽) */
export function mergeCP(local: CP | undefined, remote: CP): CP {
  if (!local) return remote;
  const studyNewer = (remote.ls ?? 0) > (local.ls ?? 0) ? remote : local;
  const editNewer = remote.et > local.et ? remote : local;
  const ls = maxNullable(local.ls, remote.ls);
  const et = Math.max(local.et, remote.et);
  return {
    fs: minNullable(local.fs, remote.fs),
    ls,
    vc: Math.max(local.vc, remote.vc),
    bac: Math.max(local.bac, remote.bac),
    bcc: Math.max(local.bcc, remote.bcc),
    aac: Math.max(local.aac, remote.aac),
    acc: Math.max(local.acc, remote.acc),
    ml: studyNewer.ml,
    nr: studyNewer.nr,
    bm: editNewer.bm,
    me: editNewer.me,
    et,
    t: Math.max(ls ?? 0, et),
  };
}

export function mergeSD(local: SD | undefined, remote: SD): SD {
  if (!local) return remote;
  return remote.t > local.t ? remote : local;
}

export function mergeST(local: ST | undefined, remote: ST): ST {
  if (!local) return remote;
  return remote.t > local.t ? remote : local;
}

/** 병합 결과가 로컬과 다른지(다르면 로컬에 반영) */
/** 키 순서와 무관한 값 비교(Firestore 는 맵 키를 정렬해 돌려준다) */
const stable = (v: unknown): string =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? '{' + Object.keys(v as object).sort().map((k) => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k])).join(',') + '}'
    : Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' : JSON.stringify(v ?? null);
export const sameRecord = (a: unknown, b: unknown) => stable(a) === stable(b);
