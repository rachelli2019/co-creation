import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {orderSurveyPages} from '../src/surveyOrder.ts';
import {surveyPages} from '../src/surveyQuestions.ts';

const ids = pages => pages.map(p => p.id);
const contributionIDs = ['idea_contribution', 'writing_contribution'];
const expectedPages = ['contributions', 'experience', 'trust', 'metacognition', 'ai_literacy', 'attitudes', 'creative_writing'];

test('the two contribution questions precede the credit question, in a stable randomized order', () => {
  assert.deepEqual(ids(surveyPages), expectedPages);
  const base = '00000000-0000-4000-8000-00000000000';
  const counts = [0, 0];
  for (let digit = 0; digit < 16; digit++) {
    const session = base + digit.toString(16);
    const pages = orderSurveyPages(surveyPages, session);
    assert.deepEqual(ids(pages), expectedPages);
    assert.deepEqual(pages.slice(1), surveyPages.slice(1));
    assert.deepEqual(ids(pages[0].questions), digit % 2 ? [...contributionIDs].reverse() : contributionIDs);
    assert.deepEqual(orderSurveyPages(surveyPages, session), pages);
    counts[digit % 2]++;
  }
  assert.deepEqual(counts, [8, 8]);
  assert.deepEqual(ids(surveyPages[0].questions), contributionIDs);
  for (let i = 0; i < 20; i++) {
    const session = randomUUID();
    assert.deepEqual(orderSurveyPages(surveyPages, session), orderSurveyPages(surveyPages, session));
  }
  assert.ok(surveyPages[1].questions.some(q => q.id === 'credit'));
});

test('both contribution scales have the requested wording and fixed high-to-low human response order', () => {
  const [idea, writing] = surveyPages[0].questions;
  assert.equal(idea.text, 'Where did the ideas in your final story come from?');
  assert.deepEqual(idea.labels, ['Entirely from me', 'Mostly from me', 'About equally from me and the AI writing assistant', 'Mostly from the AI writing assistant', 'Entirely from the AI writing assistant']);
  assert.equal(writing.text, 'How much of the writing of your final story did you do yourself?');
  assert.deepEqual(writing.labels, ['All of it', 'Most of it', 'About half of it', 'A little of it', 'None of it']);
  for (const q of [idea, writing]) {
    assert.equal(q.min, 1);
    assert.equal(q.max, 5);
    assert.equal(q.choiceLayout, 'vertical');
  }
});
