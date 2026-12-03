// Pins what the v1.4 race sheets produce, recorded before the v2 race sheets
// were added. Every round without a formatVersion runs on v1.4, so this must
// never change: if it diffs, the code is wrong, not the snapshot.
import { describe, expect, it } from 'vitest';
import type { DisciplineState, Score, TeamStanding } from '../types';
import { assignSlots } from '../assignSlots';
import { getCheatSheet } from '../cheatSheets';
import { getRaceOrderBlocks } from '../cheatSheets/raceOrderBlocks';
import { calculateAllGroupStandings } from '../groupCalculations';
import { calculateGroupStandings } from '../scoring';
import { resolveR2GroupTeams } from '../r2Seeding';
import { resolveAllFinalsMatchups } from '../finalsSeeding';
import { resolveCompletedDiscipline } from '../disciplineResults';
import { computeRoundPlacings, roundResults } from '../roundPlacings';
import { r2RunningOrder } from '../r2RaceOrder';
import { PLACING_REFS } from '../placingRefs';
import { NO_TIEBREAKS } from '../../hooks/groupOrder';
import { playedDiscipline } from './playedDiscipline';

const race = (raceId: string, homeSlot: number, awaySlot: number, homeWins: boolean): Score => ({
  raceId,
  homeSlot,
  awaySlot,
  homeOutcome: homeWins ? 'win' : 'loss',
  awayOutcome: homeWins ? 'loss' : 'win',
});

/**
 * A complete discipline where the home side loses every third Round 1 race,
 * so groups end level on points and some places go unresolved.
 */
function playedWithLosses(count: number): DisciplineState {
  const structure = getCheatSheet(count);
  const scores: Score[] = structure.roundOneRaces.map((r) =>
    race(`r1-${r.raceNum}`, r.homeSlot, r.awaySlot, r.raceNum % 3 !== 0)
  );
  const r1Standings = calculateAllGroupStandings(scores, structure.groups);
  let r2Standings: Record<string, TeamStanding[]> | null = null;
  if (structure.roundTwoGroups?.length) {
    r2Standings = {};
    for (const group of structure.roundTwoGroups) {
      const slots = resolveR2GroupTeams(group, r1Standings, NO_TIEBREAKS);
      const groupScores: Score[] = [];
      for (const r of group.races) {
        const home = slots[r.homeLetter];
        const away = slots[r.awayLetter];
        if (home == null || away == null) continue;
        groupScores.push(race(`r2-${group.groupNum}-${r.raceNum}`, home, away, true));
      }
      scores.push(...groupScores);
      const groupSlots = Object.values(slots).filter((s): s is number => s !== null);
      r2Standings[group.groupNum] = calculateGroupStandings(groupScores, groupSlots);
    }
  }
  resolveAllFinalsMatchups(structure, r2Standings, r1Standings, NO_TIEBREAKS).forEach((m, i) => {
    if (m.homeSlot !== null && m.awaySlot !== null) {
      scores.push(race(`fin-${i}`, m.homeSlot, m.awaySlot, true));
    }
  });
  return {
    teams: assignSlots(Array.from({ length: count }, (_, i) => `Team ${i + 1}`)),
    teamCount: count,
    phase: 'complete',
    scores,
    manualTiebreaks: {},
    placings: {},
    notes: {},
    tiebreakRaces: {},
  };
}

function outputs(state: DisciplineState) {
  const completed = resolveCompletedDiscipline(state);
  return {
    completed: completed && {
      r1Standings: completed.r1Standings,
      r2Standings: completed.r2Standings,
      finals: completed.finals,
    },
    placings: computeRoundPlacings(state),
    results: roundResults(state),
  };
}

describe('v1.4 race sheets regression', () => {
  it('produces the results recorded before the v2 race sheets were added', async () => {
    const all: Record<number, unknown> = {};
    for (let n = 4; n <= 31; n++) {
      const names = Array.from({ length: n }, (_, i) => `Team ${i + 1}`);
      all[n] = {
        slots: assignSlots(names),
        r2RunningOrder: r2RunningOrder(getCheatSheet(n)),
        blocks: getRaceOrderBlocks(n) ?? null,
        placingRefs: PLACING_REFS[n] ?? null,
        homeWins: outputs(playedDiscipline(n)),
        withLosses: outputs(playedWithLosses(n)),
      };
    }
    await expect(JSON.stringify(all, null, 1) + '\n').toMatchFileSnapshot(
      './__snapshots__/v14Regression.json'
    );
  });
});
