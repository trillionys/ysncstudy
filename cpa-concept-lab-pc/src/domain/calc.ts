// 계산기 식 평가: 사칙연산·괄호·%(뒤에 붙이면 ÷100)·거듭제곱(^). 결과는 유효숫자 12자리로 정리.
type Tok = { k: 'n'; v: number } | { k: 'o'; v: string };

function tokenize(s: string): Tok[] {
  const src = s.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/,/g, '');
  const out: Tok[] = [];
  for (let i = 0; i < src.length;) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i; while (j < src.length && /[0-9.]/.test(src[j])) j++;
      const v = src.slice(i, j);
      if ((v.match(/\./g) ?? []).length > 1) throw new Error('숫자 형식');
      out.push({ k: 'n', v: parseFloat(v) }); i = j; continue;
    }
    if ('+-*/^()%'.includes(c)) { out.push({ k: 'o', v: c }); i++; continue; }
    throw new Error('알 수 없는 문자');
  }
  return out;
}

export function evaluate(expr: string): number {
  const t = tokenize(expr);
  let i = 0;
  const peek = () => t[i];
  const post = (v: number) => { while (peek()?.v === '%') { i++; v /= 100; } return v; };
  const prim = (): number => {
    const x = t[i++];
    if (!x) throw new Error('식이 끝남');
    if (x.k === 'n') return post(x.v);
    if (x.v === '(') { const v = add(); if (t[i++]?.v !== ')') throw new Error('괄호'); return post(v); }
    if (x.v === '-') return -pow();
    if (x.v === '+') return pow();
    throw new Error('식 오류');
  };
  const pow = (): number => { const b = prim(); if (peek()?.v === '^') { i++; return Math.pow(b, pow()); } return b; };
  const mul = (): number => {
    let v = pow();
    for (;;) {
      const p = peek();
      if (!p) break;
      if (p.k === 'n' || p.v === '(') { v *= pow(); continue; }
      if (p.v !== '*' && p.v !== '/') break;
      i++;
      const r = pow();
      if (p.v === '/' && r === 0) throw new Error('0으로 나눔');
      v = p.v === '*' ? v * r : v / r;
    }
    return v;
  };
  const add = (): number => { let v = mul(); while (peek()?.v === '+' || peek()?.v === '-') { const o = t[i++].v; const r = mul(); v = o === '+' ? v + r : v - r; } return v; };
  const v = add();
  if (i < t.length) throw new Error('식 오류');
  if (!isFinite(v)) throw new Error('계산 불가');
  return parseFloat(v.toPrecision(12));
}

export const fmtNum = (v: number) => {
  const s = String(v);
  if (s.includes('e')) return s;
  const [a, b] = s.split('.');
  return Number(a).toLocaleString('en-US') + (b ? '.' + b : '');
};
