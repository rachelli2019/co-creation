import type { SurveyPage } from './surveyQuestions';

// Session IDs are random UUIDs. Their final hexadecimal digit gives a fair,
// stable coin flip independent of the server-assigned credit wording.
// Only the first page's question order changes; all response options stay fixed.
export function orderSurveyPages(pages: readonly SurveyPage[], sessionId: string): SurveyPage[] {
  const reversed = parseInt(sessionId.slice(-1), 16) % 2 === 1;
  return pages.map(page => page.id === 'contributions' && reversed
    ? {...page, questions: [...page.questions].reverse()}
    : page);
}
