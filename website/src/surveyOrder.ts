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

// v27 separates credit from the former second page. Keep the participant's
// answers and move later saved page indices forward by one; a participant
// still on the old second page finishes credit first.
export function migrateSurveyPageV26(page: number): number {
  return page >= 2 ? page + 1 : page;
}

// v28 removes the AI literacy page (index 5 with AI, index 4 without AI).
// Participants on the removed page advance to attitudes, and later pages
// shift back by one. Previously submitted surveys retain their version.
export function migrateSurveyPageV27(page: number, hasAI: boolean): number {
  const removedIndex = hasAI ? 5 : 4;
  return page > removedIndex ? page - 1 : page;
}

// Both the contribution and credit pages are one-way submission boundaries.
export function canReturnToPreviousSurveyPage(page: number): boolean {
  return page > 2;
}
