import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {orderSurveyPages} from '../src/surveyOrder.ts';
import {surveyPages} from '../src/surveyQuestions.ts';

test('survey pages appear in one fixed order: AI writing first, then general AI', () => {
  assert.deepEqual(surveyPages.map(p => p.id), ['experience', 'trust', 'metacognition', 'ai_literacy', 'attitudes', 'creative_writing']);
  for (let i = 0; i < 20; i++) assert.deepEqual(orderSurveyPages(surveyPages, randomUUID()), surveyPages);
});
