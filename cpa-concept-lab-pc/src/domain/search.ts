// 통합 개념 검색(앱 ConceptSearch.kt 와 같은 점수 규칙)
import { choseongOf } from './grader';
import type { Concept } from './types';

const norm = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, '');
export const initials = (s: string) => [...norm(s)].map((c) => choseongOf(c) ?? c).join('');
export const isChosungQuery = (q: string) => { const t = norm(q); return !!t && [...t].some((c) => c >= 'ㄱ' && c <= 'ㅎ') && [...t].every((c) => (c >= 'ㄱ' && c <= 'ㅎ') || /\d/.test(c)); };

export interface Hit { concept: Concept; score: number }

export function search(pool: Concept[], query: string, limit = 80): Hit[] {
  const q = norm(query);
  if (!q) return [];
  const cho = isChosungQuery(query);
  const hits: Hit[] = [];
  for (const c of pool) {
    const name = norm(c.koreanName);
    let score: number | null = null;
    if (c.id.toLowerCase() === q || name === q) score = 0;
    else if (name.startsWith(q)) score = 1;
    else if (name.includes(q)) score = 2;
    else if (cho && initials(c.koreanName).includes(q)) score = 3;
    else if (q.length >= 2 && norm(c.englishName ?? '').includes(q)) score = 4;
    else if (q.length >= 2 && c.id.toLowerCase().startsWith(q)) score = 4;
    else if (q.length >= 2 && !cho && norm(c.definition).includes(q)) score = 5;
    if (score !== null) hits.push({ concept: c, score });
  }
  return hits.sort((a, b) => a.score - b.score || a.concept.koreanName.length - b.concept.koreanName.length || a.concept.sortOrder - b.concept.sortOrder).slice(0, limit);
}
