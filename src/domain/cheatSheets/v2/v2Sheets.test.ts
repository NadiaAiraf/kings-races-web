// The generated v2 race sheets against the seed-level parse of
// full-race-sheets-v2.xlsx (golden), plus structural checks on every format.
import { describe, expect, it } from 'vitest';
import type { Score, TeamStanding, TournamentStructure } from '../../types';
import { calculateAllGroupStandings } from '../../groupCalculations';
import { calculateGroupStandings } from '../../scoring';
import { resolveR2GroupTeams } from '../../r2Seeding';
import { resolveFinalsRef } from '../../finalsSeeding';
import { NO_TIEBREAKS } from '../../../hooks/groupOrder';
import sheetData from '../__fixtures__/v2SheetData.json';
import { CHEAT_SHEETS_V2, PLACING_REFS_V2, R2_RACE_ORDER_V2, RACE_ORDER_BLOCKS_V2 } from './index';

interface SheetData {
  groups: { letter: string; seeds: number[] }[];
  r1Races: [number, number][];
  r1Blocks: number[];
  r2Groups: { groupNum: string; entries: { letter: string; positionCode: string; label: string }[] }[];
  r2Order: [string, string][];
  r2Blocks: number[];
  finals: { label: string; homeRef: string; awayRef: string }[];
  places: { place: number; ref: string }[];
}

const SHEETS = sheetData as unknown as Record<string, SheetData>;
const COUNTS = Array.from({ length: 28 }, (_, i) => i + 3);
const REF = /^(Winner|Second|Third|Fourth|Fifth|Sixth) Group ([A-Z]|[IVX]+)$/;
const POSITION: Record<string, number> = { Winner: 1, Second: 2, Third: 3, Fourth: 4, Fifth: 5, Sixth: 6 };

const pairKey = (a: number | string, b: number | string) => [a, b].sort().join('|');

/** Slot -> seed (1-based) for a structure. */
function seedOf(structure: TournamentStructure) {
  const map = new Map(structure.seedMap.map((slot, i) => [slot, i + 1]));
  return (slot: number) => map.get(slot)!;
}

const homeWins = (raceId: string, homeSlot: number, awaySlot: number): Score => ({
  raceId,
  homeSlot,
  awaySlot,
  homeOutcome: 'win',
  awayOutcome: 'loss',
});

/** R1 and R2 standings of a v2 format where the home team wins every race. */
function play(structure: TournamentStructure) {
  const r1Scores = structure.roundOneRaces.map((r) => homeWins(`r1-${r.raceNum}`, r.homeSlot, r.awaySlot));
  const r1Standings = calculateAllGroupStandings(r1Scores, structure.groups);
  let r2Standings: Record<string, TeamStanding[]> | null = null;
  if (structure.roundTwoGroups?.length) {
    r2Standings = {};
    for (const group of structure.roundTwoGroups) {
      const slots = resolveR2GroupTeams(group, r1Standings, NO_TIEBREAKS);
      const scores = group.races.map((r) =>
        homeWins(`r2-${group.groupNum}-${r.raceNum}`, slots[r.homeLetter]!, slots[r.awayLetter]!)
      );
      r2Standings[group.groupNum] = calculateGroupStandings(
        scores,
        Object.values(slots).filter((s): s is number => s !== null)
      );
    }
  }
  return { r1Standings, r2Standings };
}

