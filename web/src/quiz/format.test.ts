import { describe, expect, it } from 'vitest';
import type { Translations } from '../shared/boot';
import {
  answerParts,
  fileName,
  fillText,
  formatTimer,
  generateRequestToken,
  isImagePath,
  makeRelativePath,
  pendingReviewNotice,
  pointsBadgeText,
  progressPercent,
  questionDisplay,
} from './format';

const T = { points_2_4: 'бали', points_other: 'балів', no_question_content: 'No content' } as Translations;

describe('paths', () => {
  it('makes quiz paths relative, for the tunnel prefix', () => {
    expect(makeRelativePath('/imgs/a.png')).toBe('imgs/a.png');
    expect(makeRelativePath('imgs/a.png')).toBe('imgs/a.png');
    expect(makeRelativePath(undefined)).toBe('');
  });
  it('treats only text that starts with "/" as an image path', () => {
    expect(isImagePath('/imgs/a.png')).toBe(true);
    expect(isImagePath('A')).toBe(false);
    expect(isImagePath(5)).toBe(false);
  });
  it('takes the last part of a path', () => {
    expect(fileName('/attach/data.xlsx')).toBe('data.xlsx');
  });
});

describe('formatTimer', () => {
  it('rounds seconds up and writes M:SS', () => {
    expect(formatTimer(65)).toBe('1:05');
    expect(formatTimer(0.2)).toBe('0:01');
    expect(formatTimer(600)).toBe('10:00');
  });
  it('never goes below 0:00', () => {
    expect(formatTimer(0)).toBe('0:00');
    expect(formatTimer(-3)).toBe('0:00');
  });
});

describe('texts', () => {
  it('fills placeholders', () => {
    expect(fillText('Question {n} of {m}', { n: 2, m: 5 })).toBe('Question 2 of 5');
  });
  it('picks the Ukrainian plural for 2, 3 and 4 points', () => {
    expect(pointsBadgeText(2, T)).toBe('🏆 2 бали');
    expect(pointsBadgeText(4, T)).toBe('🏆 4 бали');
    expect(pointsBadgeText(5, T)).toBe('🏆 5 балів');
    expect(pointsBadgeText(0.5, T)).toBe('🏆 0.5 балів');
    expect(pointsBadgeText(2.5, T)).toBe('🏆 2.5 балів');
  });
  it('computes the progress bar width', () => {
    expect(progressPercent(0, 4)).toBe(25);
    expect(progressPercent(3, 4)).toBe(100);
  });
});

describe('answerParts', () => {
  it('splits several answers at "|"', () => {
    expect(answerParts('Red | Blue')).toEqual({ multiple: true, parts: [{ text: 'Red' }, { text: 'Blue' }] });
  });
  it('shows image answers as images', () => {
    expect(answerParts('/imgs/a.png')).toEqual({ multiple: false, parts: [{ image: 'imgs/a.png' }] });
    expect(answerParts('/imgs/a.png | B')).toEqual({ multiple: true, parts: [{ image: 'imgs/a.png' }, { text: 'B' }] });
  });
  it('shows nothing for an empty answer', () => {
    expect(answerParts('')).toEqual({ multiple: false, parts: [] });
    expect(answerParts(undefined)).toEqual({ multiple: false, parts: [] });
  });
  it('keeps tags as text', () => {
    expect(answerParts('<b>x</b>')).toEqual({ multiple: false, parts: [{ text: '<b>x</b>' }] });
  });
});

describe('questionDisplay', () => {
  it('shows text, image and file', () => {
    expect(questionDisplay('Q?', '/imgs/q.png', '/attach/f.txt', T)).toEqual({
      text: 'Q?',
      image: 'imgs/q.png',
      file: { href: 'attach/f.txt', name: 'f.txt' },
      fallback: null,
    });
  });
  it('falls back to the raw value or a text when nothing can be shown', () => {
    expect(questionDisplay('', 'imgs/q.png', null, T).fallback).toBe('imgs/q.png');
    expect(questionDisplay('', null, null, T).fallback).toBe('No content');
  });
});

describe('generateRequestToken', () => {
  it('makes 32 hex characters, different each time', () => {
    const a = generateRequestToken();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(generateRequestToken()).not.toBe(a);
  });
});

describe('pendingReviewNotice', () => {
  const texts = { pending_review_notice: 'Not checked yet: {n}.', pending_review_done: 'All checked.' } as Translations;

  it('counts the waiting answers', () => {
    expect(pendingReviewNotice(2, false, texts)).toEqual({ kind: 'waiting', text: 'Not checked yet: 2.' });
  });

  it('says "all checked" only after a waiting answer was seen', () => {
    expect(pendingReviewNotice(0, true, texts)).toEqual({ kind: 'done', text: 'All checked.' });
    expect(pendingReviewNotice(0, false, texts)).toBeNull();
    expect(pendingReviewNotice(undefined, false, texts)).toBeNull();
  });
});
