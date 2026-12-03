import { describe, it, expect } from 'vitest';
import { cheatSheetFor, getCheatSheet, isValidTeamCount } from './index';
import { CHEAT_SHEETS_V2 } from './v2';

describe('cheat sheet lookup', () => {
  it('throws for team count below 4', () => {
    expect(() => getCheatSheet(3)).toThrow();
  });
  it('throws for team count above 31', () => {
    expect(() => getCheatSheet(32)).toThrow();
  });
  it('isValidTeamCount returns true for 4-31', () => {
    expect(isValidTeamCount(4)).toBe(true);
    expect(isValidTeamCount(31)).toBe(true);
    expect(isValidTeamCount(16)).toBe(true);
  });
  it('isValidTeamCount returns false outside range', () => {
    expect(isValidTeamCount(3)).toBe(false);
    expect(isValidTeamCount(32)).toBe(false);
    expect(isValidTeamCount(4.5)).toBe(false);
  });
});

describe('cheat sheet structural integrity', () => {
  for (let n = 4; n <= 31; n++) {
    describe(`${n} teams`, () => {
      const sheet = getCheatSheet(n);

      it('has correct teamCount', () => {
        expect(sheet.teamCount).toBe(n);
      });

      it('has non-empty groups', () => {
        expect(sheet.groups.length).toBeGreaterThan(0);
      });

      it('has non-empty Round 1 races', () => {
        expect(sheet.roundOneRaces.length).toBeGreaterThan(0);
      });

      it('Round 1 race count matches expected', () => {
        expect(sheet.roundOneRaces.length).toBe(sheet.roundOneRaceCount);
      });

      it('all R1 race slots are valid group member slots', () => {
        const allSlots = new Set(sheet.groups.flatMap(g => g.teamSlots));
        for (const race of sheet.roundOneRaces) {
          expect(allSlots.has(race.homeSlot)).toBe(true);
          expect(allSlots.has(race.awaySlot)).toBe(true);
        }
      });

      it('no duplicate R1 race numbers', () => {
        const nums = sheet.roundOneRaces.map(r => r.raceNum);
        expect(new Set(nums).size).toBe(nums.length);
      });

      it('every team slot appears in at least one R1 race', () => {
        const racingSlots = new Set<number>();
        for (const race of sheet.roundOneRaces) {
          racingSlots.add(race.homeSlot);
          racingSlots.add(race.awaySlot);
        }
        const allSlots = sheet.groups.flatMap(g => g.teamSlots);
        for (const slot of allSlots) {
          expect(racingSlots.has(slot)).toBe(true);
        }
      });

      if (n >= 7) {
        it('has Round 2 groups for 7+ teams', () => {
          expect(sheet.roundTwoGroups).toBeDefined();
          expect(sheet.roundTwoGroups!.length).toBeGreaterThan(0);
        });

        it('has Round 2 race count for 7+ teams', () => {
          expect(sheet.roundTwoRaceCount).toBeDefined();
          expect(sheet.roundTwoRaceCount).toBeGreaterThan(0);
        });
      }

      it('has finals array', () => {
        expect(sheet.finals).toBeDefined();
      });
    });
  }
});

describe('round 2 group integrity', () => {
  for (let n = 4; n <= 31; n++) {
    const groups = getCheatSheet(n).roundTwoGroups ?? [];
    for (const group of groups) {
      const letters = new Set(group.seedingEntries.map((e) => e.letter));

      it(`${n} teams group ${group.groupNum}: races only use the group's own letters`, () => {
        for (const race of group.races) {
          expect(letters.has(race.homeLetter), `${race.homeLetter} v ${race.awayLetter}`).toBe(true);
          expect(letters.has(race.awayLetter), `${race.homeLetter} v ${race.awayLetter}`).toBe(true);
        }
      });

      if (letters.size >= 3) {
        it(`${n} teams group ${group.groupNum}: plays every pair exactly once`, () => {
          const pairKey = (a: string, b: string) => [a, b].sort().join('|');
          const played = group.races.map((r) => pairKey(r.homeLetter, r.awayLetter)).sort();
          const sorted = [...letters];
          const expected: string[] = [];
          for (let i = 0; i < sorted.length; i++) {
            for (let j = i + 1; j < sorted.length; j++) expected.push(pairKey(sorted[i], sorted[j]));
          }
          expect(played).toEqual(expected.sort());
        });
      }
    }
  }
});

describe('cheat sheet lookup by race sheet version', () => {
  it('defaults to v1.4: the same object as asking for v1.4', () => {
    for (let n = 4; n <= 31; n++) expect(getCheatSheet(n)).toBe(getCheatSheet(n, 'v1.4'));
  });

  it('serves v2 for 3-30 teams', () => {
    for (let n = 3; n <= 30; n++) {
      expect(getCheatSheet(n, 'v2')).toBe(CHEAT_SHEETS_V2[n]);
      expect(getCheatSheet(n, 'v2').formatVersion).toBe('v2');
    }
  });

  it('throws outside the version range, naming the version and range', () => {
    expect(() => getCheatSheet(3)).toThrow('No v1.4 cheat sheet for 3 teams. Valid range: 4-31.');
    expect(() => getCheatSheet(31, 'v2')).toThrow('No v2 cheat sheet for 31 teams. Valid range: 3-30.');
  });

  it('validates team counts per version', () => {
    expect(isValidTeamCount(3, 'v2')).toBe(true);
    expect(isValidTeamCount(30, 'v2')).toBe(true);
    expect(isValidTeamCount(31, 'v2')).toBe(false);
    expect(isValidTeamCount(2, 'v2')).toBe(false);
    expect(isValidTeamCount(3)).toBe(false);
    expect(isValidTeamCount(31)).toBe(true);
  });

  it('cheatSheetFor picks the state version and is null without a sheet', () => {
    expect(cheatSheetFor({ teamCount: 8 })).toBe(getCheatSheet(8));
    expect(cheatSheetFor({ teamCount: 8, formatVersion: 'v2' })).toBe(CHEAT_SHEETS_V2[8]);
    expect(cheatSheetFor({ teamCount: 3 })).toBeNull();
    expect(cheatSheetFor({ teamCount: 3, formatVersion: 'v2' })).toBe(CHEAT_SHEETS_V2[3]);
    expect(cheatSheetFor({ teamCount: 0, formatVersion: 'v2' })).toBeNull();
    expect(cheatSheetFor({ teamCount: 31, formatVersion: 'v2' })).toBeNull();
  });
});

describe('v2 cheat sheet structural integrity', () => {
  for (let n = 3; n <= 30; n++) {
    it(`${n} teams: R1 races use group slots and every team races`, () => {
      const sheet = getCheatSheet(n, 'v2');
      expect(sheet.teamCount).toBe(n);
      expect(sheet.roundOneRaces.length).toBe(sheet.roundOneRaceCount);
      const allSlots = new Set(sheet.groups.flatMap((g) => g.teamSlots));
      const racing = new Set(sheet.roundOneRaces.flatMap((r) => [r.homeSlot, r.awaySlot]));
      expect(racing).toEqual(allSlots);
    });
  }
});
