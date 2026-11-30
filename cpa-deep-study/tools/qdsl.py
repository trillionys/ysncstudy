"""심화 문항 작성 DSL.

문장 마크업
  ⟦1:텍스트⟧      풀이 1단계에서 보는 곳(형광펜 + ①). 여러 단계면 ⟦1,3:텍스트⟧
  ⟪텍스트|개념ID⟫  명시적 개념 연결(클릭하면 개념 창). 형광펜 안에 넣을 수 있다.
그 밖의 단어는 사이트가 개념 이름 사전으로 자동 연결한다.

Q(...) 인자
  qid      문항 ID(예: ACC-INV-001). 한 번 정한 ID는 바꾸지 않는다.
  subject  ACC(회계학) | FM(재무관리) | LAW(상법)
  topic    단원(앱 대단원 ID, 예: FA-L, IA-LS, FM-B, LAW-D)
  level    2 = 기출 수준, 3 = 고난도
  stem     문제 본문(마크업 가능)
  choices  보기 5개(마크업 가능)
  answer   정답 번호(1~5)
  steps    [(제목, 본문, [개념ID…]), …] — 풀이 순서. 본문에 마크업 가능
  data     표 자료(선택): [[머리글…], [셀…], …] 셀에 마크업 가능
  check    계산 문항 검산: 정답 보기의 숫자와 같아야 하는 값(파이썬으로 계산한 값)
  arts     상법 조문 대조: [(조문ID, 조문 원문에 있어야 하는 구절), …]
  refs     근거 표시 문자열 목록(예: "K-IFRS 제1116호 문단 26", "상법 제360조의2")
"""
import re

QUESTIONS = []

_TOKEN = re.compile(r"(⟦|⟧|⟪|⟫)")


def parse(text):
    """마크업 문자열 → 세그먼트 목록 [{t, hl?, cid?}]."""
    segs = []
    hl = None
    i = 0
    s = text
    while i < len(s):
        ch = s[i]
        if ch == "⟦":
            if hl is not None:
                raise ValueError(f"형광펜 중첩: {text}")
            j = s.index(":", i)
            hl = [int(n) for n in s[i + 1:j].split(",")]
            i = j + 1
        elif ch == "⟧":
            if hl is None:
                raise ValueError(f"짝 없는 ⟧: {text}")
            hl = None
            i += 1
        elif ch == "⟪":
            j = s.index("⟫", i)
            body = s[i + 1:j]
            word, cid = body.rsplit("|", 1)
            seg = {"t": word, "cid": cid.strip()}
            if hl:
                seg["hl"] = list(hl)
            segs.append(seg)
            i = j + 1
        else:
            j = i
            while j < len(s) and s[j] not in "⟦⟧⟪⟫":
                j += 1
            seg = {"t": s[i:j]}
            if hl:
                seg["hl"] = list(hl)
            segs.append(seg)
            i = j
    if hl is not None:
        raise ValueError(f"닫히지 않은 ⟦: {text}")
    # 인접한 같은 속성 세그먼트 병합
    out = []
    for g in segs:
        if out and "cid" not in g and "cid" not in out[-1] and g.get("hl") == out[-1].get("hl"):
            out[-1]["t"] += g["t"]
        else:
            out.append(g)
    return [g for g in out if g["t"]]


def plain(text):
    return "".join(g["t"] for g in parse(text))


def Q(qid, subject, topic, stem, choices, answer, steps, level=2, data=None, check=None, arts=None, refs=None, title=None):
    QUESTIONS.append(dict(
        qid=qid, subject=subject, topic=topic, level=level, title=title, stem=stem, choices=list(choices), answer=answer,
        steps=[tuple(s) for s in steps], data=data, check=check, arts=arts or [], refs=refs or [],
    ))
