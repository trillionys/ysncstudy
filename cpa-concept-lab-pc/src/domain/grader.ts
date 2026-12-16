// 빈칸·선택형·슬롯형 채점 — 앱 AnswerGrader.kt 와 같은 규칙.
// 허용: 공백·띄어쓰기, NFC/NFD, 영문 대소문자, 바깥 괄호·따옴표·끝 문장부호, 수치 쉼표·단위. 유사어·부분일치는 불허.

const COMMON_UNITS = ['억 원', '억원', '만원', '만 원', '원', '개월', '개', '년', '%', '퍼센트', '호'];
const PAIRS: [string, string][] = [['(', ')'], ['[', ']'], ['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’'], ['「', '」']];

export function normalize(input: string): string {
  let s = input.normalize('NFC').trim().replace(/ /g, ' ').replace(/\s+/g, ' ');
  let changed = true;
  while (changed && s.length >= 2) {
    changed = false;
    for (const [o, c] of PAIRS) {
      if (s.startsWith(o) && s.endsWith(c)) { s = s.slice(o.length, s.length - c.length).trim(); changed = true; }
    }
  }
  s = s.replace(/[.。!?,;:]+$/u, '');
  return s.toLowerCase().replace(/ /g, '');
}

/** 수치 파싱: 쉼표·공백·단위 제거. 숫자가 아니면 null. 소수는 문자열 비교로 정확히 다룬다. */
export function parseNumber(raw: string, unit?: string | null): string | null {
  let s = raw.normalize('NFC').trim().replace(/ /g, '');
  const units: string[] = [];
  if (unit && unit.trim()) {
    const u = unit.replace(/ /g, '');
    units.push(u);
    if (u.length > 1 && u.endsWith('원')) units.push(u.slice(0, -1));
  }
  units.push(...COMMON_UNITS.map((x) => x.replace(/ /g, '')));
  const sorted = [...new Set(units)].sort((a, b) => b.length - a.length);
  for (const u of sorted) if (u && s.endsWith(u)) { s = s.slice(0, -u.length); break; }
  s = s.replace(/,/g, '');
  if (!s || !/^[-+]?\d+(\.\d+)?$/.test(s)) return null;
  return canonicalNumber(s);
}

/** BigDecimal.compareTo 와 같은 비교를 위해 부호·앞자리 0·소수 끝 0을 정리한 표준 문자열 */
function canonicalNumber(s: string): string {
  let neg = false;
  if (s.startsWith('+')) s = s.slice(1);
  else if (s.startsWith('-')) { neg = true; s = s.slice(1); }
  let [int, frac = ''] = s.split('.');
  int = int.replace(/^0+(?=\d)/, '');
  frac = frac.replace(/0+$/, '');
  const body = frac ? `${int}.${frac}` : int;
  return neg && body !== '0' ? '-' + body : body;
}

export interface GradeResult { isCorrect: boolean; matched: string | null }

export function grade(userAnswer: string, blankAnswer: string, accepted: string[] = [], unit?: string | null): GradeResult {
  const user = normalize(userAnswer);
  if (!user) return { isCorrect: false, matched: null };
  for (const c of [...new Set([blankAnswer, ...accepted])]) if (normalize(c) === user) return { isCorrect: true, matched: c };
  const expected = parseNumber(blankAnswer, unit);
  if (expected !== null && /\d/.test(blankAnswer)) {
    const got = parseNumber(userAnswer, unit);
    if (got !== null && got === expected) return { isCorrect: true, matched: blankAnswer };
  }
  return { isCorrect: false, matched: null };
}

export const SLOT_ARROW = ' → ';
export const SLOT_SEP = ' / ';
export const encodeSlots = (labels: string[], picks: (string | null)[]) =>
  labels.map((l, i) => l + SLOT_ARROW + (picks[i] ?? '')).join(SLOT_SEP);

export function gradeChoice(selected: string | null, answer: string): GradeResult {
  if (!selected || !selected.trim()) return { isCorrect: false, matched: null };
  return normalize(selected) === normalize(answer) ? { isCorrect: true, matched: answer } : { isCorrect: false, matched: null };
}

export function gradeSlots(picks: (string | null)[], answers: string[]): GradeResult {
  if (picks.length !== answers.length || picks.some((p) => !p || !p.trim())) return { isCorrect: false, matched: null };
  const ok = picks.every((p, i) => normalize(p!) === normalize(answers[i]));
  return { isCorrect: ok, matched: ok ? answers.join(SLOT_SEP) : null };
}

export const slotHits = (picks: (string | null)[], answers: string[]) =>
  answers.map((a, i) => (picks[i] != null ? normalize(picks[i]!) === normalize(a) : false));

/* ── 초성 힌트(앱 Chosung.kt) ── */
const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
export const choseongOf = (c: string): string | null => {
  const code = c.charCodeAt(0);
  return code >= 0xac00 && code <= 0xd7a3 ? CHO[Math.floor((code - 0xac00) / 588)] : null;
};

export function chosungHint(answer: string): string {
  const text = answer.trim().normalize('NFC').replace(/\s+/g, ' ');
  let out = '';
  let prevLatin = false;
  for (const c of text) {
    const cho = choseongOf(c);
    if (cho) { out += cho; prevLatin = false; }
    else if (c >= 'ㄱ' && c <= 'ㅣ') { out += c; prevLatin = false; }
    else if (/\d/.test(c)) { out += '#'; prevLatin = false; }
    else if (/[a-zA-Z]/.test(c)) { out += prevLatin ? '_' : c.toUpperCase(); prevLatin = true; }
    else { out += c; prevLatin = false; }
  }
  return out;
}

export const letterCount = (answer: string) => [...answer.normalize('NFC')].filter((c) => !/\s/.test(c)).length;
