import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EditAccessContext, useCanEdit } from './editAccess';
import {
  DisciplineEditAccess,
  ResultsUnlockProvider,
  useResultsLocked,
  useResultsUnlock,
} from './resultsLock';
import { useEventStore } from '../store/eventStore';
import { createInitialDisciplines } from '../store/initialState';
import { playedDiscipline, withUnplaceableTeams } from '../domain/__fixtures__/playedDiscipline';
import { RoundPlacingsTable } from '../components/results/RoundPlacingsTable';
import type { DisciplineKey, DisciplineState } from '../domain/types';

function seed(mixed: Partial<DisciplineState>) {
  const disciplines = createInitialDisciplines();
  useEventStore.setState({
    disciplines: {
      ...disciplines,
      mixed: { ...playedDiscipline(8), ...mixed },
      board: { ...playedDiscipline(8) },
    },
  });
}

function Probe({ discipline }: { discipline: DisciplineKey }) {
  const locked = useResultsLocked(discipline);
  return <span data-testid={`locked-${discipline}`}>{String(locked)}</span>;
}

function CanEditProbe({ id }: { id: string }) {
  return <span data-testid={id}>{String(useCanEdit())}</span>;
}

function UnlockButtons({ discipline }: { discipline: DisciplineKey }) {
  const { unlock, relock } = useResultsUnlock();
  return (
    <>
      <button type="button" onClick={() => unlock(discipline)}>
        unlock {discipline}
      </button>
      <button type="button" onClick={() => relock(discipline)}>
        relock {discipline}
      </button>
    </>
  );
}

function Tree({ canEdit = true }: { canEdit?: boolean }) {
  return (
    <EditAccessContext.Provider value={canEdit}>
      <ResultsUnlockProvider>
        <Probe discipline="mixed" />
        <UnlockButtons discipline="mixed" />
        <DisciplineEditAccess discipline="mixed">
          <CanEditProbe id="edit-mixed" />
        </DisciplineEditAccess>
        <DisciplineEditAccess discipline="board">
          <CanEditProbe id="edit-board" />
        </DisciplineEditAccess>
      </ResultsUnlockProvider>
    </EditAccessContext.Provider>
  );
}

const text = (id: string) => screen.getByTestId(id).textContent;

describe('useResultsLocked', () => {
  afterEach(() => {
    cleanup();
    useEventStore.setState({ disciplines: createInitialDisciplines() });
  });

  it('is locked for a confirmed complete discipline', () => {
    seed({ phase: 'complete', resultsConfirmed: true });
    render(<Tree />);
    expect(text('locked-mixed')).toBe('true');
  });

  it('is not locked for a legacy discipline without the flag', () => {
    seed({ phase: 'complete' });
    render(<Tree />);
    expect(text('locked-mixed')).toBe('false');
  });

  it.each(['group-stage', 'round-two', 'finals'] as const)(
    'ignores the flag in phase %s',
    (phase) => {
      seed({ phase, resultsConfirmed: true });
      render(<Tree />);
      expect(text('locked-mixed')).toBe('false');
    }
  );

  it('is locked when confirmed even without a provider', () => {
    seed({ phase: 'complete', resultsConfirmed: true });
    render(<Probe discipline="mixed" />);
    expect(text('locked-mixed')).toBe('true');
  });
});

describe('DisciplineEditAccess', () => {
  beforeEach(() => seed({ phase: 'complete', resultsConfirmed: true }));
  afterEach(() => {
    cleanup();
    useEventStore.setState({ disciplines: createInitialDisciplines() });
  });

  it('makes a confirmed discipline read-only for an official, leaving others editable', () => {
    render(<Tree />);
    expect(text('edit-mixed')).toBe('false');
    expect(text('edit-board')).toBe('true');
  });

  it('restores editing after an unlock on this device, and locks again on relock', () => {
    render(<Tree />);
    fireEvent.click(screen.getByRole('button', { name: 'unlock mixed' }));
    expect(text('edit-mixed')).toBe('true');
    expect(text('locked-mixed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'relock mixed' }));
    expect(text('edit-mixed')).toBe('false');
  });

  it('never escalates a viewer, even when unlocked', () => {
    seed({ phase: 'complete' });
    render(<Tree canEdit={false} />);
    expect(text('edit-mixed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'unlock mixed' }));
    expect(text('edit-mixed')).toBe('false');
  });

  it('relocks when the provider remounts (switching round or reloading)', () => {
    const { unmount } = render(<Tree />);
    fireEvent.click(screen.getByRole('button', { name: 'unlock mixed' }));
    expect(text('edit-mixed')).toBe('true');
    unmount();
    render(<Tree />);
    expect(text('edit-mixed')).toBe('false');
  });

  it('locks when another device confirms the results', () => {
    seed({ phase: 'complete' });
    render(<Tree />);
    expect(text('edit-mixed')).toBe('true');
    act(() => {
      useEventStore.setState((s) => ({
        disciplines: { ...s.disciplines, mixed: { ...s.disciplines.mixed, resultsConfirmed: true } },
      }));
    });
    expect(text('edit-mixed')).toBe('false');
  });

  it('hides official placing edits in a confirmed discipline', () => {
    useEventStore.setState({
      disciplines: {
        ...createInitialDisciplines(),
        mixed: { ...withUnplaceableTeams(playedDiscipline(8), 2), resultsConfirmed: true },
      },
    });
    render(
      <EditAccessContext.Provider value={true}>
        <ResultsUnlockProvider>
          <UnlockButtons discipline="mixed" />
          <DisciplineEditAccess discipline="mixed">
            <RoundPlacingsTable discipline="mixed" />
          </DisciplineEditAccess>
        </ResultsUnlockProvider>
      </EditAccessContext.Provider>
    );
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'unlock mixed' }));
    expect(screen.queryAllByRole('combobox').length).toBeGreaterThan(0);
  });
});
