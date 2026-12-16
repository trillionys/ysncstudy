import { useMemo, useState } from 'preact/hooks';
import { Bar, pct, TopBar, useApp } from '../app';
import { chapterStats, examSummary, ratio } from '../../domain/stats';
import { MASTERY, type MasteryLevel } from '../../domain/types';

/** 학습 통계: 전체 요약, 최근 7일, 시험과목별, 숙달 단계, 취약·오답 많은 개념, 단원별 */
export function StatsPage() {
  const { content, store, ov, version } = useApp();
  const exam = useMemo(() => examSummary(content, store), [version]);
  const [subject, setSubject] = useState(content.visibleSubjects[0]?.id ?? '');
  const chapters = useMemo(() => chapterStats(subject, content, store, ov.mastery), [subject, version]);
  const max7 = Math.max(1, ...ov.last7.map((d) => d.solved));

  return (
    <>
      <TopBar title="학습 통계" />
      <div class="page stack">
        <div class="grid g4">
          <Tile k="학습한 개념" v={`${ov.studiedConcepts.toLocaleString()} / ${ov.totalConcepts.toLocaleString()}`} s={pct(ratio(ov.studiedConcepts, ov.totalConcepts), 1)} />
          <Tile k="푼 문항" v={`${ov.solvedQuestions.toLocaleString()} / ${ov.totalQuestions.toLocaleString()}`} s={`제출 ${ov.totalAttempts.toLocaleString()}회`} />
          <Tile k="전체 정답률" v={pct(ov.overallAccuracy, 1)} s={`기본 ${pct(ov.basicAccuracy)} · 심화 ${pct(ov.advancedAccuracy)}`} />
          <Tile k="학습일" v={`${ov.studyDays}일`} s={`연속 ${ov.streak}일 · 30일간 ${ov.last30Total}문제`} />
        </div>

        <div class="grid g2">
          <div class="card">
            <h2>최근 7일 풀이</h2>
            <div class="bars7" role="img" aria-label={ov.last7.map((d) => `${d.date.getMonth() + 1}/${d.date.getDate()} ${d.solved}문제`).join(', ')}>
              {ov.last7.map((d) => (
                <div title={`${d.solved}문제 · 정답 ${d.correct}`}>
                  <span>{d.solved || ''}</span>
                  <i style={{ height: `${(d.solved / max7) * 85}%` }} />
                  <span>{['일', '월', '화', '수', '목', '금', '토'][d.date.getDay()]}</span>
                </div>
              ))}
            </div>
            <p class="small muted">여러 기기에서 푼 기록은 로그인 동기화 시 합산됩니다.</p>
          </div>

          <div class="card">
            <h2>숙달 단계</h2>
            <ul class="list">
              {(Object.keys(MASTERY) as MasteryLevel[]).map((l) => (
                <li class="row" style={{ padding: '4px 0' }}>
                  <span style={{ width: 130 }} class="small">{MASTERY[l].label}</span>
                  <span class="spacer"><Bar v={ov.masteryCounts[l] / Math.max(1, ov.totalConcepts)} ok={l === 'FULL_MASTERY'} /></span>
                  <span class="small muted" style={{ width: 60, textAlign: 'right' }}>{ov.masteryCounts[l].toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div class="card">
          <h2>시험과목별 학습 완료</h2>
          <p class="small muted">완료 = 설명 확인 + 기본 정답 + 심화 정답</p>
          <ul class="list">
            {exam.map((e) => (
              <li><a class="li" href={`#/exam/${e.id}`}>
                <span style={{ width: 80 }}><b>{e.name}</b></span>
                <span class="spacer"><Bar v={e.total ? e.completed / e.total : 0} ok={e.total > 0 && e.completed === e.total} /></span>
                <span class="small muted" style={{ width: 260, textAlign: 'right' }}>
                  완료 {e.completed}/{e.total} · 정답률 {pct(ratio(e.correct, e.attempts))}{e.reviewNeeded ? ` · 복습 ${e.reviewNeeded}` : ''}
                </span>
              </a></li>
            ))}
          </ul>
        </div>

        <div class="grid g2">
          <ConceptList title="취약 개념 (정답률 낮은 순)" rows={ov.weakest} empty="2회 이상 풀고 틀린 개념이 여기에 모입니다." />
          <ConceptList title="오답이 많은 개념" rows={ov.mostWrong} empty="아직 틀린 문제가 없습니다." />
        </div>

        <div class="card">
          <div class="row">
            <h2 class="spacer" style={{ margin: 0 }}>단원별 현황</h2>
            <select value={subject} onChange={(e) => setSubject((e.target as HTMLSelectElement).value)} aria-label="과목 선택">
              {content.visibleSubjects.map((s) => <option value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <ul class="list" style={{ marginTop: 10 }}>
            {chapters.map((c) => (
              <li><a class="li" href={`#/subject/${subject}`}>
                <span style={{ width: 300 }} class="small"><span class="muted">{c.code}</span> {c.title}</span>
                <span class="spacer"><Bar v={c.ratio} ok={c.ratio >= 0.85} /></span>
                <span class="small muted" style={{ width: 250, textAlign: 'right' }}>개념 {c.studied}/{c.concepts} · 문항 {c.solved}/{c.questions} · {pct(c.accuracy)}</span>
              </a></li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

const Tile = ({ k, v, s }: { k: string; v: string; s?: string }) => (
  <div class="tile card"><div class="k">{k}</div><div class="v">{v}</div>{s && <div class="s">{s}</div>}</div>
);

function ConceptList({ title, rows, empty }: { title: string; rows: { id: string; name: string; wrong: number; attempts: number }[]; empty: string }) {
  return (
    <div class="card">
      <h2>{title}</h2>
      {!rows.length ? <p class="small muted">{empty}</p> : (
        <ul class="list">
          {rows.map((r) => (
            <li><a class="li" href={`#/concept/${r.id}`}><span class="spacer">{r.name}</span>
              <span class="small muted">오답 {r.wrong}/{r.attempts} · 정답률 {pct(ratio(r.attempts - r.wrong, r.attempts))}</span><span class="muted">›</span></a></li>
          ))}
        </ul>
      )}
    </div>
  );
}
