import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REEL_EDITS,
  clampTrimRange,
  computeEffectiveReelDuration,
  formatDurationClock,
  getReelFilterCss,
  hasActiveReelTrim,
  normalizeReelEdits,
  parseDurationClockToSec,
  parseHashtags,
} from './reelEditor.ts';

test('clampTrimRange guarantees at least 1s span within total duration', () => {
  assert.deepEqual(clampTrimRange(-5, 0, 20), { trimStart: 0, trimEnd: 1 });
  assert.deepEqual(clampTrimRange(18, 25, 20), { trimStart: 18, trimEnd: 20 });
  assert.deepEqual(clampTrimRange(2, 12.4, 30), { trimStart: 2, trimEnd: 12.4 });
});

test('computeEffectiveReelDuration scales properly by playback speed', () => {
  assert.equal(computeEffectiveReelDuration(0, 20, 2), 10);
  assert.equal(computeEffectiveReelDuration(0, 10, 0.5), 20);
  assert.equal(formatDurationClock(75), '01:15');
  assert.equal(formatDurationClock(3180), '53:00');
  assert.equal(formatDurationClock(3665), '1:01:05');
  assert.equal(parseDurationClockToSec('47:17'), 2837);
  assert.equal(parseDurationClockToSec('1:01:05'), 3665);
});

test('parseHashtags deduplicates and caps hashtags cleanly', () => {
  const tags = parseHashtags('Kigali night #kigali #PKAll #Kigali #fyp #dance');
  assert.deepEqual(tags, ['#kigali', '#PKAll', '#fyp', '#dance']);
});

test('getReelFilterCss and normalizeReelEdits enforce full-length untrimmed defaults', () => {
  assert.equal(DEFAULT_REEL_EDITS.trimEnd, 0);
  assert.notEqual(getReelFilterCss('cyber-green'), 'none');
  const norm = normalizeReelEdits({
    filter: 'warm',
    speed: 1.5,
    overlayText: '  Hello Kigali  ',
    mirrored: true,
    rotationDeg: 90,
    privacy: 'friends',
  });
  assert.equal(norm.filter, 'warm');
  assert.equal(norm.speed, 1.5);
  assert.equal(norm.trimEnd, 0);
  assert.equal(norm.overlayText, 'Hello Kigali');
  assert.equal(norm.mirrored, true);
  assert.equal(norm.rotationDeg, 90);
  assert.equal(norm.privacy, 'friends');
});

test('hasActiveReelTrim prevents cutting off long videos at legacy 30s default', () => {
  assert.equal(hasActiveReelTrim({ trimStart: 0, trimEnd: 0 }, 2836), false);
  assert.equal(hasActiveReelTrim({ trimStart: 0, trimEnd: 30 }, 2836), false);
  assert.equal(hasActiveReelTrim({ trimStart: 0, trimEnd: 2836 }, 2836), false);
  assert.equal(hasActiveReelTrim({ trimStart: 0, trimEnd: 15 }, 60), true);
  assert.equal(hasActiveReelTrim({ trimStart: 10, trimEnd: 30 }, 2836), true);
});

