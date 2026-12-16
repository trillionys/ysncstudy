// 콘텐츠 스냅샷과 색인(앱 ContentSnapshot 대응)
import type { Chapter, Concept, CurriculumItem, ExamArea, LawArticle, Question, Section, Subject } from './types';

export class Content {
  readonly concepts: Concept[];
  readonly questions: Question[];
  readonly conceptById = new Map<string, Concept>();
  readonly questionById = new Map<string, Question>();
  readonly chapterById = new Map<string, Chapter>();
  readonly sectionById = new Map<string, Section>();
  /** 개념별 소속(주개념) 활성 문항 */
  readonly byPrimary = new Map<string, Question[]>();
  /** 개념별 연결(주·보조) 활성 문항 */
  readonly byLinked = new Map<string, Question[]>();
  readonly visibleSubjects: Subject[];

  constructor(
    readonly contentVersion: number,
    readonly subjects: Subject[],
    readonly chapters: Chapter[],
    readonly sections: Section[],
    readonly curriculumItems: CurriculumItem[],
    readonly examAreas: ExamArea[],
    readonly allConcepts: Concept[],
    readonly allQuestions: Question[],
  ) {
    this.concepts = allConcepts.filter((c) => c.isActive);
    this.questions = allQuestions.filter((q) => q.isActive);
    allConcepts.forEach((c) => this.conceptById.set(c.id, c));
    allQuestions.forEach((q) => this.questionById.set(q.id, q));
    chapters.forEach((c) => this.chapterById.set(c.id, c));
    sections.forEach((s) => this.sectionById.set(s.id, s));
    for (const q of this.questions) {
      push(this.byPrimary, q.primaryConceptId, q);
      for (const cid of new Set(q.conceptIds)) push(this.byLinked, cid, q);
    }
    this.visibleSubjects = subjects.filter((s) => s.examSubject !== 'LEGACY').sort((a, b) => a.sortOrder - b.sortOrder);
  }

  chaptersOf(subjectId: string) { return this.chapters.filter((c) => c.subjectId === subjectId).sort((a, b) => a.sortOrder - b.sortOrder); }
  sectionsOf(chapterId: string) { return this.sections.filter((s) => s.chapterId === chapterId).sort((a, b) => a.sortOrder - b.sortOrder); }
  conceptsOfSection(sectionId: string) { return this.concepts.filter((c) => c.sectionId === sectionId).sort((a, b) => a.sortOrder - b.sortOrder); }
  conceptsOfChapter(chapterId: string) { return this.concepts.filter((c) => c.chapterId === chapterId).sort((a, b) => a.sortOrder - b.sortOrder); }
  subjectName(id: string) { return this.subjects.find((s) => s.id === id)?.name ?? id; }
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); }

const REF = /^(상법|공인회계사법|외부감사법|국세기본법|법인세법|소득세법|부가가치세법|상증법|지방세법|조특법) (제\d+조(?:의\d+)?)/;
/** '상법 제368조 제1항' → '상법|제368조' */
export const articleKey = (ref: string) => { const m = REF.exec(ref.trim()); return m ? `${m[1]}|${m[2]}` : null; };

export async function loadContent(base = '/data'): Promise<Content> {
  const get = async (f: string) => { const r = await fetch(`${base}/${f}`); if (!r.ok) throw new Error(`${f} ${r.status}`); return r.json(); };
  const [st, cs, qs] = await Promise.all([get('structure.json'), get('concepts.json'), get('questions.json')]);
  return new Content(st.contentVersion, st.subjects, st.chapters, st.sections, st.curriculumItems ?? [], st.examAreas ?? [], cs, qs);
}

let lawCache: Promise<Map<string, LawArticle>> | null = null;
/** 조문 원문은 기업법·세법 해설을 처음 열 때만 불러온다 */
export function loadLaw(base = '/data'): Promise<Map<string, LawArticle>> {
  lawCache ??= fetch(`${base}/law.json`).then((r) => r.json()).then((list: LawArticle[]) => new Map(list.map((a) => [a.id, a])));
  return lawCache;
}
