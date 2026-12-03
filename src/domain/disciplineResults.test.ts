import { describe, it, expect } from 'vitest';
import { resolveCompletedDiscipline } from './disciplineResults';
import { isStoppedEarly } from './roundPlacings';
import { playedDiscipline } from './__fixtures__/playedDiscipline';

describe('resolveCompletedDiscipline', () => {
  it('is null until the discipline is complete', () => {
    expect(resolveCompletedDiscipline(playedDiscipline(8, { phase: 'finals' }))).toBeNull();
  });

  // 24 and 25 teams seed Round 2 by label only (blank positionCode).
  it.each([8, 24, 25])('resolves both teams of every final with %i teams', (count) => {
    const { finals } = resolveCompletedDiscipline(playedDiscipline(count))!;
    expect(finals.every((f) => f.homeSlot !== null && f.awaySlot !== null)).toBe(true);
  });

  // v2 9 teams has no finals, so "every final scored" says nothing: a round
  // stopped part way through must still read as unfinished (stopped early).
  describe('a format without finals (v2 9 teams)', () => {
    it('resolves once every race is scored', () => {
      const result = resolveCompletedDiscipline(playedDiscipline(9, {}, 'v2'));
      expect(result).not.toBeNull();
      expect(result!.finals).toEqual([]);
    });

    it.each([
      ['mid Round 1', 4],
      ['mid Round 2', 12],
      ['one Round 2 race short', 17],
    ])('is null when stopped %s', (_, racesRun) => {
      const played = playedDiscipline(9, {}, 'v2');
      expect(played.scores).toHaveLength(18);
      const stopped = { ...played, scores: played.scores.slice(0, racesRun) };
      expect(resolveCompletedDiscipline(stopped)).toBeNull();
      expect(isStoppedEarly(stopped)).toBe(true);
    });
  });
});
