// Generates, from the current study code:
//   docs/models-and-prompts.md  - the LLM prompts and models
//   docs/survey.md           - the full post-task survey
// Usage (from website/): node scripts/export-docs.mjs           -> writes the file
//                        node scripts/export-docs.mjs --check   -> exits 1 if either file is out of date
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {WRITING_PROMPT} from '../server/writing-prompt.mjs';
import {NOUNS, NOUN_PROMPT, NOUN_PROMPT_VERSION} from '../server/random-noun.mjs';
import {RECALL_PROMPT, RECALL_PROMPT_VERSION, RECALL_CATEGORIES, RECALL_FORMAT_INSTRUCTIONS} from '../server/recall-prompt.mjs';
import {RECALL_MODEL} from '../server/recall.mjs';
import {COMMITMENT_MODEL, COMMITMENT_PROMPT_VERSION, SAMPLE_SIZE} from '../server/commitments.mjs';
import {WRITING_MODEL} from '../server/study.mjs';
import {surveyPages, CREDIT_TEXT} from '../src/surveyQuestions.ts';
import {COMMITMENT_INTRO, COMMITMENT_OPTIONS, COMMITMENT_QUESTION} from '../src/commitmentQuestions.ts';

const out = fileURLToPath(new URL('../../docs/models-and-prompts.md', import.meta.url));
// Attribution method prompts live verbatim in prompts/attribution-method/ (copied from IdeaAttribution/prompts/method_final).
const attributionDir = new URL('../../prompts/attribution-method/', import.meta.url);
const attributionModels = JSON.parse(readFileSync(new URL('models.json', attributionDir), 'utf8'));
const promptFile = name => readFileSync(new URL(name, attributionDir), 'utf8').replace(/\n+$/, '');
// Fence long enough to contain any backtick runs inside the prompt (the DAG user prompt has its own ``` blocks).
const fenced = text => { const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(m => m[0].length + 1))); return `${fence}text\n${text}\n${fence}`; };
const attributionStep = (title, key, runtimeNote) => { const step = attributionModels[key]; return `### ${title}

Model: \`${step.model}\`

${runtimeNote}

System prompt (\`prompts/attribution-method/${step.system}\`):

${fenced(promptFile(step.system))}

User prompt (\`prompts/attribution-method/${step.user}\`):

${fenced(promptFile(step.user))}`; };
const block = text => '```text\n' + text + '\n```';
// The user message exactly as sent: placeholders filled with the labeled outline and final story.
const recallUser = RECALL_PROMPT.replace('[BRAINSTORM]', '<brainstorm>\n{participant outline, one line per filled field: Quick ideas / Main character / Setting / Conflict / Resolution / Plot}\n</brainstorm>').replace('[STORY]', '<story>\n{participant final story}\n</story>');

const doc = `# LLM prompts and models

## 1. Writing assistant — EARLY, LATE and CONTINUOUS conditions

Model: \`${WRITING_MODEL}\` (OpenAI Chat Completions, reasoning effort low)

System prompt:

${block(WRITING_PROMPT)}

## 2. Writing assistant — CONTINUOUS-RANDOM condition

Model: \`${WRITING_MODEL}\` (OpenAI Chat Completions, reasoning effort low)

System prompt (version \`${NOUN_PROMPT_VERSION}\`); \`{noun}\` is one noun assigned at random per participant from the list below:

${block(NOUN_PROMPT)}

Nouns (${NOUNS.length}): ${NOUNS.join(', ')}

In both writing-assistant conditions the participant's messages are the user turns, sent after the system prompt together with the earlier turns of the conversation.

## 3. Recall quiz

Model: \`${RECALL_MODEL}\` (OpenAI Chat Completions, reasoning effort low, structured JSON output)

Version ${RECALL_PROMPT_VERSION} uses the original five-question difficulty, with no easy/difficult split. The stored participant brainstorm is included as context so questions avoid its details where possible. The application adds “None of the above” as the fifth choice for each question.

System prompt (version \`${RECALL_PROMPT_VERSION}\`):

${block(`${RECALL_FORMAT_INSTRUCTIONS}\nCategories: ${RECALL_CATEGORIES.join(', ')}`)}

User prompt:

${block(recallUser)}

## 4. Attribution Method

${attributionStep('4a. Idea extraction (online, before idea attribution questionnaire)', 'idea_extraction', `Survey v26 runs this exact prompt on the immutable final story alone using \`${COMMITMENT_MODEL}\` (OpenAI Chat Completions, reasoning effort low, structured JSON output). Prompt version (SHA-256 of the two prompt templates): \`${COMMITMENT_PROMPT_VERSION}\`. The full six-field output is stored in \`recall_generations.commitment_extraction.commitments\` for reuse in offline DAG construction; ${SAMPLE_SIZE} commitments are sampled uniformly without replacement in a random presentation order. They are not revealed until the recall quiz has been submitted.`)}

