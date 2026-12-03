import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { EditAccessContext } from '../../auth/editAccess';
import { EventInfoContext } from '../../events/eventInfo';
import { useEventStore } from '../../store/eventStore';
import { createInitialDisciplines } from '../../store/initialState';
import { getCheatSheet } from '../../domain/cheatSheets';
import { calculateAllGroupStandings } from '../../domain/groupCalculations';
import { resolveR2GroupTeams } from '../../domain/r2Seeding';
import { computeRoundPlacings } from '../../domain/roundPlacings';
import { CONFIRM_GUARD_MS } from '../shared/ConfirmDialog';
import { NO_TIEBREAKS } from '../../hooks/groupOrder';
import { usePhaseTransitions } from '../../hooks/usePhaseTransitions';
import { assignSlots } from '../../domain/assignSlots';
import type { DisciplineState, Score } from '../../domain/types';
import { RaceListView } from './RaceListView';

const lowerSlotWins = (raceId: string, homeSlot: number, awaySlot: number): Score => ({
  raceId,
  homeSlot,
  awaySlot,
  homeOutcome: homeSlot < awaySlot ? 'win' : 'loss',
  awayOutcome: homeSlot < awaySlot ? 'loss' : 'win',
});

/** A v2 9-team round with Round 1 and Round 2 scored and no ties (the lower slot always wins). */
function nineTeamsRoundTwoDone(tieInGroupIII = false): DisciplineState {
  const structure = getCheatSheet(9, 'v2');
  const scores = structure.roundOneRaces.map((r) => lowerSlotWins(`r1-${r.raceNum}`, r.homeSlot, r.awaySlot));
  const r1 = calculateAllGroupStandings(scores, structure.groups);
  for (const g of structure.roundTwoGroups!) {
    const slots = resolveR2GroupTeams(g, r1, NO_TIEBREAKS);
    for (const r of g.races) {
      const id = `r2-${g.groupNum}-${r.raceNum}`;
      const home = slots[r.homeLetter]!;
      const away = slots[r.awayLetter]!;
      // Home always wins in group III: a three-way tie.
      scores.push(
        tieInGroupIII && g.groupNum === 'III'
          ? { raceId: id, homeSlot: home, awaySlot: away, homeOutcome: 'win', awayOutcome: 'loss' }
          : lowerSlotWins(id, home, away)
      );
    }
  }
  return {
    ...createInitialDisciplines().mixed,
    teams: assignSlots(Array.from({ length: 9 }, (_, i) => `Team ${i + 1}`), 'v2'),
    teamCount: 9,
    phase: 'round-two',
    scores,
    formatVersion: 'v2',
  };
}

function renderList(canEdit: boolean) {
  return render(
    <EventInfoContext.Provider value={{ id: 'e1', name: 'Test', date: '', round: null }}>
      <EditAccessContext.Provider value={canEdit}>
        <RaceListView discipline="mixed" />
      </EditAccessContext.Provider>
    </EventInfoContext.Provider>
  );
}

describe('a v2 9-team round: places straight from Round 2, no finals', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('lets an official confirm the final standings, then completes with places 1..9', () => {
    useEventStore.setState({ disciplines: { ...createInitialDisciplines(), mixed: nineTeamsRoundTwoDone() } });
    vi.useFakeTimers();
    renderList(true);

    fireEvent.click(screen.getByRole('button', { name: 'Confirm final standings' }));
    act(() => vi.advanceTimersByTime(CONFIRM_GUARD_MS + 1));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Confirm final standings' }));
    expect(useEventStore.getState().disciplines.mixed.phase).toBe('finals');

    renderHook(() => usePhaseTransitions('mixed'));
    const state = useEventStore.getState().disciplines.mixed;
    expect(state.phase).toBe('complete');
    expect(computeRoundPlacings(state)!.map((p) => p.place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('does not offer confirmation to a viewer', () => {
    useEventStore.setState({ disciplines: { ...createInitialDisciplines(), mixed: nineTeamsRoundTwoDone() } });
    renderList(false);
    expect(screen.queryByRole('button', { name: 'Confirm final standings' })).toBeNull();
    expect(screen.getByText(/Waiting for an official/)).toBeTruthy();
  });

  it('blocks confirmation while a Round 2 group is tied', () => {
    useEventStore.setState({ disciplines: { ...createInitialDisciplines(), mixed: nineTeamsRoundTwoDone(true) } });
    renderList(true);
    expect(screen.queryByRole('button', { name: 'Confirm final standings' })).toBeNull();
    expect(screen.getByText(/Resolve tied standings/)).toBeTruthy();
  });

  it('blocks confirmation until every Round 2 race is scored', () => {
    const state = nineTeamsRoundTwoDone();
    state.scores = state.scores.slice(0, -1);
    useEventStore.setState({ disciplines: { ...createInitialDisciplines(), mixed: state } });
    renderList(true);
    expect(screen.queryByRole('button', { name: 'Confirm final standings' })).toBeNull();
  });
});
