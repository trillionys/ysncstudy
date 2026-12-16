#!/usr/bin/env python3
"""모의고사 문항 조립·검증 → ../dist/questions.json
새 문항(q_*.py) + 심화 사이트(cpa-deep-study) 기출 수준 문항 재사용분."""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from qlib import QUESTIONS
import q_bus, q_eco, q_law, q_tax, q_ga  # noqa: F401  (등록 부수효과)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEEP = os.path.join(ROOT, "..", "cpa-deep-study", "public", "data", "questions.json")

DROP = {
    # 재무관리 31 → 27
    "FM-CAPM-002", "FM-OPT-003", "FM-BOND-003", "FM-LEV-001",
    # 상법 35 → 30
    "LAW-MGR-001", "LAW-TR-001", "LAW-LST-001", "LAW-CV-001", "LAW-NOT-001",
    # 회계 중급 36 → 30
    "ACC-INV-003", "ACC-AC-002", "ACC-PPE-004", "ACC-PPE-006", "ACC-FI-003", "ACC-RC-001",
}

def txt(segs):
    if segs is None: return ""
    if isinstance(segs, str): return segs
    return "".join(s["t"] for s in segs)

def area_of(q):
    ch = q["ch"]
    if q["g"] == "FM": return "재무관리"
    if q["g"] == "LAW": return "상법 총칙·상행위" if ch in ("LAW-A", "LAW-B") else "상법 회사편"
    if ch.startswith("CM"): return "원가관리회계"
    if ch.startswith("AA"): return "고급회계"
    if ch.startswith("GA"): return "정부회계"
    return "중급회계"

def reused():
    out = []
    for q in json.load(open(DEEP, encoding="utf-8"))["questions"]:
        if q["id"] in DROP: continue
        circ = "①②③④⑤⑥⑦⑧⑨"
        ex = "\n".join(f"{circ[i] if i < 9 else str(i+1)} {st['t']}: {txt(st['b'])}" for i, st in enumerate(q["steps"]))
        data = [[txt(c) for c in row] for row in q["data"]] if q.get("data") else None
        out.append(dict(id=q["id"], s={"FM": "BUS", "LAW": "LAW", "ACC": "ACC"}[q["g"]], area=area_of(q),
                        stem=txt(q["stem"]), ch=[txt(c) for c in q["choices"]], a=q["a"], ex=ex,
                        data=data, check=None, refs=q.get("refs") or [], src="deep"))
    return out

UNIT = {"억": 1e8, "천만": 1e7, "백만": 1e6, "만": 1e4, "천": 1e3}
def amounts(s):
    s = s.replace(",", "").replace("−", "-")
    vals = [float(m) for m in re.findall(r"-?\d+(?:\.\d+)?", s)]
    toks = re.findall(r"(\d+(?:\.\d+)?)\s*(억|천만|백만|만|천)?", s)
    total = sum(float(n) * UNIT.get(u, 1) for n, u in toks if u) if any(u for _, u in toks) else None
    if total is not None:
        # 단위 없는 끝자리 숫자(예: 1억 2,000) 처리 생략 — 사용 안 함
        vals.append(total)
    return vals

CIRC = "①②③④⑤"
STATEMENT = re.compile(r"옳은 것은|옳지 않은 것은|아닌 것은|해당하지 않는|해당하는 것은|포함되는 것은|순서로 옳은")