${attributionStep('4b. Graph construction (offline)', 'graph_construction', 'Use the stored online commitment extraction unchanged, retaining its original commitment IDs. The participant questionnaire does not run or depend on this DAG construction.')}
`;
const surveyOut = fileURLToPath(new URL('../../docs/survey.md', import.meta.url));
// Extra text displayed with the credit question, read from the component so it stays in sync.
const surveySource = readFileSync(fileURLToPath(new URL('../src/PostTaskSurvey.tsx', import.meta.url)), 'utf8');
const surveyVersion = surveySource.match(/const SURVEY_VERSION = '([^']+)'/)[1];
const plainText = html => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const creditExtras = ['Rate from 0 to 100', '<strong>Bonus:</strong>'].map(marker => plainText(surveySource.match(new RegExp(`<p[^>]*>(${marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*?)</p>`))[1]));
const scale = q => q.kind === 'credit' ? '0–100 (0 = you deserve none of the credit, 50 = equal credit, 100 = you deserve all the credit)'
  : q.kind === 'text' ? 'Free text'
  : q.choices ? q.choices.map(c => `"${c}"`).join(' / ')
  : `${q.min}–${q.max}: ${q.labels.map((l, i) => `${q.min + i} = ${l}`).join(', ')}`;
const question = q => {
  const lines = [`- **\`${q.id}\`**${q.aiOnly ? ' *(AI conditions only)*' : ''}`];
  if (q.id === 'credit') lines.push(`  - Unprimed (random half): ${CREDIT_TEXT.unprimed}`, `  - Idea-primed (random half): ${CREDIT_TEXT.idea_primed}`, ...creditExtras.map(t => `  - Also shown: ${t}`));
  else if (q.id === 'ai_strategy') lines.push(`  - ${q.text}`, '  - In the CONTINUOUS and CONTINUOUS-RANDOM conditions this is asked twice, once per draft: "What was your strategy in using the AI writing assistant during the rough draft section?" (`ai_strategy_rough`) and "...during the final draft section?" (`ai_strategy_final`). In EARLY / LATE it is asked once for the draft with AI.');
  else lines.push(`  - ${q.text}`);
  if (q.description) lines.push(`  - Note shown: ${q.description}`);
  lines.push(`  - Response: ${scale(q)}`);
  return lines.join('\n');
};
const surveyDoc = `# Post-task survey (version ${surveyVersion})

Pages appear in this fixed order; every question on a page must be answered to continue. The two contribution questions on page 1 appear in a randomized order (50/50 per participant, stable across reloads and independent of credit wording), with response options in the order shown below. Page 2 contains only the randomized general credit question, before familiarity and strategy questions. After submitting each of the first two pages, participants cannot return to it. The full survey record includes both raw responses, the question order, and the page-1 submission timestamp. Questions marked *AI conditions only* are not shown to participants without an AI writing assistant. The five-question recall quiz follows the survey, and the idea attribution questions follow the submitted recall quiz.

${surveyPages.map((page, i) => [
  `## Page ${i + 1}: ${page.title} (\`${page.id}\`)`,
  page.aiIntro ? `Instructions shown (AI conditions): ${page.aiIntro}\n\nInstructions shown (no AI): ${page.intro}` : `Instructions shown: ${page.intro || 'Please answer the following questions about your experience.'}`,
  page.questions.map(question).join('\n'),
].join('\n\n')).join('\n\n')}

## After the survey: Recall quiz

Instructions shown: Answer these questions from memory. Choose one answer for each question.

