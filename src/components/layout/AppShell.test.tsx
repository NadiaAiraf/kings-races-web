import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router';
import { EditAccessContext } from '../../auth/editAccess';
import { ResultsUnlockProvider } from '../../auth/resultsLock';
import { useEventStore } from '../../store/eventStore';
import { AppShell } from './AppShell';
import { createInitialDisciplines } from '../../store/initialState';
import { playedDiscipline, roundOneWonByLowerSlot } from '../../domain/__fixtures__/playedDiscipline';
import { getCheatSheet } from '../../domain/cheatSheets';

function LocationProbe() {
  const location = useLocation();
  const navigationType = useNavigationType();
  return (
    <>
      <span data-testid="search">{location.search}</span>
      <span data-testid="navigation-type">{navigationType}</span>
    </>
  );
}

const renderShellRoot = ({
  path = '/events/e1',
  canEdit = false,
  initialEntries = [path],
}: { path?: string; canEdit?: boolean; initialEntries?: string[] } = {}) => {
  const { container } = render(
    <MemoryRouter initialEntries={initialEntries} initialIndex={initialEntries.length - 1}>
      <EditAccessContext.Provider value={canEdit}>
        <AppShell />
      </EditAccessContext.Provider>
      <LocationProbe />
    </MemoryRouter>,
  );
  return container.firstElementChild as HTMLElement;
};

const isSelected = (name: string) =>
  screen.getByRole('tab', { name }).getAttribute('aria-selected') === 'true';

const search = () => new URLSearchParams(screen.getByTestId('search').textContent ?? '');

describe('AppShell table colours', () => {
  beforeEach(() => {
    useEventStore.getState().resetEvent();
  });

  afterEach(() => cleanup());

  it('gives Mixed tables a blue header and stripes', () => {
    useEventStore.setState({ activeDiscipline: 'mixed' });

    const root = renderShellRoot();

    expect(root.dataset.discipline).toBe('mixed');
    expect(root.style.getPropertyValue('--color-table-head')).toBe('');
  });

  it('gives Board tables a green header and stripes', () => {
    useEventStore.setState({ activeDiscipline: 'board' });

    const root = renderShellRoot();

    expect(root.dataset.discipline).toBe('board');
    expect(root.style.getPropertyValue('--color-table-head')).toBe('');
  });

  it('leaves Ladies tables on the club red default', () => {
    useEventStore.setState({ activeDiscipline: 'ladies' });

    const root = renderShellRoot();

    expect(root.dataset.discipline).toBe('ladies');
    expect(root.style.getPropertyValue('--color-table-head')).toBe('');
  });
});

