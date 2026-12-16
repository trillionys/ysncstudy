import { useMemo } from 'preact/hooks';
import { Bar, go, pct, TopBar, useApp } from '../app';
import { conceptsPerDay, daysLeft, ddayLabel, examSummary, parseExamDate, ratio } from '../../domain/stats';
import { encodeScope, scope } from '../../domain/selector';

export const quizHref = (mode: 'BASIC' | 'ADVANCED', sc: string, size?: number) =>
  `#/quiz?mode=${mode}&scope=${encodeURIComponent(sc)}${size ? `&size=${size}` : ''}&n=${Date.now()}`;

export function HomePage() {
  const { content, store, ov, version } = useApp();
  const exam = useMemo(() => examSummary(content, store), [version]);
  const s = store.settings;
  const examDate = parseExamDate(s.ex);
  const remaining = exam.reduce((a, e) => a + Math.max(0, e.total - e.completed), 0);
  const days = examDate ? daysLeft(examDate) : null;
  const goal = Math.max(1, s.dg);
  const recent = [...store.cp.entries()].filter(([id, c]) => c.ls && content.conceptById.get(id)?.isActive).sort((a, b) => (b[1].ls ?? 0) - (a[1].ls ?? 0)).slice(0, 6);
  const bookmarks = [...store.cp.entries()].filter(([id, c]) => c.bm && content.conceptById.get(id)?.isActive).length;
  const last = store.prefs.lastScope;

  return (
    <>
      <TopBar title="홈" />
      <div class="page stack">
        {examDate && days != null ? (
          <div class="card dday row" onClick={() => go('#/settings')} style={{ cursor: 'pointer' }}>
            <div class="spacer">
              <div class="small">CPA 시험 · {examDate}</div>
              <div>{days < 0 ? '시험이 끝났습니다. 설정에서 다음 시험일로 바꿔 주세요.' : remaining === 0 ? '모든 개념 학습을 마쳤어요. 복습과 실전 모의로 마무리하세요.'
                : conceptsPerDay(remaining, days) ? `남은 개념 ${remaining.toLocaleString()}개 · 하루 ${conceptsPerDay(remaining, days)}개씩이면 시험 전에 끝나요` : '오늘이 시험일입니다.'}</div>
            </div>
            <div class="big">{ddayLabel(days)}</div>
          </div>
        ) : (
          <div class="card row"><span class="spacer">시험일을 정하면 D-day와 하루에 공부할 개념 수를 알려 드려요.</span><a class="btn small" href="#/settings">시험일 설정</a></div>
        )}

        <div class="grid g2">
          <div class="card">
            <h2>오늘의 학습</h2>
            <div class="grid g2">
              <div class={`tile${ov.dueQuestions ? ' warn' : ''}`}><div class="k">오늘 복습할 문제</div><div class="v">{ov.dueQuestions}</div></div>
              <div class="tile"><div class="k">미학습 개념</div><div class="v">{ov.unstudiedConcepts.toLocaleString()}</div></div>
              <div class="tile"><div class="k">오늘 푼 문제</div><div class="v">{ov.todayUniqueSolved}</div><div class="s">제출 {ov.todaySolved}회</div></div>
              <div class="tile"><div class="k">연속 학습일</div><div class="v">{ov.streak}일</div></div>
            </div>
            <div style={{ marginTop: 12 }}>
              {s.gu ? <div class="small">오늘 학습: {ov.todayUniqueSolved}문제 · 자유 학습 중</div> : (
                <>
                  <div class="row small"><span class="spacer">오늘 목표 {goal}문제 · {ov.todayUniqueSolved}문제 풀이 ({((ov.todayUniqueSolved / goal) * 100).toFixed(1)}%)</span><a href="#/settings">목표 변경</a></div>
                  <Bar v={ov.todayUniqueSolved / goal} ok={ov.todayUniqueSolved >= goal} />
                </>
              )}
            </div>
          </div>

          <div class="card">
            <h2>빠른 시작</h2>
            <div class="grid g2">
              <a class="btn primary" href={quizHref('BASIC', encodeScope(scope('ALL')))}>기본 문제</a>
              <a class="btn primary" href={quizHref('ADVANCED', encodeScope(scope('ALL')))}>심화 문제</a>
              <a class="btn tonal" href={quizHref('BASIC', encodeScope(scope('WRONG')))}>오답 복습 {ov.unresolvedWrong}</a>
              <a class="btn tonal" href={quizHref(store.prefs.lastMode, encodeScope(scope('DUE')))}>오늘의 복습</a>
              <a class="btn" href={quizHref(store.prefs.lastMode, last)}>이어서 공부하기</a>
              <a class="btn" href="#/setup">범위 선택</a>
              <a class="btn" href="#/bookmarks">★ 북마크 {bookmarks}</a>
              <a class="btn" href="#/search">개념 검색</a>
            </div>
            <p class="small muted" style={{ marginBottom: 0 }}>문제 풀이 중 단축키: <span class="kbd">1</span>~<span class="kbd">5</span> 보기 선택 · <span class="kbd">Enter</span> 제출/다음</p>
          </div>
        </div>

        {recent.length > 0 && (
          <div class="card">
            <h2>최근 학습한 개념</h2>
            <ul class="list">
              {recent.map(([id, c]) => {
                const k = content.conceptById.get(id)!;
                return <li><a class="li" href={`#/concept/${id}`}><span class="spacer"><span class="t">{k.koreanName}</span><br /><span class="small muted">{content.chapterById.get(k.chapterId)?.title}</span></span>{c.bm && <span>★</span>}<span class="muted">›</span></a></li>;
              })}
            </ul>
          </div>
        )}

        <div class="card">
          <h2>전체 학습현황</h2>
          {exam.map((e) => (
            <div class="subjrow" onClick={() => go(`#/exam/${e.id}`)}>
              <div class="row"><b class="spacer">{e.name}</b><b style={{ color: 'var(--brand)' }}>{e.total ? (e.completed === e.total ? '✓ 완료' : pct(ratio(e.completed, e.total))) : '콘텐츠 없음'}</b></div>
              <div class="small muted">학습 완료 {e.completed} / 전체 {e.total}개념 · 정답률 {pct(ratio(e.correct, e.attempts))} · 복습 필요 {e.reviewNeeded}</div>
              <div style={{ margin: '6px 0' }}><Bar v={ratio(e.completed, e.total) ?? 0} ok={e.completed === e.total && e.total > 0} /></div>
              <div class="small muted">콘텐츠 구축 {pct(ratio(e.covered, e.curriculumTotal))} (출제범위 목차 {e.covered}/{e.curriculumTotal})</div>
            </div>
          ))}
          <p class="small muted" style={{ marginBottom: 0 }}>개념 진도 = 학습 완료 개념(설명 확인 + 기본·심화 정답) / 활성 개념 · 정답률 = 정답 제출 / 전체 제출</p>
        </div>
      </div>
    </>
  );
}
