import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {orderSurveyPages, migrateSurveyPageV26, migrateSurveyPageV27, canReturnToPreviousSurveyPage} from '../src/surveyOrder.ts';
import {surveyPages} from '../src/surveyQuestions.ts';

const ids = pages => pages.map(p => p.id);
const contributionIDs = ['idea_contribution', 'writing_contribution'];
const expectedPages = ['contributions', 'credit', 'experience', 'trust', 'metacognition', 'attitudes', 'creative_writing'];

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
  assert.deepEqual(ids(surveyPages[1].questions), ['credit']);
  assert.deepEqual(ids(surveyPages[2].questions), ['ai_writing_familiarity', 'ai_strategy']);
});

test('v28 drops exactly the retired general AI familiarity/literacy IDs and migrates old literacy-page positions',()=>{
  const questionIds=surveyPages.flatMap(p=>ids(p.questions));
  for(const id of ['ai_familiarity','ai_literacy_1','ai_literacy_2','ai_literacy_3','ai_literacy_6'])assert.ok(!questionIds.includes(id));
  assert.ok(questionIds.includes('ai_writing_familiarity'));
  assert.equal(questionIds.length,21);
  assert.deepEqual(Array.from({length:9},(_,page)=>migrateSurveyPageV27(page,true)),[0,1,2,3,4,5,5,6,7]);
  assert.deepEqual(Array.from({length:8},(_,page)=>migrateSurveyPageV27(page,false)),[0,1,2,3,4,4,5,6]);
});

test('v29 removes writing course/workshop history but keeps comfort and experience frequency',()=>{
  const creative=surveyPages.find(p=>p.id==='creative_writing');
  assert.deepEqual(ids(creative.questions),['creative_writing_comfort','creative_writing_experience_frequency']);
  assert.ok(!surveyPages.flatMap(p=>ids(p.questions)).includes('creative_writing_courses'));
});

test('the credit page is a separate one-way boundary and old saved positions migrate', () => {
  for (let oldPage=0; oldPage<=7; oldPage++) assert.equal(migrateSurveyPageV26(oldPage),oldPage<2?oldPage:oldPage+1);
  for (let page=0; page<=2; page++) assert.equal(canReturnToPreviousSurveyPage(page),false);
  assert.equal(canReturnToPreviousSurveyPage(3),true);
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