def balance(qs):
    """새 문항 중 서술형(보기 순서가 의미 없는 문항)의 보기를 섞어 과목별 정답 위치를 고르게 한다.
    계산형은 실제 시험처럼 오름차순 보기를 그대로 둔다. 해설의 ①~⑤ 보기 번호도 함께 바꾼다."""
    import random
    rnd = random.Random(62)
    for s in SUBJ:
        sub = [q for q in qs if q["s"] == s]
        movable = [q for q in sub if q["src"] == "new" and q.get("check") is None and STATEMENT.search(q["stem"])
                   and "순서" not in q["stem"]]
        cnt = [0] * 6
        for q in sub:
            if q not in movable: cnt[q["a"]] += 1
        for q in movable:
            target = min(range(1, 6), key=lambda k: (cnt[k], rnd.random()))
            others = [i for i in range(1, 6) if i != q["a"]]
            rnd.shuffle(others)
            perm = {}  # 새 위치 → 옛 위치
            perm[target] = q["a"]
            slots = [k for k in range(1, 6) if k != target]
            for k, old in zip(slots, others): perm[k] = old
            old2new = {old: new for new, old in perm.items()}
            q["ch"] = [q["ch"][perm[k] - 1] for k in range(1, 6)]
            q["ex"] = q["ex"].translate(str.maketrans({CIRC[o - 1]: CIRC[n - 1] for o, n in old2new.items()}))
            q["a"] = target
            cnt[target] += 1

def close(a, b): return abs(a - b) <= max(0.011, abs(b) * 0.002)

ORDER = {
    "BUS": ["인적자원관리", "조직행동", "재무관리"],
    "ECO": ["미시경제", "거시경제", "국제경제"],
    "LAW": ["상법 총칙·상행위", "상법 회사편", "공인회계사법", "외부감사법"],
    "TAX": ["국세기본법", "법인세법", "소득세법", "부가가치세법", "상속세및증여세법·지방세법"],
    "ACC": ["중급회계", "고급회계", "정부회계", "원가관리회계"],
}
SUBJ = {"BUS": ("경영학", 40, 100), "ECO": ("경제원론", 40, 100), "LAW": ("기업법", 40, 100),
        "TAX": ("세법개론", 40, 100), "ACC": ("회계학", 50, 150)}

def main():
    qs = [dict(q, src="new") for q in QUESTIONS] + reused()
    errs = []
    ids = set()
    for q in qs:
        if q["id"] in ids: errs.append(f"중복 ID {q['id']}")
        ids.add(q["id"])
        if len(set(q["ch"])) != 5: errs.append(f"{q['id']}: 보기 중복")
        if q["area"] not in ORDER[q["s"]]: errs.append(f"{q['id']}: 분야 {q['area']}")
        if q.get("check") is not None:
            hits = [i + 1 for i, c in enumerate(q["ch"]) if any(close(v, q["check"]) for v in amounts(c))]
            if hits != [q["a"]]: errs.append(f"{q['id']}: 검산 {q['check']} → 일치 보기 {hits}, 정답 {q['a']}")
    balance(qs)
    out = []
    for s, (name, n, pts) in SUBJ.items():
        sub = [q for q in qs if q["s"] == s]
        sub.sort(key=lambda q: (ORDER[s].index(q["area"]), q["src"] != "new" if s == "ACC" and q["area"] == "정부회계" else 0))
        if len(sub) != n: errs.append(f"{name}: {len(sub)}문항(목표 {n})")
        for i, q in enumerate(sub, 1):
            q["no"] = i
            q.pop("check", None)
            out.append(q)
    # 정답 분포 확인
    from collections import Counter
    for s in SUBJ:
        c = Counter(q["a"] for q in out if q["s"] == s)
        print(SUBJ[s][0], dict(sorted(c.items())), Counter(q["area"] for q in out if q["s"] == s))
    if errs:
        print("\n".join(errs)); sys.exit(1)
    os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
    meta = {"subjects": [{"id": s, "name": v[0], "n": v[1], "pts": v[2]} for s, v in SUBJ.items()],
            "sessions": [{"id": 1, "name": "1교시", "subj": ["BUS", "ECO"], "min": 120},
                         {"id": 2, "name": "2교시", "subj": ["LAW", "TAX"], "min": 120},
                         {"id": 3, "name": "3교시", "subj": ["ACC"], "min": 80}]}
    json.dump({"meta": meta, "q": out}, open(os.path.join(ROOT, "dist", "questions.json"), "w", encoding="utf-8"),
              ensure_ascii=False, separators=(",", ":"))
    print("총", len(out), "문항 OK")

main()
