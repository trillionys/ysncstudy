// 간격 반복 복습 스케줄러·개념 숙달 단계 — 앱 ReviewScheduler.kt · MasteryCalculator.kt 와 같은 규칙.
import type { MasteryLevel, QP } from './types';

const DAY = 86_400_000;
export const DEFAULT_INTERVALS = [1, 3, 7, 14, 30, 60];
export const PRESETS = {
  FOCUS: { label: '집중 복습', description: '빠르게 반복하여 암기하고 싶을 때', intervals: [1, 2, 4, 7, 14, 30] },
  STANDARD: { label: '표준 복습', description: '일반적인 장기기억 학습', intervals: [1, 3, 7, 14, 30, 60] },
  RELAXED: { label: '여유 복습', description: '복습 횟수를 줄이고 긴 간격으로', intervals: [2, 5, 10, 21, 45, 90] },
} as const;

export function parseIntervals(text: string | undefined): number[] {
  const v = (text ?? '').split(/[,\s→]+/).map((x) => parseInt(x, 10)).filter((n) => Number.isFinite(n) && n >= 1 && n <= 3650);
  return v.length ? v : [1, 3, 7, 14, 30];
}

export interface Outcome { stage: number; nextReviewAt: number; mastery: number }

export function schedule(prev: QP | undefined, isCorrect: boolean, responseMs: number, now: number, intervalsIn: number[], slowMs = 60_000): Outcome {
  const intervals = intervalsIn.filter((d) => d > 0).length ? intervalsIn.filter((d) => d > 0) : [1, 3, 7, 14, 30];
  const prevStage = prev?.sg ?? 0;
  const total = (prev?.ta ?? 0) + 1;
  const correct = (prev?.ca ?? 0) + (isCorrect ? 1 : 0);
  const accuracy = correct / total;
  const stage = !isCorrect ? 0 : responseMs > slowMs && prevStage > 0 ? prevStage : Math.min(prevStage + 1, intervals.length);
  const days = !isCorrect ? intervals[0] : intervals[Math.min(Math.max(stage - 1, 0), intervals.length - 1)];
  const adjusted = isCorrect && total >= 3 && accuracy < 0.6 ? days * 0.7 : days;
  const mastery = Math.min(1, Math.max(0, 0.6 * accuracy + 0.4 * (stage / intervals.length)));
  return { stage, nextReviewAt: now + Math.trunc(adjusted * DAY), mastery };
}

export const MASTERY_ACCURACY = 0.7;
export const FULL_MASTERY_STAGE = 3;

export function computeMastery(qids: string[], qp: Map<string, QP>, viewed: boolean, now: number): MasteryLevel {
  if (!qids.length) return viewed ? 'STARTED' : 'NOT_STARTED';
  const basic = qids.map((id) => qp.get(`${id}|BASIC`)).filter((x): x is QP => !!x);
  const adv = qids.map((id) => qp.get(`${id}|ADVANCED`)).filter((x): x is QP => !!x);
  if (!basic.length && !adv.length) return viewed ? 'STARTED' : 'NOT_STARTED';
  const mastered = (rows: QP[]) => {
    if (rows.length < qids.length) return false;
    if (rows.some((r) => r.ca === 0 || !r.lc)) return false;
    const t = rows.reduce((a, r) => a + r.ta, 0);
    const c = rows.reduce((a, r) => a + r.ca, 0);
    return t > 0 && c / t >= MASTERY_ACCURACY;
  };
  const bm = mastered(basic);
  const am = mastered(adv);
  const all = [...basic, ...adv];
  const anyDue = all.some((r) => r.nr <= now);
  const anyLastWrong = all.some((r) => !r.lc);
  if (am && bm && !anyDue && adv.every((r) => r.sg >= FULL_MASTERY_STAGE)) return 'FULL_MASTERY';
  if (anyDue) return 'REVIEW_NEEDED';
  if ((bm || adv.length > 0) && anyLastWrong) return 'REVIEW_NEEDED';
  if (am) return 'ADVANCED_MASTERED';
  if (adv.length) return 'ADVANCED_PRACTICING';
  if (bm) return 'BASIC_MASTERED';
  return 'BASIC_PRACTICING';
}

export const previewOffsets = (intervals: number[]) => intervals.reduce<number[]>((acc, d) => [...acc, (acc.at(-1) ?? 0) + d], []);

export function validateIntervals(steps: (number | null)[]): string | null {
  if (!steps.length) return '복습 단계를 1개 이상 두세요.';
  if (steps.length > 12) return '복습 단계는 최대 12개입니다.';
  if (steps.some((s) => s == null || !Number.isFinite(s))) return '모든 단계에 일(day) 수를 숫자로 입력하세요.';
  if (steps.some((s) => s! < 1)) return '복습 간격은 1일 이상이어야 합니다.';
  if (steps.some((s) => s! > 3650)) return '복습 간격은 3650일 이하로 입력하세요.';
  for (let i = 1; i < steps.length; i++) if (steps[i]! <= steps[i - 1]!) return '각 단계는 이전 단계보다 길어야 합니다.';
  return null;
}
