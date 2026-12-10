import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { EditAccessContext } from '../../auth/editAccess';
import { ResultsUnlockProvider, useResultsLocked } from '../../auth/resultsLock';
import { CONFIRM_GUARD_MS } from '../shared/ConfirmDialog';
import { useEventStore } from '../../store/eventStore';
import { createInitialDisciplines } from '../../store/initialState';
import { playedDiscipline } from '../../domain/__fixtures__/playedDiscipline';
import type { DisciplineState } from '../../domain/types';
import { ResultsLockBar } from './ResultsLockBar';

const store = () => useEventStore.getState();

function seed(mixed: Partial<DisciplineState>) {
  useEventStore.setState({
    disciplines: { ...createInitialDisciplines(), mixed: { ...playedDiscipline(8), ...mixed } },
  });
}

function LockedProbe() {
  return <span data-testid="locked">{String(useResultsLocked('mixed'))}</span>;
}

function renderBar(canEdit: boolean) {
  return render(
    <EditAccessContext.Provider value={canEdit}>
      <ResultsUnlockProvider>
        <ResultsLockBar discipline="mixed" />
        <LockedProbe />
      </ResultsUnlockProvider>
    </EditAccessContext.Provider>
  );
}

function confirmIn(dialog: HTMLElement, name: string) {
  act(() => vi.advanceTimersByTime(CONFIRM_GUARD_MS));
  fireEvent.click(within(dialog).getByRole('button', { name }));
}

describe('ResultsLockBar', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    useEventStore.setState({ disciplines: createInitialDisciplines() });
  });

  it.each(['setup', 'group-stage', 'round-two', 'finals'] as const)(
    'renders nothing in phase %s',
    (phase) => {
      seed({ phase, resultsConfirmed: true });
      renderBar(true);
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.queryByText('Results confirmed')).toBeNull();
    }
  );

  it('offers an official Confirm results and writes only after confirming', () => {
    seed({ phase: 'complete' });
    renderBar(true);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm results' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Confirm these results?')).toBeTruthy();

    // A double tap straight after opening is ignored.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm results' }));
    expect(store().disciplines.mixed.resultsConfirmed).toBeUndefined();

    confirmIn(dialog, 'Confirm results');
    expect(store().disciplines.mixed.resultsConfirmed).toBe(true);
    expect(screen.getByText('Results confirmed')).toBeTruthy();
  });

  it('shows viewers nothing for unconfirmed results', () => {
    seed({ phase: 'complete' });
    const { container } = renderBar(false);
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.textContent).toBe('false');
  });

  it('shows viewers that results are confirmed, without buttons', () => {
    seed({ phase: 'complete', resultsConfirmed: true });
    renderBar(false);
    expect(screen.getByText('Results confirmed')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('lets an official unlock on this device with a warning and no store write', () => {
    seed({ phase: 'complete', resultsConfirmed: true });
    renderBar(true);
    const before = store().disciplines;
    fireEvent.click(screen.getByRole('button', { name: 'Unlock to edit' }));
    const dialog = screen.getByRole('alertdialog');
    const description = dialog.textContent ?? '';
    expect(description).toMatch(/only on this device/);
    expect(description).toMatch(/Round 2 groups, finals and final placings/);
    expect(description).toMatch(/locks again when you leave this round/);

    confirmIn(dialog, 'Unlock');
    expect(screen.getByTestId('locked').textContent).toBe('false');
    expect(store().disciplines).toBe(before);
    expect(screen.getByText(/Unlocked on this device/)).toBeTruthy();
  });

  it('locks again from Lock again without a dialog', () => {
    seed({ phase: 'complete', resultsConfirmed: true });
    renderBar(true);
    fireEvent.click(screen.getByRole('button', { name: 'Unlock to edit' }));
    confirmIn(screen.getByRole('alertdialog'), 'Unlock');
    fireEvent.click(screen.getByRole('button', { name: 'Lock again' }));
    expect(screen.getByTestId('locked').textContent).toBe('true');
    expect(screen.getByText('Results confirmed')).toBeTruthy();
  });
});
