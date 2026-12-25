export const COMMITMENT_QUESTION = 'How did this idea develop?';
export const COMMITMENT_INTRO = 'For each idea from your final story, choose the answer that best describes how it developed. Think about who shaped the content of the idea, not simply who wrote the words.';
export const COMMITMENT_OPTIONS = [
  {id: 'human_human', text: 'I came up with and developed the idea myself.'},
  {id: 'human_ai', text: 'I provided the initial direction, and the AI writing assistant developed it.'},
  {id: 'ai_human', text: 'The AI writing assistant provided the initial direction, and I developed it.'},
  {id: 'ai_ai', text: 'The AI writing assistant came up with and developed the idea.'},
  {id: 'joint', text: "We developed the idea together in a way that's difficult to separate."},
  {id: 'dont_remember', text: "I don't remember."},
] as const;
export type CommitmentResponseId = typeof COMMITMENT_OPTIONS[number]['id'];
export interface CommitmentQuestion {id: string; commitment: string}
export interface CommitmentAttribution {
  version: string; status: 'answered' | 'unavailable'; reason?: string;
  sampledIds: string[]; samplingPolicy: 'uniform_without_replacement';
  answers: {commitmentId: string; response: CommitmentResponseId}[]; submittedAt: string;
}