Five multiple-choice recall questions (one each in: ${RECALL_CATEGORIES.join(', ')}), generated with recall prompt version ${RECALL_PROMPT_VERSION} (see [models-and-prompts.md](models-and-prompts.md)). Questions test explicit facts in the final story and avoid details or ideas present in the saved brainstorm where possible. No easy/difficult split. Each question has four generated options plus “None of the above”.

Bonus: You will earn an extra **$0.10 for each correct answer**, up to **$0.50** for all five questions.

Participants must select one answer per question and submit the quiz before seeing the idea attribution questionnaire. Recall responses are scored and locked server-side before progressing.

## After the recall quiz: Ideas in your story

The five recall answers must be submitted and locked before seeing any ideas. The canonical commitment extraction prompt (see [models-and-prompts.md](models-and-prompts.md)) runs independently on the saved final story alone using GPT-6.2-Sol. ${SAMPLE_SIZE} commitments are sampled uniformly without replacement, in random presentation order (all available commitments if fewer than ${SAMPLE_SIZE}). No attribution DAG is constructed online. The full extraction, IDs, prompt version, model and sample are retained; the final questionnaire is unscored and does not change the recall bonus.

Instructions shown: ${COMMITMENT_INTRO}

Each question displays: In your final story: [extracted commitment]

**${COMMITMENT_QUESTION}**

${COMMITMENT_OPTIONS.map(o=>`- ${o.text} (\`${o.id}\`)`).join('\n')}

If extraction fails, times out, or returns no commitments, the participant can finish with an explicit unavailable record rather than lose their recall bonus.

Storage: The complete extraction and sampled commitment IDs are stored under \`recall_generations.commitment_extraction\`. The participant's responses with commitment IDs, presentation order, sampling policy, status, and submission timestamp are stored under \`recall_generations.commitment_attribution\` and copied into \`submissions.survey_responses.commitmentAttribution\`. Use the stored extraction for the offline attribution DAG.

## Revision history (researcher-facing; not shown to participants)

### Version 29 — remove creative writing course/workshop history

Removed \`creative_writing_courses\` (“Have you ever taken a creative writing course or workshop?”; options: No / Yes, one / Yes, two or more). This reduces redundancy with creative writing experience frequency. Retained \`creative_writing_comfort\` and \`creative_writing_experience_frequency\`. The page remains in the same position; older submitted surveys retain their original responses, and new v29 submissions omit this item.

### Version 28 — reduce survey length

Removed the general AI familiarity question and the entire general AI literacy block to reduce participant burden and retain the more task-relevant, writing-specific familiarity measure. Five items were removed from v27:

| Retired response ID | Previous question wording |
| --- | --- |
| \`ai_familiarity\` | How familiar are you with using AI for general tasks? |
| \`ai_literacy_1\` | Use AI to improve your productivity. |
| \`ai_literacy_2\` | Direct the AI so that you obtain the output that you seek. |
| \`ai_literacy_3\` | Build upon and complement the AI’s output. |
| \`ai_literacy_6\` | Use AI to improve the quality of your decisions or work. |

The four literacy items previously shared the prompt “How would you rate your ability to do the following when using **AI for general tasks**?” and the 1–5 scale from Very poor to Excellent. The general familiarity item used a 1–5 scale from Not at all familiar to Extremely familiar. No replacement items were added.

Retained: writing-specific AI familiarity (\`ai_writing_familiarity\`), AI usage strategy, metacognition, trust, AI attitudes, creative writing experience, credit, recall, and idea attribution. Earlier submitted surveys retain their original responses and version. New v28 submissions omit the retired fields, including when resuming an older unfinished survey.

### Version 27 — isolate general credit

Moved the general credit question to its own page immediately after the two contribution questions. Both pages are locked after submission. Credit wording randomization, response scale, and bonus remain unchanged.
`;
const files = [[out, doc], [surveyOut, surveyDoc]];
if (process.argv.includes('--check')) {
  const stale = files.filter(([f, text]) => { try { return readFileSync(f, 'utf8') !== text; } catch { return true; } });
  if (stale.length) { console.error(`Out of date: ${stale.map(([f]) => f.split('/docs/')[1]).join(', ')}. Run: node scripts/export-docs.mjs`); process.exit(1); }
  console.log('docs are up to date');
} else for (const [f, text] of files) { writeFileSync(f, text); console.log(`Wrote ${f}`); }
