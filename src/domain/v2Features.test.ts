// Cross-feature checks for v2 formats the v1.4 sheets never had: 3 teams,
// 9 teams with no finals, 5-team Round 1 groups (13, 25, 29), 5-team Round 2
// groups (17, 23, 26, 30) and 30 teams' Round 1 group I.
import { describe, expect, it } from 'vitest';
import type { DisciplineKey, DisciplineState, RaceOutcome, Score } from './types';
import { getCheatSheet } from './cheatSheets';
import { calculateAllGroupStandings } from './groupCalculations';
import { calculateGroupStandings } from './scoring';
import { headToHeadDefault, seedOfSlot } from './headToHead';
import { buildTiebreakRaces, r1Meetings, r2Meetings, tiebreakRacePrefix } from './tiebreakRaces';
import { resolveR2GroupTeams } from './r2Seeding';
import { r2RunningOrder } from './r2RaceOrder';
import { buildPrintRows } from './printRaceList';
import { generateEventCSV } from './csvExport';
import { computeRoundPlacings, roundResults } from './roundPlacings';
import {
  orderRoundRaces,
  raceOrderBlocksFor,
  scheduledRaceIds,
  type CombinedRound,
} from './combinedRaceOrder';
import type { RaceOrderOption } from './raceOrderOption';
import { computeSeasonStandings } from '../seasons/seasonStandings';
import { NO_TIEBREAKS, isValidManualOrder, r2TiebreakKey } from '../hooks/groupOrder';
import { createInitialDisciplines } from '../store/initialState';
import { playedDiscipline } from './__fixtures__/playedDiscipline';

const FORMATS = [3, 9, 13, 17, 23, 25, 26, 29, 30];

