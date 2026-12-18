import assert from 'node:assert/strict';
import test from 'node:test';

import { verificationCopy } from '../src/copy/verification.ts';

test('verification marketing copy stays within the E11.5 scan budget', () => {
  const words = (value: string) => value.trim().split(/\s+/u).length;
  for (const heading of [
    verificationCopy.confirm.body,
    verificationCopy.complete,
    verificationCopy.invalidHeading,
    verificationCopy.referral.label,
    verificationCopy.survey.heading,
    verificationCopy.status.label,
  ]) {
    assert.ok(words(heading) <= 7, heading);
  }
  for (const line of [
    verificationCopy.confirm.next,
    verificationCopy.completeNext,
    verificationCopy.invalid,
  ]) {
    assert.ok(words(line) <= 20, line);
  }
  for (const cardText of [
    verificationCopy.referral.link,
    ...verificationCopy.survey.categoryOptions.map((option) => option.label),
    ...verificationCopy.survey.frequencyOptions.map((option) => option.label),
  ]) {
    assert.ok(words(cardText) <= 15, cardText);
  }
});
