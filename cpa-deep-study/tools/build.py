"""심화 학습 사이트 데이터 빌드.

1) 앱 번들 콘텐츠(cpa-concept-lab/app/src/main/assets/content/*_v8.json)에서 회계학·재무관리·상법 개념 전부를 내보낸다.
2) questions/*.py 의 심화 문항을 읽어 검증한 뒤 public/data/questions.json 으로 내보낸다.
   검증 실패가 하나라도 있으면 아무 파일도 쓰지 않고 종료 코드 1.

실행: python3 tools/build.py
"""
import glob
import importlib.util
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
APP = os.path.join(os.path.dirname(ROOT), "cpa-concept-lab")
ASSETS = os.path.join(APP, "app", "src", "main", "assets", "content")
LAW_JSON = os.path.join(APP, "tools", "law", "data", "sangbeop.json")
OUT = os.path.join(ROOT, "public", "data")
sys.path.insert(0, HERE)
import qdsl  # noqa: E402

GROUPS = {
    "ACC": {"name": "회계학", "packs": ["IA", "AA", "CM", "GA"]},
    "FM": {"name": "재무관리", "packs": ["FM"]},
    "LAW": {"name": "상법", "packs": ["CPA-LAW"]},
}
PACK_GROUP = {p: g for g, v in GROUPS.items() for p in v["packs"]}


def load_asset(prefix):
    path = sorted(glob.glob(os.path.join(ASSETS, f"{prefix}_v*.json")))[-1]
    with open(path, encoding="utf-8") as f:
        return json.load(f), os.path.basename(path)


def is_sangbeop(c):
    # 기업법 팩 중 상법 개념만(공인회계사법·외부감사법 제외)
    return (c.get("lawName") or "상법") == "상법"


def export_concepts():
    data, fname = load_asset("concepts")
    structure, _ = load_asset("structure")
    concepts = [c for c in data["concepts"] if c["isActive"] and c["subjectId"] in PACK_GROUP
                and (c["subjectId"] != "CPA-LAW" or is_sangbeop(c))]
    chapters = {c["id"]: c for c in structure["chapters"]}
    sections = {s["id"]: s for s in structure["sections"]}
    by_group = {g: [] for g in GROUPS}
    for c in concepts:
        secs = []
        for d in c.get("detailSections") or []:
            if not (d.get("body") or "").strip() and not d.get("formulas") and not d.get("journal"):
                continue
            secs.append({k: v for k, v in {
                "ty": d["type"], "ti": d["title"], "b": d.get("body") or "",
                "f": d.get("formulas") or None, "j": d.get("journal") or None,
            }.items() if v})
        row = {
            "id": c["id"], "n": c["koreanName"], "en": c.get("englishName") or "", "p": c["subjectId"],
            "ch": c["chapterId"], "sec": c["sectionId"], "sum": c.get("shortSummary") or c["definition"],
            "d": c["definition"], "secs": secs, "rel": c.get("relatedConceptIds") or [],
            "std": c.get("standardReference") or "", "o": c.get("sortOrder", 0),
        }
        if c.get("articleRefs"):
            row["arts"] = c["articleRefs"]
        if c.get("requiresReview") and c.get("revisionNote"):
            row["rv"] = c["revisionNote"]
        by_group[PACK_GROUP[c["subjectId"]]].append(row)
    ids = {c["id"] for c in concepts}
    for rows in by_group.values():
        for r in rows:
            r["rel"] = [x for x in r["rel"] if x in ids]
    used_ch = {c["chapterId"] for c in concepts}
    used_sec = {c["sectionId"] for c in concepts}
    struct = {
        "groups": [{"id": g, "name": v["name"], "packs": v["packs"]} for g, v in GROUPS.items()],
        "packs": [{"id": s["id"], "name": s["name"]} for s in structure["subjects"] if s["id"] in PACK_GROUP],
        "chapters": sorted([{"id": k, "p": v["subjectId"], "t": v["title"], "o": v.get("sortOrder", 0)}
                            for k, v in chapters.items() if k in used_ch], key=lambda x: (x["p"], x["o"])),
        "sections": [{"id": k, "ch": v["chapterId"], "t": v["title"], "o": v.get("sortOrder", 0)}
                     for k, v in sections.items() if k in used_sec],
        "source": fname, "contentVersion": data.get("contentVersion"),
    }
    return by_group, struct, {c["id"]: c for c in concepts}


TERM_MIN = 3


def term_index(by_group):
    """개념 이름 → ID 사전(자동 연결용). 괄호 앞 이름도 함께 등록, 3글자 미만은 제외."""
    idx = {}
    for g, rows in by_group.items():
        terms = {}
        for r in rows:
            names = {r["n"].strip()}
            base = re.sub(r"\s*\([^)]*\)\s*", " ", r["n"]).strip()
            if base:
                names.add(base)
            for nm in names:
                if len(nm) >= TERM_MIN:
                    terms.setdefault(nm, []).append(r["id"])
        idx[g] = terms
    return idx


NUM = re.compile(r"-?\d[\d,]*(?:\.\d+)?")


def choice_number(text):
    m = NUM.findall(qdsl.plain(text).replace("△", "-").replace("−", "-"))
    if len(m) != 1:
        return None
    return float(m[0].replace(",", ""))


def load_questions():
    files = sorted(glob.glob(os.path.join(ROOT, "questions", "*.py")))
    for f in files:
        spec = importlib.util.spec_from_file_location(os.path.basename(f)[:-3], f)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
    return qdsl.QUESTIONS


