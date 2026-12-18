import { DIAGNOSIS_QUESTIONS, QuestionId, SolutionId } from '../data/diagnosis';

export type DiagnosisAnswers = Partial<Readonly<Record<QuestionId, string>>>;

export interface DiagnosisResult {
  readonly primary: SolutionId;
  /** A second suggestion when the business type points to one of the own systems; null otherwise. */
  readonly secondary: SolutionId | null;
}

const BY_PAIN: Readonly<Record<string, SolutionId>> = {
  attendance: 'jornada',
  manual: 'automation',
  online: 'web',
  slow: 'vps',
  email: 'email',
};
const BY_BUSINESS: Readonly<Record<string, SolutionId>> = { hotel: 'hotel', agro: 'agro' };

/** Pure rules: the pain decides the main recommendation; the business type adds its own system. */
export function diagnose(answers: DiagnosisAnswers): DiagnosisResult {
  const business = BY_BUSINESS[answers.business ?? ''] ?? null;
  let primary: SolutionId = BY_PAIN[answers.pain ?? ''] ?? 'talk';
  if (answers.pain === 'operations') primary = business ?? 'automation';
  if (primary === 'talk' && business) primary = business;
  const secondary = business && business !== primary ? business : null;
  return { primary, secondary };
}

/** Label of the chosen answer, for the WhatsApp summary. */
export function answerLabel(question: QuestionId, choice: string | undefined): string {
  return DIAGNOSIS_QUESTIONS.find((q) => q.id === question)?.choices.find((c) => c.id === choice)?.label ?? '-';
}

/** WhatsApp / contact-form text with every answer and the recommendation. Carries no personal data. */
export function diagnosisMessage(answers: DiagnosisAnswers, recommendation: string): string {
  return [
    'Hola, hice el diagnóstico en hosting3m.com.',
    `Negocio: ${answerLabel('business', answers.business)}.`,
    `Personas: ${answerLabel('size', answers.size)}.`,
    `Me preocupa: ${answerLabel('pain', answers.pain)}.`,
    `Hoy uso: ${answerLabel('today', answers.today)}.`,
    `Lo necesito: ${answerLabel('urgency', answers.urgency)}.`,
    `Me recomendaron: ${recommendation}.`,
  ].join('\n');
}
