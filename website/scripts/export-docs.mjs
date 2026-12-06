// Generates, from the deployed code:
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
import {WRITING_MODEL} from '../server/study.mjs';
import {surveyPages, CREDIT_TEXT} from '../src/surveyQuestions.ts';

const out = fileURLToPath(new URL('../../docs/models-and-prompts.md', import.meta.url));
// Attribution method prompts live verbatim in prompts/attribution-method/ (copied from IdeaAttribution/prompts/method_final).
const attributionDir = new URL('../../prompts/attribution-method/', import.meta.url);
const attributionModels = JSON.parse(readFileSync(new URL('models.json', attributionDir), 'utf8'));
const promptFile = name => readFileSync(new URL(name, attributionDir), 'utf8').replace(/\n+$/, '');
// Fence long enough to contain any backtick runs inside the prompt (the DAG user prompt has its own ``` blocks).
const fenced = text => { const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(m => m[0].length + 1))); return `${fence}text\n${text}\n${fence}`; };
const attributionStep = (title, key) => { const step = attributionModels[key]; return `### ${title}

Model: \`${step.model}\`

System prompt (\`prompts/attribution-method/${step.system}\`):

${fenced(promptFile(step.system))}

User prompt (\`prompts/attribution-method/${step.user}\`):

${fenced(promptFile(step.user))}`; };
const block = text => '```text\n' + text + '\n```';
// The user message exactly as sent: placeholders filled with the labeled outline and the final story.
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

System prompt (version \`${RECALL_PROMPT_VERSION}\`):

${block(`${RECALL_FORMAT_INSTRUCTIONS}\nCategories: ${RECALL_CATEGORIES.join(', ')}`)}

User prompt:

${block(recallUser)}

## 4. Attribution Method

${attributionStep('4a. Idea extraction', 'idea_extraction')}

${attributionStep('4b. Graph construction', 'graph_construction')}
`;
const surveyOut = fileURLToPath(new URL('../../docs/survey.md', import.meta.url));
// Extra text displayed with the credit question, read from the component so it stays in sync.
const surveySource = readFileSync(fileURLToPath(new URL('../src/PostTaskSurvey.tsx', import.meta.url)), 'utf8');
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
const surveyDoc = `# Post-task survey

Pages appear in this fixed order; every question on a page must be answered to continue. Questions marked *AI conditions only* are not shown to participants without an AI writing assistant. The recall quiz follows the survey.

${surveyPages.map((page, i) => [
  `## Page ${i + 1}: ${page.title} (\`${page.id}\`)`,
  page.aiIntro ? `Instructions shown (AI conditions): ${page.aiIntro}\n\nInstructions shown (no AI): ${page.intro}` : `Instructions shown: ${page.intro || 'Please answer the following questions about your experience.'}`,
  page.questions.map(question).join('\n'),
].join('\n\n')).join('\n\n')}
`;
const files = [[out, doc], [surveyOut, surveyDoc]];
if (process.argv.includes('--check')) {
  const stale = files.filter(([f, text]) => { try { return readFileSync(f, 'utf8') !== text; } catch { return true; } });
  if (stale.length) { console.error(`Out of date: ${stale.map(([f]) => f.split('/docs/')[1]).join(', ')}. Run: node scripts/export-docs.mjs`); process.exit(1); }
  console.log('docs are up to date');
} else for (const [f, text] of files) { writeFileSync(f, text); console.log(`Wrote ${f}`); }