describe('v2 race sheets', () => {
  it('has a sheet for every team count from 3 to 30 and no other', () => {
    expect(Object.keys(CHEAT_SHEETS_V2).map(Number).sort((a, b) => a - b)).toEqual(COUNTS);
    expect(Object.keys(SHEETS).map(Number).sort((a, b) => a - b)).toEqual(COUNTS);
  });

  for (const n of COUNTS) {
    describe(`${n} teams`, () => {
      const structure = CHEAT_SHEETS_V2[n];
      const sheet = SHEETS[String(n)];
      const seed = seedOf(structure);
      const r2Groups = structure.roundTwoGroups ?? [];

      // ------------------------------------------------------------ golden
      it('matches the sheet: groups and seed placement', () => {
        expect(structure.groups.map((g) => ({ letter: g.letter, seeds: g.teamSlots.map(seed) }))).toEqual(
          sheet.groups
        );
      });

      it('matches the sheet: Round 1 order and lanes', () => {
        expect(structure.roundOneRaces.map((r) => [seed(r.homeSlot), seed(r.awaySlot)])).toEqual(sheet.r1Races);
        expect(structure.roundOneRaces.map((r) => r.raceNum)).toEqual(sheet.r1Races.map((_, i) => i + 1));
      });

      it('matches the sheet: Round 2 groups', () => {
        expect(
          r2Groups.map((g) => ({
            groupNum: g.groupNum,
            entries: g.seedingEntries.map(({ letter, positionCode, label }) => ({ letter, positionCode, label })),
          }))
        ).toEqual(sheet.r2Groups);
      });

      it('matches the sheet: Round 2 order and lanes', () => {
        expect(R2_RACE_ORDER_V2[n] ?? []).toEqual(sheet.r2Order);
        // Each group's races are the running order's races of that group, in order.
        for (const g of r2Groups) {
          const letters = new Set(g.seedingEntries.map((e) => e.letter));
          const inGroup = sheet.r2Order.filter(([h]) => letters.has(h));
          expect(g.races.map((r) => [r.homeLetter, r.awayLetter])).toEqual(inGroup);
          expect(g.races.map((r) => r.raceNum)).toEqual(inGroup.map((_, i) => i + 1));
        }
      });

      it('matches the sheet: finals, straight places and blocks', () => {
        expect(structure.finals).toEqual(sheet.finals);
        expect(PLACING_REFS_V2[n] ?? []).toEqual(sheet.places);
        expect(RACE_ORDER_BLOCKS_V2[n]).toEqual({ r1: sheet.r1Blocks, r2: sheet.r2Blocks });
      });

      // ------------------------------------------------------------ structural
      it('is marked v2 with counts that match its races', () => {
        expect(structure.teamCount).toBe(n);
        expect(structure.formatVersion).toBe('v2');
        expect(structure.roundOneRaceCount).toBe(structure.roundOneRaces.length);
        if (r2Groups.length) {
          expect(structure.roundTwoRaceCount).toBe(r2Groups.reduce((sum, g) => sum + g.races.length, 0));
        } else {
          expect(structure.roundTwoGroups).toBeUndefined();
          expect(structure.roundTwoRaceCount).toBeUndefined();
        }
      });

      it('has a seedMap that is a permutation of the group slots', () => {
        const slots = structure.groups.flatMap((g) => g.teamSlots).sort((a, b) => a - b);
        expect([...structure.seedMap].sort((a, b) => a - b)).toEqual(slots);
        expect(slots).toHaveLength(n);
      });

      it('runs every Round 1 race within one group, each pair the expected number of times', () => {
        const groupOf = new Map(structure.groups.flatMap((g) => g.teamSlots.map((s) => [s, g.letter])));
        const counts = new Map<string, number>();
        for (const r of structure.roundOneRaces) {
          expect(groupOf.get(r.homeSlot)).toBe(groupOf.get(r.awaySlot));
          const key = pairKey(r.homeSlot, r.awaySlot);
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        let expectedTotal = 0;
        for (const g of structure.groups) {
          const want = g.teamSlots.length === 2 ? 3 : n === 3 || n === 4 ? 2 : 1;
          for (let i = 0; i < g.teamSlots.length; i++) {
            for (let j = i + 1; j < g.teamSlots.length; j++) {
              expect(counts.get(pairKey(g.teamSlots[i], g.teamSlots[j]))).toBe(want);
              expectedTotal += want;
            }
          }
        }
        expect(structure.roundOneRaces).toHaveLength(expectedTotal);
      });

      if (r2Groups.length) {
        it('sends every Round 1 place to Round 2 exactly once', () => {
          const codes = r2Groups.flatMap((g) => g.seedingEntries.map((e) => e.positionCode)).sort();
          const expected = structure.groups
            .flatMap((g) => g.teamSlots.map((_, i) => `${g.letter}${i + 1}`))
            .sort();
          expect(codes).toEqual(expected);
          const letters = r2Groups.flatMap((g) => g.seedingEntries.map((e) => e.letter));
          expect(new Set(letters).size).toBe(letters.length);
        });

        it('runs every Round 2 race within one group, each pair the expected number of times', () => {
          for (const g of r2Groups) {
            const letters = g.seedingEntries.map((e) => e.letter);
            const counts = new Map<string, number>();
            for (const r of g.races) {
              expect(letters).toContain(r.homeLetter);
              expect(letters).toContain(r.awayLetter);
              const key = pairKey(r.homeLetter, r.awayLetter);
              counts.set(key, (counts.get(key) ?? 0) + 1);
            }
            const want = letters.length === 2 ? 3 : 1;
            for (let i = 0; i < letters.length; i++) {
              for (let j = i + 1; j < letters.length; j++) {
                expect(counts.get(pairKey(letters[i], letters[j]))).toBe(want);
              }
            }
          }
        });

        it('has a running order covering every Round 2 race once', () => {
          const order = R2_RACE_ORDER_V2[n];
          expect(order).toHaveLength(structure.roundTwoRaceCount!);
          const remaining = r2Groups.flatMap((g) => g.races.map((r) => pairKey(r.homeLetter, r.awayLetter)));
          for (const [h, a] of order) {
            const i = remaining.indexOf(pairKey(h, a));
            expect(i).toBeGreaterThanOrEqual(0);
            remaining.splice(i, 1);
          }
          expect(remaining).toEqual([]);
        });
      }

      it('has blocks that add up to the race counts', () => {
        const blocks = RACE_ORDER_BLOCKS_V2[n];
        expect(blocks.r1.reduce((a, b) => a + b, 0)).toBe(structure.roundOneRaceCount);
        expect(blocks.r2.reduce((a, b) => a + b, 0)).toBe(structure.roundTwoRaceCount ?? 0);
      });

      it('decides every place 1..N exactly once, by finals or straight from a group', () => {
        const places = [
          ...structure.finals.flatMap((f) => (f.label.match(/\d+/g) ?? []).map(Number)),
          ...(PLACING_REFS_V2[n] ?? []).map((p) => p.place),
        ].sort((a, b) => a - b);
        expect(places).toEqual(Array.from({ length: n }, (_, i) => i + 1));
        expect(structure.finals.every((f) => f.optional === undefined)).toBe(true);
        if (n === 9) expect(structure.finals).toEqual([]);
      });

      it('names last-round group positions in canonical refs that resolve to every team once', () => {
        const refs = [
          ...structure.finals.flatMap((f) => [f.homeRef, f.awayRef]),
          ...(PLACING_REFS_V2[n] ?? []).map((p) => p.ref),
        ];
        const sizes = new Map<string, number>(
          r2Groups.length
            ? r2Groups.map((g) => [g.groupNum, g.seedingEntries.length])
            : structure.groups.map((g) => [g.letter, g.teamSlots.length])
        );
        const { r1Standings, r2Standings } = play(structure);
        const slots = refs.map((ref) => {
          const m = REF.exec(ref);
          expect(m, ref).not.toBeNull();
          const [, word, id] = m!;
          // Refs name the last round's groups: never an R1 group I/V/X
          // when Round 2 exists, and never a roman numeral without it.
          expect(sizes.has(id), ref).toBe(true);
          if (!r2Groups.length) expect(id).not.toMatch(/^[IVX]+$/);
          expect(POSITION[word]).toBeLessThanOrEqual(sizes.get(id)!);
          return resolveFinalsRef(ref, r2Standings, r1Standings, NO_TIEBREAKS);
        });
        expect(slots.every((s) => s !== null)).toBe(true);
        expect([...slots].sort((a, b) => a! - b!)).toEqual([...structure.seedMap].sort((a, b) => a - b));
      });
    });
  }
});
