import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { EditAccessContext } from '../../auth/editAccess';
import { EventInfoContext } from '../../events/eventInfo';
import { RaceOrderContext, type RaceOrderControl } from '../../events/raceOrder';
import { useEventStore } from '../../store/eventStore';
import { createInitialDisciplines, createInitialDisciplineState } from '../../store/initialState';
import {
  playedDiscipline,
  roundOneWonByLowerSlot,
  stoppedEarlyDiscipline,
} from '../../domain/__fixtures__/playedDiscipline';
import { getCheatSheet } from '../../domain/cheatSheets';
import type { DisciplineKey, DisciplineState, RaceMatchup, Score } from '../../domain/types';
import { AllRacesListView } from './AllRacesListView';
import { CONFIRM_GUARD_MS } from '../shared/ConfirmDialog';

const MIXED_RACES = getCheatSheet(8).roundOneRaces;
const FOUR_TEAM_RACES = getCheatSheet(4).roundOneRaces;

const CARD_LABEL = /^Race \d+: /;

const homeWin = (race: RaceMatchup): Score => ({
  raceId: `r1-${race.raceNum}`,
  homeSlot: race.homeSlot,
  awaySlot: race.awaySlot,
  homeOutcome: 'win',
  awayOutcome: 'loss',
});

/** A discipline in Round 1 with only the given races scored. */
function inRoundOne(count: number, scored: RaceMatchup[] = []): DisciplineState {
  return { ...playedDiscipline(count, { phase: 'group-stage' }), scores: scored.map(homeWin) };
}

function setDisciplines(overrides: Partial<Record<DisciplineKey, DisciplineState>>) {
  useEventStore.setState({
    disciplines: {
      ...createInitialDisciplines(),
      mixed: inRoundOne(8),
      ladies: inRoundOne(4),
      board: inRoundOne(4),
      ...overrides,
    },
  });
}

function renderList(canEdit = true, onOpenDiscipline?: (d: DisciplineKey) => void) {
  return render(
    <EventInfoContext.Provider value={{ id: 'e1', name: 'Test', date: '', round: null }}>
      <EditAccessContext.Provider value={canEdit}>
        <AllRacesListView onOpenDiscipline={onOpenDiscipline} />
      </EditAccessContext.Provider>
    </EventInfoContext.Provider>,
  );
}

function renderWithOrder(order: RaceOrderControl, canEdit = true) {
  return render(
    <EventInfoContext.Provider value={{ id: 'e1', name: 'Test', date: '', round: null }}>
      <EditAccessContext.Provider value={canEdit}>
        <RaceOrderContext.Provider value={order}>
          <AllRacesListView />
        </RaceOrderContext.Provider>
      </EditAccessContext.Provider>
    </EventInfoContext.Provider>,
  );
}

/** Combined keys of every card in DOM order, limited to one round by its raceId prefix. */
function raceKeys(prefix: 'r1-' | 'r2-' | 'fin-') {
  return Array.from(document.querySelectorAll('[data-race-key]'))
    .map((el) => el.getAttribute('data-race-key')!)
    .filter((key) => key.split(':')[1].startsWith(prefix));
}

const raceCard = (key: string) =>
  within(document.querySelector<HTMLElement>(`[data-race-key="${key}"]`)!).getByLabelText(CARD_LABEL);

const keys = (discipline: DisciplineKey, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `${discipline}:r1-${from + i}`);

const follows = (later: Element, earlier: Element) =>
  (earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

const section = (name: string) => within(screen.getByRole('region', { name }));

/** Confirms an open Clear result dialog once the double-tap guard has passed. */
function confirmClear() {
  const dialog = screen.getByRole('alertdialog');
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + CONFIRM_GUARD_MS);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));
  clock.mockRestore();
}

/** The accessible label of `race`'s card, using that discipline's team names. */
function cardLabel(discipline: DisciplineKey, race: RaceMatchup) {
  const { teams } = useEventStore.getState().disciplines[discipline];
  const name = (slot: number) => teams.find((t) => t.slot === slot)!.name;
  return `Race ${race.raceNum}: ${name(race.homeSlot)} versus ${name(race.awaySlot)}`;
}