def validate_and_export(questions, concepts, law_articles, chapters):
    errors, out = [], []
    seen = set()
    stems = set()
    for q in questions:
        qid = q["qid"]
        e = lambda m: errors.append(f"{qid}: {m}")  # noqa: E731
        if qid in seen:
            e("ID 중복")
        seen.add(qid)
        if q["subject"] not in GROUPS:
            e(f"과목 {q['subject']} 없음")
        if q["topic"] not in chapters:
            e(f"단원 {q['topic']} 없음")
        if len(q["choices"]) != 5:
            e("보기는 5개")
        if not 1 <= q["answer"] <= 5:
            e("정답 번호 오류")
        try:
            stem = qdsl.parse(q["stem"])
            choices = [qdsl.parse(c) for c in q["choices"]]
            data = [[qdsl.parse(str(cell)) for cell in row] for row in (q["data"] or [])]
            steps = [{"n": i + 1, "t": s[0], "b": qdsl.parse(s[1]), "c": list(s[2]) if len(s) > 2 else []}
                     for i, s in enumerate(q["steps"])]
        except Exception as ex:  # noqa: BLE001
            e(f"마크업 오류 {ex}")
            continue
        plain_choices = ["".join(g["t"] for g in c).strip() for c in choices]
        if len(set(plain_choices)) != 5:
            e("보기 중복")
        key = "".join(g["t"] for g in stem)
        if key in stems and not data:
            e("본문 중복")
        stems.add(key)
        if len(steps) < 2:
            e("풀이 단계는 2개 이상")
        segs = stem + [g for c in choices for g in c] + [g for row in data for cell in row for g in cell]
        hl_steps = {n for g in segs for n in g.get("hl", [])}
        for s in steps:
            if s["n"] not in hl_steps:
                e(f"풀이 {s['n']}단계에 해당하는 형광펜이 문제에 없음")
        for n in hl_steps:
            if n > len(steps):
                e(f"형광펜 단계 {n} 이 풀이 단계 수({len(steps)})보다 큼")
        cids = []
        for g in segs + [g for s in steps for g in s["b"]]:
            if "cid" in g:
                cids.append(g["cid"])
        for s in steps:
            cids += s["c"]
        for cid in cids:
            c = concepts.get(cid)
            if c is None:
                e(f"개념 {cid} 없음")
            elif PACK_GROUP.get(c["subjectId"]) != q["subject"]:
                e(f"개념 {cid} 과목 불일치")
        used = list(dict.fromkeys(cid for s in steps for cid in s["c"]))
        if not used:
            e("풀이에 사용된 개념이 없음")
        if q["check"] is not None:
            v = choice_number(q["choices"][q["answer"] - 1])
            if v is None:
                e("정답 보기에서 숫자를 하나로 읽을 수 없음")
            elif abs(v - q["check"]) > 0.5 + 1e-9 and abs(v - round(q["check"], 2)) > 1e-9:
                e(f"검산 불일치: 정답 보기 {v} / 계산 {q['check']}")
        for art, phrase in q["arts"]:
            txt = law_articles.get(art)
            if txt is None:
                e(f"조문 {art} 없음")
            elif re.sub(r"\s", "", phrase) not in re.sub(r"\s", "", txt):
                e(f"조문 {art} 원문에 '{phrase}' 없음")
        out.append({
            "id": qid, "g": q["subject"], "ch": q["topic"], "lv": q["level"], "title": q["title"],
            "stem": stem, "data": data or None, "choices": choices, "a": q["answer"], "steps": steps,
            "used": used, "refs": q["refs"], "calc": q["check"] is not None,
            "law": [a for a, _ in q["arts"]] or None,
        })
    return errors, out


def main():
    by_group, struct, concepts = export_concepts()
    with open(LAW_JSON, encoding="utf-8") as f:
        law = json.load(f)
    law_articles = {a["articleId"]: a["text"] for a in law["articles"]}
    chapters = {c["id"] for c in struct["chapters"]}
    questions = load_questions()
    errors, qs = validate_and_export(questions, concepts, law_articles, chapters)
    if errors:
        print("\n".join(errors))
        print(f"\n검증 실패 {len(errors)}건 — 파일을 쓰지 않습니다.")
        sys.exit(1)
    os.makedirs(OUT, exist_ok=True)
    terms = term_index(by_group)
    # 문항에서 쓰는 개념 → 문항 역색인
    q_by_c = {}
    for q in qs:
        for cid in q["used"]:
            q_by_c.setdefault(cid, []).append(q["id"])
    files = {}
    for g, rows in by_group.items():
        files[f"concepts-{g}.json"] = {"group": g, "concepts": rows, "terms": terms[g]}
    struct["counts"] = {g: {"concepts": len(by_group[g]), "questions": sum(q["g"] == g for q in qs)} for g in GROUPS}
    struct["lawVersion"] = f"{law.get('lawName', '상법')} 법률 제{law.get('lawNo')}호 · {law.get('effectiveDate')} 시행"
    files["structure.json"] = struct
    files["questions.json"] = {"questions": qs, "byConcept": q_by_c}
    for name, d in files.items():
        with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    print(f"개념: " + ", ".join(f"{GROUPS[g]['name']} {len(r)}" for g, r in by_group.items()))
    print(f"문항: {len(qs)} (" + ", ".join(f"{GROUPS[g]['name']} {struct['counts'][g]['questions']}" for g in GROUPS) + ")")
    print(f"계산 검산 {sum(q['calc'] for q in qs)}개 · 조문 대조 {sum(1 for q in qs if q['law'])}개 · 검증 실패 0건")


if __name__ == "__main__":
    main()