describe('AppShell discipline and tab in the URL', () => {
  beforeEach(() => {
    useEventStore.getState().resetEvent();
  });

  afterEach(() => cleanup());

  it('opens the discipline and tab named in the URL', () => {
    renderShellRoot({ path: '/events/e1?d=ladies&v=standings', canEdit: true });

    expect(isSelected('Ladies')).toBe(true);
    expect(isSelected('Standings')).toBe(true);
  });

  it('writes the tapped discipline to the URL, keeping other params', () => {
    renderShellRoot({ path: '/events/e1?keep=1', canEdit: true });

    fireEvent.click(screen.getByRole('tab', { name: 'Ladies' }));

    expect(search().get('d')).toBe('ladies');
    expect(search().get('keep')).toBe('1');
  });

  it('writes the tapped tab to the URL alongside the discipline', () => {
    renderShellRoot({ path: '/events/e1?keep=1', canEdit: true });

    fireEvent.click(screen.getByRole('tab', { name: 'Ladies' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Races' }));

    expect(search().get('d')).toBe('ladies');
    expect(search().get('v')).toBe('races');
    expect(isSelected('Races')).toBe(true);
  });

  it('remembers the tapped discipline in the store for rounds opened without ?d', () => {
    renderShellRoot({ canEdit: true });

    fireEvent.click(screen.getByRole('tab', { name: 'Ladies' }));

    expect(useEventStore.getState().activeDiscipline).toBe('ladies');
  });

  it('replaces the history entry rather than pushing one', () => {
    renderShellRoot({ initialEntries: ['/prev', '/events/e1'], canEdit: true });

    fireEvent.click(screen.getByRole('tab', { name: 'Board' }));

    expect(screen.getByTestId('navigation-type').textContent).toBe('REPLACE');
  });

  it('falls back to the stored discipline and Teams when the params are invalid', () => {
    useEventStore.setState({ activeDiscipline: 'board' });

    renderShellRoot({ path: '/events/e1?d=nope&v=bogus', canEdit: true });

    expect(isSelected('Board')).toBe(true);
    expect(isSelected('Teams')).toBe(true);
  });

  it('falls back to the stored discipline and Teams when the params are missing', () => {
    useEventStore.setState({ activeDiscipline: 'board' });

    renderShellRoot({ canEdit: true });

    expect(isSelected('Board')).toBe(true);
    expect(isSelected('Teams')).toBe(true);
  });

  it('shows a viewer Races for v=teams without rewriting the URL', () => {
    renderShellRoot({ path: '/events/e1?v=teams' });

    expect(isSelected('Races')).toBe(true);
    expect(screen.queryByRole('tab', { name: 'Teams' })).toBeNull();
    expect(search().get('v')).toBe('teams');
  });
});

describe('AppShell phase transitions', () => {
  beforeEach(() => {
    useEventStore.getState().resetEvent();
  });

  afterEach(() => cleanup());

  it('moves a non-active discipline to round two when its Round 1 is complete', () => {
    useEventStore.setState({
      disciplines: { ...createInitialDisciplines(), mixed: roundOneWonByLowerSlot(8) },
    });

    renderShellRoot({ path: '/events/e1?d=board' });

    expect(useEventStore.getState().disciplines.mixed.phase).toBe('round-two');
  });

  it('completes a non-active discipline when every final is scored', () => {
    useEventStore.setState({
      disciplines: {
        ...createInitialDisciplines(),
        ladies: playedDiscipline(8, { phase: 'finals' }),
      },
    });

    renderShellRoot({ path: '/events/e1?d=board' });

    expect(useEventStore.getState().disciplines.ladies.phase).toBe('complete');
  });
});

describe('AppShell All races view', () => {
  beforeEach(() => {
    // jsdom has no scrollIntoView; the race list scrolls to the next card.
    Element.prototype.scrollIntoView = vi.fn();
    useEventStore.getState().resetEvent();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('adds All races after the three discipline tabs', () => {
    renderShellRoot({ canEdit: true });

    const tabs = within(screen.getByRole('tablist', { name: 'Discipline' })).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Mixed', 'Board', 'Ladies', 'All races']);
  });

  it('writes d=all to the URL and selects All races when tapped', () => {
    renderShellRoot({ canEdit: true });

    fireEvent.click(screen.getByRole('tab', { name: 'All races' }));

    expect(search().get('d')).toBe('all');
    expect(isSelected('All races')).toBe(true);
  });

  it('leaves the stored discipline alone when All races is tapped', () => {
    useEventStore.setState({ activeDiscipline: 'board' });
    renderShellRoot({ canEdit: true });

    fireEvent.click(screen.getByRole('tab', { name: 'All races' }));

    expect(useEventStore.getState().activeDiscipline).toBe('board');
  });

  it('has no floating Standings button on the Races tab', () => {
    renderShellRoot({ path: '/events/e1?v=races', canEdit: true });

    expect(screen.queryByRole('button', { name: 'Standings' })).toBeNull();
  });

  it('hides the section tabs and the Standings button in the All races view', () => {
    renderShellRoot({ canEdit: true });

    fireEvent.click(screen.getByRole('tab', { name: 'All races' }));

    expect(screen.queryByRole('tablist', { name: 'Section' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Standings' })).toBeNull();
  });

  it('opens the All races view from d=all on a neutral background', () => {
    const root = renderShellRoot({ path: '/events/e1?d=all', canEdit: true });

    expect(isSelected('All races')).toBe(true);
    expect(root.className).toContain('bg-slate-50');
  });

  it('shows combined Round 1 and Round 2 progress across disciplines', () => {
    const mixedRaces = getCheatSheet(8).roundOneRaces;
    const mixed = playedDiscipline(8, { phase: 'group-stage' });
    mixed.scores = mixed.scores.filter((s) =>
      [mixedRaces[0], mixedRaces[1]].some((r) => s.raceId === `r1-${r.raceNum}`),
    );
    const ladies = { ...playedDiscipline(6, { phase: 'group-stage' }), scores: [] };
    useEventStore.setState({ disciplines: { ...createInitialDisciplines(), mixed, ladies } });

    renderShellRoot({ path: '/events/e1?d=all', canEdit: true });

    const mixedR2 = (getCheatSheet(8).roundTwoGroups ?? []).reduce((n, g) => n + g.races.length, 0);
    const total = mixedRaces.length + mixedR2 + getCheatSheet(6).roundOneRaces.length;
    expect(screen.getByText(`Race 2 of ${total}`)).toBeTruthy();
  });

  it("opens a discipline's Races tab from its finals pointer", () => {
    useEventStore.setState({
      disciplines: { ...createInitialDisciplines(), ladies: roundOneWonByLowerSlot(4) },
    });
    renderShellRoot({ path: '/events/e1?d=all', canEdit: true });

    fireEvent.click(screen.getByRole('button', { name: 'Open Ladies' }));

    expect(search().get('d')).toBe('ladies');
    expect(search().get('v')).toBe('races');
    expect(isSelected('Ladies')).toBe(true);
    expect(useEventStore.getState().activeDiscipline).toBe('ladies');
  });
});

describe('AppShell confirmed results', () => {
  const firstRace = getCheatSheet(8).roundOneRaces[0];

  function firstCardLabel() {
    const { teams } = useEventStore.getState().disciplines.mixed;
    const name = (slot: number) => teams.find((t) => t.slot === slot)!.name;
    return `Race ${firstRace.raceNum}: ${name(firstRace.homeSlot)} versus ${name(firstRace.awaySlot)}`;
  }

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    useEventStore.getState().resetEvent();
    useEventStore.setState({
      disciplines: {
        ...createInitialDisciplines(),
        mixed: { ...playedDiscipline(8), resultsConfirmed: true },
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('locks a confirmed discipline for an official until unlocked on this device', () => {
    // EventPage mounts the unlock provider around AppShell.
    render(
      <MemoryRouter initialEntries={['/events/e1?d=mixed&v=races']}>
        <EditAccessContext.Provider value={true}>
          <ResultsUnlockProvider>
            <AppShell />
          </ResultsUnlockProvider>
        </EditAccessContext.Provider>
      </MemoryRouter>,
    );

    // The Teams tab follows the official's own access, not the lock.
    expect(screen.getByRole('tab', { name: 'Teams' })).toBeTruthy();
    expect(screen.getByText('Results confirmed')).toBeTruthy();
    // A completed round folds Round 1; opening the fold is viewing, not editing.
    fireEvent.click(screen.getByRole('button', { name: 'Round 1' }));
    const card = screen.getByLabelText(firstCardLabel());
    expect(card.getAttribute('role')).toBeNull();
    fireEvent.click(card);
    expect(screen.queryByRole('button', { name: 'Clear result' })).toBeNull();

    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    fireEvent.click(screen.getByRole('button', { name: 'Unlock to edit' }));
    clock.mockReturnValue(now + 1000);
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Unlock' }));

    fireEvent.click(screen.getByLabelText(firstCardLabel()));
    expect(screen.getByRole('button', { name: 'Clear result' })).toBeTruthy();
    expect(useEventStore.getState().disciplines.mixed.resultsConfirmed).toBe(true);
  });
});