/** The Round 1 card for `race` in the named discipline section. */
function card(sectionName: 'Mixed' | 'Ladies' | 'Board', race: RaceMatchup) {
  const discipline = sectionName.toLowerCase() as DisciplineKey;
  return section(`Round 1 ${sectionName}`).getByLabelText(cardLabel(discipline, race));
}

/** A discipline in the finals with every finals race still to run. */
function finalsUnscored(count: number): DisciplineState {
  const played = playedDiscipline(count, { phase: 'finals' });
  return { ...played, scores: played.scores.filter((s) => !s.raceId.startsWith('fin-')) };
}

const R2_COUNT_8 =
  getCheatSheet(8).roundTwoRaceCount ??
  (getCheatSheet(8).roundTwoGroups ?? []).reduce((n, g) => n + g.races.length, 0);

const isExpanded = (el: HTMLElement) => el.getAttribute('aria-expanded') === 'true';

const expandedCards = () =>
  screen.queryAllByLabelText(CARD_LABEL).filter((el) => isExpanded(el));

describe('All races list', () => {
  beforeEach(() => {
    // jsdom has no scrollIntoView; the list scrolls to the next card.
    Element.prototype.scrollIntoView = vi.fn();
    localStorage.clear();
    useEventStore.getState().resetEvent();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows Round 1 and Round 2 split Mixed, Ladies, Board and Finals split Board, Ladies, Mixed', () => {
    setDisciplines({});

    renderList();

    const rounds = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    const disciplines = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(rounds).toEqual(['Round 1', 'Round 2', 'Finals']);
    expect(disciplines).toEqual([
      ...Array(2).fill(['Mixed', 'Ladies', 'Board']).flat(),
      'Board',
      'Ladies',
      'Mixed',
    ]);
  });

  it('lists the Finals sections Board, then Ladies, then Mixed', () => {
    setDisciplines({});

    renderList();

    const finals = screen
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-label'))
      .filter((name) => name?.startsWith('Finals '));
    expect(finals).toEqual(['Finals Board', 'Finals Ladies', 'Finals Mixed']);
  });

  it('lists each section in its cheat sheet race order', () => {
    setDisciplines({});

    renderList();

    const labels = section('Round 1 Mixed').getAllByLabelText(CARD_LABEL).map((el) => el.getAttribute('aria-label'));
    expect(labels).toEqual(MIXED_RACES.map((r) => cardLabel('mixed', r)));
  });

  it('expands only the first Mixed race on mount when nothing is scored', () => {
    setDisciplines({});

    renderList();

    expect(expandedCards()).toEqual([card('Mixed', MIXED_RACES[0])]);
  });

  it('writes a score for the last Mixed race to Mixed only', () => {
    const last = MIXED_RACES[MIXED_RACES.length - 1];
    setDisciplines({ mixed: inRoundOne(8, MIXED_RACES.slice(0, -1)) });
    renderList();

    fireEvent.click(within(card('Mixed', last)).getAllByRole('button', { name: 'Win' })[0]);

    const { disciplines } = useEventStore.getState();
    expect(disciplines.mixed.scores.some((s) => s.raceId === `r1-${last.raceNum}`)).toBe(true);
    expect(disciplines.ladies.scores).toEqual([]);
    expect(disciplines.board.scores).toEqual([]);
  });

  it('moves on to the first Ladies race after the last Mixed race is scored', () => {
    const last = MIXED_RACES[MIXED_RACES.length - 1];
    setDisciplines({ mixed: inRoundOne(8, MIXED_RACES.slice(0, -1)) });
    renderList();

    fireEvent.click(within(card('Mixed', last)).getAllByRole('button', { name: 'Win' })[0]);

    expect(expandedCards()).toEqual([card('Ladies', FOUR_TEAM_RACES[0])]);
  });

  it('clears a Ladies result without touching the Mixed race with the same id', () => {
    const first = FOUR_TEAM_RACES[0];
    setDisciplines({ mixed: inRoundOne(8, [first]), ladies: inRoundOne(4, [first]) });
    renderList();

    fireEvent.click(card('Ladies', first));
    fireEvent.click(section('Round 1 Ladies').getByRole('button', { name: 'Clear result' }));
    confirmClear();

    const { disciplines } = useEventStore.getState();
    const raceId = `r1-${first.raceNum}`;
    expect(disciplines.ladies.scores.find((s) => s.raceId === raceId)).toBeUndefined();
    expect(disciplines.mixed.scores.find((s) => s.raceId === raceId)).toBeDefined();
  });

  it('keeps the cleared card open', () => {
    const first = FOUR_TEAM_RACES[0];
    setDisciplines({ ladies: inRoundOne(4, [first]) });
    renderList();

    fireEvent.click(card('Ladies', first));
    fireEvent.click(section('Round 1 Ladies').getByRole('button', { name: 'Clear result' }));
    confirmClear();

    expect(isExpanded(card('Ladies', first))).toBe(true);
  });

  it('saves a note on a Board card to Board', () => {
    const first = FOUR_TEAM_RACES[0];
    setDisciplines({});
    renderList();

    fireEvent.click(card('Board', first));
    const box = section('Round 1 Board').getByLabelText('Race note');
    fireEvent.change(box, { target: { value: 'Gate 3 reset' } });
    fireEvent.blur(box);

    const { disciplines } = useEventStore.getState();
    expect(disciplines.board.notes[`r1-${first.raceNum}`]).toBe('Gate 3 reset');
    expect(disciplines.ladies.notes).toEqual({});
  });

  it('expands a Ladies race without expanding the Mixed race with the same id', () => {
    const first = FOUR_TEAM_RACES[0];
    setDisciplines({});
    renderList();

    fireEvent.click(card('Ladies', first));

    expect(expandedCards()).toEqual([card('Ladies', first)]);
  });

  it('shows a note and no cards for a discipline without teams', () => {
    setDisciplines({ board: createInitialDisciplineState() });

    renderList();

    expect(section('Round 1 Board').getByText('No teams entered yet.')).toBeTruthy();
    expect(section('Round 1 Board').queryAllByLabelText(CARD_LABEL)).toEqual([]);
  });

  it('shows a note and no cards for a results-only discipline', () => {
    setDisciplines({ ladies: { ...playedDiscipline(4), scores: [] } });

    renderList();

    expect(section('Round 1 Ladies').getByText(/Results entered after the event/)).toBeTruthy();
    expect(section('Round 1 Ladies').queryAllByLabelText(CARD_LABEL)).toEqual([]);
  });

  it('shows a stopped-early discipline with a note and its cards', () => {
    setDisciplines({ mixed: stoppedEarlyDiscipline(8, 3) });

    renderList();

    expect(section('Round 1 Mixed').getByText(/Stopped early/)).toBeTruthy();
    expect(section('Round 1 Mixed').getAllByLabelText(CARD_LABEL)).toHaveLength(MIXED_RACES.length);
  });

  it('skips a stopped-early discipline when choosing the race to open', () => {
    setDisciplines({ mixed: stoppedEarlyDiscipline(8, 3) });

    renderList();

    expect(expandedCards()).toEqual([card('Ladies', FOUR_TEAM_RACES[0])]);
  });

  it('does not expand a stopped-early card when tapped', () => {
    const unscored = MIXED_RACES[5];
    setDisciplines({ mixed: stoppedEarlyDiscipline(8, 3) });
    renderList();

    fireEvent.click(card('Mixed', unscored));

    expect(isExpanded(card('Mixed', unscored))).toBe(false);
  });

  it('shows a Round 2 placeholder before Round 2 starts', () => {
    setDisciplines({});

    renderList();

    const r2 = section('Round 2 Mixed');
    expect(r2.getByText(`Round 2 - ${R2_COUNT_8} races, seeded from Round 1 results`)).toBeTruthy();
    expect(r2.queryAllByLabelText(CARD_LABEL)).toEqual([]);
  });

  it('says when a format has no Round 2', () => {
    setDisciplines({});

    renderList();

    expect(section('Round 2 Ladies').getByText('No Round 2 in this format.')).toBeTruthy();
    expect(section('Round 2 Ladies').queryAllByLabelText(CARD_LABEL)).toEqual([]);
  });

  it('shows Round 2 cards with their group once Round 2 starts', () => {
    setDisciplines({ mixed: roundOneWonByLowerSlot(8, { phase: 'round-two' }) });

    renderList();

    const cards = section('Round 2 Mixed').getAllByLabelText(CARD_LABEL);
    expect(cards).toHaveLength(R2_COUNT_8);
    expect(cards.every((c) => c.textContent?.includes('Group '))).toBe(true);
  });

  it('shows a finals placeholder while the group stage is running', () => {
    setDisciplines({});

    renderList();

    expect(section('Finals Mixed').getByText('Finals seeded from group stage results')).toBeTruthy();
  });

  it("points to the discipline's tab when its finals are ready to confirm", () => {
    const onOpen = vi.fn();
    setDisciplines({ ladies: roundOneWonByLowerSlot(4) });
    renderList(true, onOpen);

    const finals = section('Finals Ladies');
    expect(finals.getByText('Finals ready to confirm on the Ladies tab.')).toBeTruthy();
    expect(finals.queryByRole('button', { name: /Confirm Finals/i })).toBeNull();
    fireEvent.click(finals.getByRole('button', { name: 'Open Ladies' }));
    expect(onOpen).toHaveBeenCalledWith('ladies');
  });

  it("points to the discipline's tab when tied standings block the finals", () => {
    setDisciplines({ ladies: inRoundOne(4, FOUR_TEAM_RACES) });
    renderList(true, vi.fn());

    const finals = section('Finals Ladies');
    expect(finals.getByText('Resolve tied standings on the Ladies tab before finals.')).toBeTruthy();
    expect(finals.getByRole('button', { name: 'Open Ladies' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Move .* up/i })).toBeNull();
  });

  it('shows the finals cards once finals are confirmed', () => {
    setDisciplines({ mixed: finalsUnscored(8) });

    renderList();

    const finals = section('Finals Mixed');
    expect(finals.getAllByLabelText(CARD_LABEL)).toHaveLength(getCheatSheet(8).finals.length);
    expect(finals.getAllByText('FINAL')).toHaveLength(1);
  });

  it('says the finals were not raced for a stopped-early discipline', () => {
    setDisciplines({ mixed: stoppedEarlyDiscipline(8, 3) });

    renderList();

    expect(section('Finals Mixed').getByText('Not raced: the round was stopped early.')).toBeTruthy();
  });

  it('labels and colours every card and heading by discipline', () => {
    setDisciplines({});

    renderList();

    const ladies = section('Round 1 Ladies');
    const cards = ladies.getAllByLabelText(CARD_LABEL);
    expect(cards.every((c) => c.textContent?.includes('Ladies'))).toBe(true);
    expect(cards.every((c) => c.classList.contains('border-l-red-600'))).toBe(true);
    expect(ladies.getByRole('heading', { level: 3 }).classList.contains('text-red-700')).toBe(true);
  });

  it('moves on from the last Round 1 race to the first Mixed Round 2 race', () => {
    const lastBoard = FOUR_TEAM_RACES[FOUR_TEAM_RACES.length - 1];
    setDisciplines({
      mixed: roundOneWonByLowerSlot(8, { phase: 'round-two' }),
      ladies: roundOneWonByLowerSlot(4),
      board: inRoundOne(4, FOUR_TEAM_RACES.slice(0, -1)),
    });
    renderList();

    fireEvent.click(within(card('Board', lastBoard)).getAllByRole('button', { name: 'Win' })[0]);

    expect(expandedCards()).toEqual([section('Round 2 Mixed').getAllByLabelText(CARD_LABEL)[0]]);
  });

  it('opens the first finals race on mount when every earlier race is scored', () => {
    setDisciplines({ mixed: finalsUnscored(8), ladies: playedDiscipline(4), board: playedDiscipline(4) });

    renderList();

    expect(expandedCards()).toEqual([section('Finals Mixed').getAllByLabelText(CARD_LABEL)[0]]);
  });

  it('shows viewers the list read-only', () => {
    setDisciplines({});

    renderList(false);

    expect(screen.getAllByLabelText(CARD_LABEL).length).toBeGreaterThan(0);
    expect(expandedCards()).toEqual([]);
    expect(screen.queryAllByRole('button', { name: 'Win' })).toEqual([]);
  });

  describe('race order', () => {
    it('shows viewers the current race order as text with no buttons', () => {
      setDisciplines({});

      renderWithOrder({ order: 'northern', setOrder: vi.fn() }, false);

      expect(screen.getByText('Race order: Northern')).toBeTruthy();
      expect(screen.queryAllByRole('radio')).toEqual([]);
    });

    it('offers approved users the three race orders with the current one checked', () => {
      setDisciplines({});

      renderWithOrder({ order: 'ladies-board-blocks', setOrder: vi.fn() });

      const group = within(screen.getByRole('radiogroup', { name: 'Race order' }));
      const radios = group.getAllByRole('radio');
      expect(radios.map((r) => r.textContent)).toEqual(['Standard', 'Ladies/Board mixed', 'Northern']);
      expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    });

    it('labels the race order buttons with a visible heading', () => {
      setDisciplines({});

      renderWithOrder({ order: 'standard', setOrder: vi.fn() });

      const group = screen.getByRole('radiogroup', { name: 'Race order' });
      const labelId = group.getAttribute('aria-labelledby');
      expect(labelId).toBeTruthy();
      expect(document.getElementById(labelId!)?.textContent).toBe('Race order');
    });

    it('explains that the race order changes the running order, not the scores', () => {
      setDisciplines({});

      renderWithOrder({ order: 'standard', setOrder: vi.fn() });

      const group = screen.getByRole('radiogroup', { name: 'Race order' });
      const hintId = group.getAttribute('aria-describedby');
      expect(document.getElementById(hintId!)?.textContent).toBe(
        'The order Round 1 and Round 2 races run in. Scores are not affected.'
      );
    });

    it('sets the race order when an approved user taps another option', () => {
      const setOrder = vi.fn();
      setDisciplines({});
      renderWithOrder({ order: 'standard', setOrder });

      fireEvent.click(screen.getByRole('radio', { name: 'Northern' }));

      expect(setOrder).toHaveBeenCalledTimes(1);
      expect(setOrder).toHaveBeenCalledWith('northern');
    });

    it('does nothing when the checked option is tapped', () => {
      const setOrder = vi.fn();
      setDisciplines({});
      renderWithOrder({ order: 'standard', setOrder });

      fireEvent.click(screen.getByRole('radio', { name: 'Standard' }));

      expect(setOrder).not.toHaveBeenCalled();
    });

    it('shows the race order read-only when it cannot be changed', () => {
      setDisciplines({});

      renderWithOrder({ order: 'standard', setOrder: null });

      expect(screen.getByText('Race order: Standard')).toBeTruthy();
      expect(screen.queryAllByRole('radio')).toEqual([]);
    });

    it('lists Round 1 Mixed first, then alternates Ladies and Board blocks under Ladies/Board mixed', () => {
      setDisciplines({});

      renderWithOrder({ order: 'ladies-board-blocks', setOrder: null });

      expect(raceKeys('r1-')).toEqual([
        ...keys('mixed', 1, 12),
        ...keys('ladies', 1, 2), ...keys('board', 1, 2),
        ...keys('ladies', 3, 4), ...keys('board', 3, 4),
        ...keys('ladies', 5, 6), ...keys('board', 5, 6),
        ...keys('ladies', 7, 8), ...keys('board', 7, 8),
        ...keys('ladies', 9, 10), ...keys('board', 9, 10),
        ...keys('ladies', 11, 12), ...keys('board', 11, 12),
      ]);
      expect(screen.queryByRole('region', { name: 'Round 1 Mixed' })).toBeNull();
    });

    it('lists Round 1 in the Northern pattern', () => {
      setDisciplines({});

      renderWithOrder({ order: 'northern', setOrder: null });

      expect(raceKeys('r1-')).toEqual([
        ...keys('mixed', 1, 4), ...keys('board', 1, 2),
        ...keys('ladies', 1, 4), ...keys('board', 3, 4),
        ...keys('mixed', 5, 8), ...keys('board', 5, 6),
        ...keys('ladies', 5, 8), ...keys('board', 7, 8),
        ...keys('mixed', 9, 12), ...keys('board', 9, 10),
        ...keys('ladies', 9, 12), ...keys('board', 11, 12),
      ]);
    });

    it('keeps the discipline label and stripe on each card in the flat list', () => {
      setDisciplines({});

      renderWithOrder({ order: 'northern', setOrder: null });

      const card = raceCard('board:r1-1');
      expect(card.textContent).toContain('Board');
      expect(card.classList.contains('border-l-green-700')).toBe(true);
    });

    it('shows a discipline without teams after the flat Round 1 list', () => {
      setDisciplines({ ladies: createInitialDisciplineState() });

      renderWithOrder({ order: 'northern', setOrder: null });

      const r1 = raceKeys('r1-');
      expect(r1.some((k) => k.startsWith('ladies:'))).toBe(false);
      expect(r1.filter((k) => k.startsWith('board:'))).toHaveLength(12);
      const ladies = screen.getByRole('region', { name: 'Round 1 Ladies' });
      expect(within(ladies).getByText('No teams entered yet.')).toBeTruthy();
      expect(follows(ladies, raceCard(r1[r1.length - 1]))).toBe(true);
    });

    it('lists started Round 2 races, then the sections of disciplines not yet in Round 2', () => {
      setDisciplines({
        mixed: roundOneWonByLowerSlot(8, { phase: 'round-two' }),
        ladies: inRoundOne(8),
        board: inRoundOne(8),
      });

      renderWithOrder({ order: 'northern', setOrder: null });

      const r2 = raceKeys('r2-');
      expect(r2).toHaveLength(R2_COUNT_8);
      expect(r2.every((k) => k.startsWith('mixed:'))).toBe(true);
      const r2Sections = screen
        .getAllByRole('region')
        .map((r) => r.getAttribute('aria-label'))
        .filter((name) => name?.startsWith('Round 2 '));
      expect(r2Sections).toEqual(['Round 2 Ladies', 'Round 2 Board']);
      const ladies = screen.getByRole('region', { name: 'Round 2 Ladies' });
      expect(within(ladies).getByText(`Round 2 - ${R2_COUNT_8} races, seeded from Round 1 results`)).toBeTruthy();
      expect(follows(ladies, raceCard(r2[r2.length - 1]))).toBe(true);
    });

    it('keeps the Finals sections Board, Ladies, Mixed under Northern', () => {
      setDisciplines({});

      renderWithOrder({ order: 'northern', setOrder: null });

      const finals = screen
        .getAllByRole('region')
        .map((r) => r.getAttribute('aria-label'))
        .filter((name) => name?.startsWith('Finals '));
      expect(finals).toEqual(['Finals Board', 'Finals Ladies', 'Finals Mixed']);
    });

    it('moves on to the next race in the chosen order after scoring', () => {
      const ladiesFirst = FOUR_TEAM_RACES.find((r) => r.raceNum === 1)!;
      setDisciplines({ mixed: inRoundOne(8, MIXED_RACES), ladies: inRoundOne(4, [ladiesFirst]) });
      renderWithOrder({ order: 'ladies-board-blocks', setOrder: null });

      fireEvent.click(within(raceCard('ladies:r1-2')).getAllByRole('button', { name: 'Win' })[0]);

      expect(expandedCards()).toEqual([raceCard('board:r1-1')]);
    });

    it('opens the first unscored race in the chosen order on mount', () => {
      const firstFour = MIXED_RACES.filter((r) => r.raceNum <= 4);
      setDisciplines({ mixed: inRoundOne(8, firstFour) });

      renderWithOrder({ order: 'northern', setOrder: null });

      expect(expandedCards()).toEqual([raceCard('board:r1-1')]);
    });
  });
});

