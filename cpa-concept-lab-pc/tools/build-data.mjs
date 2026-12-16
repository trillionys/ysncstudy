// 앱 번들 콘텐츠(cpa-concept-lab/app/src/main/assets/content)를 PC 버전용으로 줄여 public/data 에 쓴다.
// 개념·문제 ID 와 정답은 앱과 완전히 같다(학습기록 동기화의 전제).
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, '..', 'cpa-concept-lab', 'app', 'src', 'main', 'assets', 'content');
const out = join(root, 'public', 'data');
mkdirSync(out, { recursive: true });

const latest = (prefix) => readdirSync(assets).filter((f) => f.startsWith(prefix + '_v')).sort().pop();
const read = (prefix) => JSON.parse(readFileSync(join(assets, latest(prefix)), 'utf8'));

const structure = read('structure');
const conceptsPack = read('concepts');
const questionsPack = read('questions');
const law = read('law');
const manifest = JSON.parse(readFileSync(join(assets, 'manifest.json'), 'utf8'));

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== null && !(Array.isArray(o[k]) && o[k].length === 0) && o[k] !== '').map((k) => [k, o[k]]));

const concepts = conceptsPack.concepts.map((c) => ({
  ...pick(c, ['id', 'subjectId', 'chapterId', 'sectionId', 'koreanName', 'englishName', 'definition', 'shortSummary', 'relatedConceptIds',
    'standardReference', 'requiresReview', 'revisionNote', 'verificationStatus', 'sortOrder', 'articleRefs', 'lawName', 'lawVersion',
    'examApplicability', 'effectiveFrom', 'effectiveTo', 'isHistorical', 'contentVersion', 'examReferenceNumbers',
    'comparison', 'commonMistakes', 'examTips', 'formula']),
  isActive: c.isActive !== false,
  sections: (c.detailSections || []).filter((d) => (d.body || '').trim() || (d.formulas || []).length || (d.journal || []).length)
    .map((d) => pick(d, ['type', 'title', 'body', 'formulas', 'journal'])),
}));

const questions = questionsPack.questions.map((q) => ({
  ...pick(q, ['id', 'primaryConceptId', 'conceptIds', 'subjectId', 'chapterId', 'questionType', 'questionText', 'blankAnswer', 'acceptedAnswers',
    'unit', 'inputType', 'choices', 'explanation', 'confusion', 'calculation', 'difficulty', 'standardReference', 'reviewStatus',
    'examArea', 'examReferenceNumbers', 'requiresReview', 'revisionNote', 'sortOrder', 'contentVersion', 'effectiveFrom']),
  isActive: q.isActive !== false,
  slots: (q.slots || []).map((s) => [s.label, s.answer]),
  calcFormulaId: q.calcSpec ? q.calcSpec.formulaId : undefined,
}));

const struct = {
  contentVersion: manifest.contentVersion,
  subjects: structure.subjects,
  chapters: structure.chapters.map((c) => pick(c, ['id', 'code', 'subjectId', 'title', 'partTitle', 'sortOrder'])),
  sections: structure.sections,
  curriculumItems: structure.curriculumItems,
  examAreas: law.examAreas,
};

// 조문 원문: 개념·문항이 실제로 참조하는 법령 조문만(기업법·세법 해설의 '조문 원문' 표시용)
const lawArticles = law.lawArticles.filter((a) => !a.deleted).map((a) => pick(a, ['id', 'lawName', 'articleId', 'title', 'text']));

const files = { 'structure.json': struct, 'concepts.json': concepts, 'questions.json': questions, 'law.json': lawArticles };
for (const [name, data] of Object.entries(files)) writeFileSync(join(out, name), JSON.stringify(data));
console.log(`content v${manifest.contentVersion}: 개념 ${concepts.length} · 문항 ${questions.length} · 조문 ${lawArticles.length}`);
