// Survey pages are shown in a fixed order (AI writing items first, then general AI items).
// Earlier versions randomized blocks per session; pageOrder is still saved with each response.
export function orderSurveyPages<T extends {id: string}>(pages: readonly T[], _sessionId: string): T[] {
  return [...pages];
}