describe('print race list', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    localStorage.clear();
    useEventStore.getState().resetEvent();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const printSheet = () => document.querySelector<HTMLElement>('[data-testid="print-race-sheet"]');

  const printKeys = () =>
    Array.from(printSheet()!.querySelectorAll('[data-print-key]')).map((el) => el.getAttribute('data-print-key'));

  const stubPrint = () => vi.spyOn(window, 'print').mockImplementation(() => {});

  it('offers viewers a Round 1 print button', () => {
    setDisciplines({});

    renderList(false);

    expect(screen.getByRole('button', { name: 'Print Round 1 race list' })).toBeTruthy();
  });

  it('keeps a gap between the Round 1 header row and the first race card', () => {
    setDisciplines({});

    renderList();

    // The Print button is taller than the heading, so the row owns the gap
    // below it and the heading adds none of its own.
    const row = screen.getByRole('button', { name: 'Print Round 1 race list' }).parentElement!;
    expect(row.className).toContain('mb-3');
    expect(row.className).toContain('[&>h2]:mb-0');
  });

  it('has no Round 2 print button while every discipline is in Round 1', () => {
    setDisciplines({});

    renderList();

    expect(screen.queryByRole('button', { name: 'Print Round 2 race list' })).toBeNull();
  });

  it('offers a Round 2 print button once a discipline has Round 2 races', () => {
    setDisciplines({ mixed: roundOneWonByLowerSlot(8, { phase: 'round-two' }) });

    renderList();

    expect(screen.getByRole('button', { name: 'Print Round 2 race list' })).toBeTruthy();
  });

  it('opens the print dialog with a Round 1 sheet titled with the event name', () => {
    const print = stubPrint();
    setDisciplines({});
    renderList();

    fireEvent.click(screen.getByRole('button', { name: 'Print Round 1 race list' }));

    expect(print).toHaveBeenCalledTimes(1);
    const heading = within(printSheet()!).getByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('Test - Round 1');
  });

  it('heads the printed sheet with the Kings Ski Club logo, like the cheat sheet', () => {
    stubPrint();
    setDisciplines({});
    renderList();

    fireEvent.click(screen.getByRole('button', { name: 'Print Round 1 race list' }));

    expect(within(printSheet()!).getByRole('img', { name: 'Kings Ski Club' })).toBeTruthy();
  });

  it('removes the print sheet once the print dialog closes, so a later browser print shows the page', () => {
    stubPrint();
    setDisciplines({});
    renderList();
    fireEvent.click(screen.getByRole('button', { name: 'Print Round 1 race list' }));

    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });

    expect(printSheet()).toBeNull();
  });

  it('prints Round 1 in the on-screen Northern order', () => {
    stubPrint();
    setDisciplines({});
    renderWithOrder({ order: 'northern', setOrder: null });

    fireEvent.click(screen.getByRole('button', { name: 'Print Round 1 race list' }));

    expect(printKeys()).toEqual(raceKeys('r1-'));
  });

  it('prints Round 1 in the on-screen Standard order', () => {
    stubPrint();
    setDisciplines({});
    renderWithOrder({ order: 'standard', setOrder: null });

    fireEvent.click(screen.getByRole('button', { name: 'Print Round 1 race list' }));

    expect(printKeys()).toEqual(raceKeys('r1-'));
  });

  it('prints Round 2 races only', () => {
    stubPrint();
    setDisciplines({ mixed: roundOneWonByLowerSlot(8, { phase: 'round-two' }) });
    renderWithOrder({ order: 'northern', setOrder: null });

    fireEvent.click(screen.getByRole('button', { name: 'Print Round 2 race list' }));

    expect(printKeys()).toEqual(raceKeys('r2-'));
  });

  it('lays out each printed race like the cheat sheet: running number, discipline letter, home, V, away', () => {
    stubPrint();
    setDisciplines({});
    renderWithOrder({ order: 'standard', setOrder: null });

    fireEvent.click(screen.getByRole('button', { name: 'Print Round 1 race list' }));

    const first = printSheet()!.querySelector('[data-print-key]')!;
    const cells = Array.from(first.querySelectorAll('td')).map((td) => td.textContent);
    expect(cells).toHaveLength(5);
    expect(cells.slice(0, 2)).toEqual(['1', 'M']);
    expect(cells[3]).toBe('V');
  });

  it('keeps each blank row on the same printed page as the race before it, so no page starts with one', () => {
    stubPrint();
    setDisciplines({});
    renderWithOrder({ order: 'northern', setOrder: null });

    fireEvent.click(screen.getByRole('button', { name: 'Print Round 1 race list' }));

    const gaps = Array.from(printSheet()!.querySelectorAll('[data-print-gap]'));
    expect(gaps.length).toBeGreaterThan(0);
    for (const gap of gaps) {
      const section = gap.parentElement!;
      expect(section.classList.contains('print-keep-together')).toBe(true);
      expect(gap.previousElementSibling?.hasAttribute('data-print-key')).toBe(true);
    }
  });

  it('puts a blank row only where the discipline changes', () => {
    stubPrint();
    setDisciplines({});
    renderWithOrder({ order: 'standard', setOrder: null });

    fireEvent.click(screen.getByRole('button', { name: 'Print Round 1 race list' }));

    expect(printSheet()!.querySelectorAll('[data-print-gap]')).toHaveLength(2);
  });
});
