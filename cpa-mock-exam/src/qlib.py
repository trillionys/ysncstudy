"""모의고사 문항 정의 도우미.
Q(id, 과목, 분야, 문제, 보기5, 정답(1~5), 해설, data=표, check=정답 보기 속 숫자 검산값, refs=근거)
과목: BUS 경영학, ECO 경제원론, LAW 기업법, TAX 세법개론, ACC 회계학
"""
QUESTIONS = []

def Q(id, subj, area, stem, choices, a, ex, data=None, check=None, refs=None):
    assert len(choices) == 5 and 1 <= a <= 5, id
    QUESTIONS.append(dict(id=id, s=subj, area=area, stem=stem, ch=choices, a=a, ex=ex,
                          data=data, check=check, refs=refs or []))