/** Small deterministic PRNG (mulberry32) so failures reproduce. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randomScore = (raceId: string, homeSlot: number, awaySlot: number, next: () => number): Score => {
  const outcomes: [RaceOutcome, RaceOutcome] = next() < 0.5 ? ['win', 'loss'] : ['loss', 'win'];
  return { raceId, homeSlot, awaySlot, homeOutcome: outcomes[0], awayOutcome: outcomes[1] };
};

const notRun = (raceId: string, homeSlot: number, awaySlot: number): Score => ({
  raceId,
  homeSlot,
  awaySlot,
  homeOutcome: 'not-run',
  awayOutcome: 'not-run',
});

describe.each(FORMATS)('v2 %i teams', (n) => {
  const structure = getCheatSheet(n, 'v2');
  const seedOf = seedOfSlot(structure.seedMap);

  it('keeps head-to-head and seeded suggestions legal orders in every group', () => {
    const next = rng(n * 104729);
    for (let run = 0; run < 40; run++) {
      const r1Scores = structure.roundOneRaces.map((r) =>
        randomScore(`r1-${r.raceNum}`, r.homeSlot, r.awaySlot, next)
      );
      const r1Standings = calculateAllGroupStandings(r1Scores, structure.groups);
      const groups: { standings: ReturnType<typeof calculateGroupStandings>; scores: Score[] }[] = Object.values(
        r1Standings
      ).map((standings) => ({ standings, scores: r1Scores }));
      for (const g of structure.roundTwoGroups ?? []) {
        const slots = resolveR2GroupTeams(g, r1Standings, NO_TIEBREAKS);
        const scores = g.races.map((r) =>
          randomScore(`r2-${g.groupNum}-${r.raceNum}`, slots[r.homeLetter]!, slots[r.awayLetter]!, next)
        );
        const teamSlots = Object.values(slots).filter((s): s is number => s !== null);
        expect(teamSlots).toHaveLength(g.seedingEntries.length);
        groups.push({ standings: calculateGroupStandings(scores, teamSlots), scores });
      }
      for (const { standings, scores } of groups) {
        const { order } = headToHeadDefault(standings, scores, undefined, seedOf);
        expect(order.map((s) => s.slot).sort()).toEqual(standings.map((s) => s.slot).sort());
        expect(isValidManualOrder(standings, order.map((s) => s.slot))).toBe(true);
      }
    }
  });

  it('offers tie-break races for a whole group level on points, Round 1 and Round 2', () => {
    // Nothing raced counts for points, so every group is one level.
    const r1Scores = structure.roundOneRaces.map((r) => notRun(`r1-${r.raceNum}`, r.homeSlot, r.awaySlot));
    const r1Standings = calculateAllGroupStandings(r1Scores, structure.groups);
    for (const g of structure.groups) {
      const races = buildTiebreakRaces(g.letter, r1Meetings(structure), r1Standings[g.letter]);
      const k = g.teamSlots.length;
      const expected = k < 3 ? 0 : structure.roundOneRaces.filter((r) => g.teamSlots.includes(r.homeSlot)).length;
      expect(races).toHaveLength(expected);
      expect(races.every((r) => r.raceId.startsWith(tiebreakRacePrefix(g.letter)))).toBe(true);
    }

    const played = playedDiscipline(n, {}, 'v2');
    const r1 = calculateAllGroupStandings(
      played.scores.filter((s) => s.raceId.startsWith('r1-')),
      structure.groups
    );
    for (const g of structure.roundTwoGroups ?? []) {
      const slots = resolveR2GroupTeams(g, r1, NO_TIEBREAKS);
      const races = g.races.map((r) => ({
        raceId: `r2-${g.groupNum}-${r.raceNum}`,
        groupNum: g.groupNum,
        homeSlot: slots[r.homeLetter],
        awaySlot: slots[r.awayLetter],
      }));
      const teamSlots = Object.values(slots).filter((s): s is number => s !== null);
      const standings = calculateGroupStandings([], teamSlots);
      const key = r2TiebreakKey(g.groupNum);
      const tb = buildTiebreakRaces(key, r2Meetings(races, g.groupNum), standings);
      expect(tb).toHaveLength(teamSlots.length < 3 ? 0 : g.races.length);
      // Round 2 keys never collide with a Round 1 group lettered like a numeral (30 teams: group I).
      expect(tb.every((r) => r.raceId.startsWith(tiebreakRacePrefix(key)))).toBe(true);
      if (structure.groups.some((r1g) => r1g.letter === g.groupNum)) {
        expect(tb.some((r) => r.raceId.startsWith(tiebreakRacePrefix(g.groupNum)))).toBe(false);
      }
    }
  });

  it('prints every Round 1 and Round 2 race', () => {
    const r2 = r2RunningOrder(structure);
    const races = [
      ...structure.roundOneRaces.map(() => ({ discipline: 'mixed' as const, homeTeamName: 'H', awayTeamName: 'A' })),
      ...r2.map(() => ({ discipline: 'mixed' as const, homeTeamName: 'H', awayTeamName: 'A' })),
    ];
    const rows = buildPrintRows(races).filter((r) => r.kind === 'race');
    expect(rows).toHaveLength(structure.roundOneRaceCount + (structure.roundTwoRaceCount ?? 0));
  });

  it('places every team 1..N once and exports them all to CSV', () => {
    const state = playedDiscipline(n, {}, 'v2');
    const placings = computeRoundPlacings(state)!;
    expect(placings.map((p) => p.place).sort((a, b) => a! - b!)).toEqual(
      Array.from({ length: n }, (_, i) => i + 1)
    );
    const csv = generateEventCSV({ mixed: roundResults(state)!, board: [], ladies: [] });
    for (const team of state.teams) expect(csv).toContain(team.name);
  });

  it('awards league points to every team of a completed round', () => {
    const disciplines = { ...createInitialDisciplines(), mixed: playedDiscipline(n, {}, 'v2') };
    const rows = computeSeasonStandings(
      [{ round: { seasonId: '2026-27', league: 'southern', roundNumber: 1, venue: 'Hemel' }, disciplines }],
      'mixed'
    );
    expect(rows).toHaveLength(n);
    expect(rows.every((r) => r.total > 0)).toBe(true);
  });

  it.each<RaceOrderOption>(['ladies-board-blocks', 'northern'])(
    'runs every Round 1 and Round 2 race once in the %s order',
    (option) => {
      const small = Math.min(n, 17);
      const disciplines: Record<DisciplineKey, DisciplineState> = {
        mixed: playedDiscipline(n, {}, 'v2'),
        ladies: playedDiscipline(small, {}, 'v2'),
        board: playedDiscipline(Math.max(3, small - 2), {}, 'v2'),
      };
      const ids = scheduledRaceIds(disciplines);
      const blocks = raceOrderBlocksFor(disciplines);
      for (const round of ['r1', 'r2'] as CombinedRound[]) {
        const keys = orderRoundRaces(round, ids, option, blocks).map((r) => r.key);
        const expected = (Object.keys(ids) as DisciplineKey[]).flatMap((d) =>
          (ids[d]?.[round] ?? []).map((id) => `${d}:${id}`)
        );
        expect(new Set(keys).size).toBe(keys.length);
        expect([...keys].sort()).toEqual([...expected].sort());
      }
    }
  );
});
