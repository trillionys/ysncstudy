// 콘텐츠·학습기록 타입. 학습기록은 동기화 형식(docs/SYNC.md)의 레코드를 그대로 쓴다.

export interface Subject { id: string; name: string; description?: string; sortOrder: number; isActive: boolean; examSubject: string }
export interface Chapter { id: string; code: string; subjectId: string; title: string; partTitle?: string; sortOrder: number }
export interface Section { id: string; chapterId: string; title: string; sortOrder: number }
export interface CurriculumItem { id: string; subjectId: string; unit: string; item: string; conceptIds: string[]; covered: boolean; sortOrder: number }
export interface ExamArea { id: string; subjectId: string; name: string; mockQuestions: number; [k: string]: unknown }
export interface DetailSection { type: string; title: string; body?: string; formulas?: string[]; journal?: { dr: string; cr: string; amount: string }[] }

export interface Concept {
  id: string; subjectId: string; chapterId: string; sectionId: string; koreanName: string; englishName?: string;
  definition: string; shortSummary?: string; relatedConceptIds?: string[]; standardReference?: string;
  requiresReview?: boolean; revisionNote?: string; verificationStatus?: string; sortOrder: number; isActive: boolean;
  articleRefs?: string[]; lawName?: string; lawVersion?: string; examApplicability?: string;
  effectiveFrom?: string; effectiveTo?: string; isHistorical?: boolean; contentVersion?: number; examReferenceNumbers?: string[];
  comparison?: string; commonMistakes?: string; examTips?: string; formula?: string;
  sections: DetailSection[];
}

export type InputType = 'text' | 'choice' | 'slots';

export interface Question {
  id: string; primaryConceptId: string; conceptIds: string[]; subjectId: string; chapterId: string;
  questionType: string; questionText: string; blankAnswer: string; acceptedAnswers?: string[]; unit?: string;
  inputType: InputType; choices?: string[]; slots?: [string, string][]; explanation?: string; confusion?: string;
  calculation?: string; difficulty: number; standardReference?: string; reviewStatus?: string; examArea?: string;
  examReferenceNumbers?: string[]; requiresReview?: boolean; revisionNote?: string; sortOrder: number; isActive: boolean;
  contentVersion?: number; calcFormulaId?: string; effectiveFrom?: string;
}

export interface LawArticle { id: string; lawName: string; articleId: string; title?: string; text: string }

export type Mode = 'BASIC' | 'ADVANCED';
export const MODES: Mode[] = ['BASIC', 'ADVANCED'];
export const MODE_LABEL: Record<Mode, string> = { BASIC: '기본', ADVANCED: '심화' };

/* ── 학습기록 레코드(동기화 형식) ── */

/** 문항 진도: 키 `문항ID|모드` */
export interface QP { t: number; fa: number; ta: number; ca: number; wa: number; sk: number; lc: boolean; rm: number; sg: number; nr: number; m: number }
/** 개념 진도: 키 `개념ID` */
export interface CP {
  t: number; fs: number | null; ls: number | null; vc: number; bac: number; bcc: number; aac: number; acc: number;
  ml: string; nr: number | null; bm: boolean; me: string; et: number;
}
/** 오답노트: 키 `문항ID|모드` */
export interface WN { t: number; ua: string; wc: number; fw: number; lw: number; rs: boolean; ra: number | null }
/** 학습일(기기별): 키 `epochDay|기기ID` */
export interface SD { t: number; s: number; c: number; ms: number }
/** 동기화하는 학습 설정 */
export interface ST { t: number; dg: number; gu: boolean; ri: string; rp: string; ex: string }

export type Kind = 'qp' | 'cp' | 'wn' | 'sd' | 'st';

export const MASTERY = {
  NOT_STARTED: { label: '미학습', score: 0.0 },
  STARTED: { label: '학습 시작', score: 0.1 },
  BASIC_PRACTICING: { label: '기본문제 연습 중', score: 0.3 },
  BASIC_MASTERED: { label: '기본문제 숙달', score: 0.5 },
  ADVANCED_PRACTICING: { label: '심화문제 연습 중', score: 0.65 },
  ADVANCED_MASTERED: { label: '심화문제 숙달', score: 0.85 },
  REVIEW_NEEDED: { label: '복습 필요', score: 0.4 },
  FULL_MASTERY: { label: '완전 숙달', score: 1.0 },
} as const;
export type MasteryLevel = keyof typeof MASTERY;

export const qKey = (qid: string, mode: Mode) => `${qid}|${mode}`;
