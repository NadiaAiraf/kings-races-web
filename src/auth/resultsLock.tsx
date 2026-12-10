import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { EditAccessContext, useCanEdit } from './editAccess';
import { useEventStore } from '../store/eventStore';
import type { DisciplineKey } from '../domain/types';

/**
 * Confirmed results lock.
 *
 * Once an official confirms a discipline's results (resultsConfirmed, written
 * to Firestore), the discipline is read-only on every device. An official can
 * unlock it on their own device for a correction; that unlock is plain React
 * state in ResultsUnlockProvider, so it is never written anywhere and is gone
 * after leaving or switching the round, or reloading.
 *
 * This is accidental-edit protection, not access control: firestore.rules
 * cannot enforce it, because an unlocked official must still be able to write.
 */
interface ResultsUnlockValue {
  unlocked: ReadonlySet<DisciplineKey>;
  unlock: (discipline: DisciplineKey) => void;
  relock: (discipline: DisciplineKey) => void;
}

const NO_UNLOCKS: ResultsUnlockValue = {
  unlocked: new Set(),
  unlock: () => {},
  relock: () => {},
};

// Without a provider nothing can be unlocked, so a confirmed discipline stays locked.
const ResultsUnlockContext = createContext<ResultsUnlockValue>(NO_UNLOCKS);

/**
 * Holds this device's unlocks. Mounted inside EventPage's keyed EventView, so
 * switching round, leaving the page or signing in as someone else relocks.
 */
export function ResultsUnlockProvider({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState<ReadonlySet<DisciplineKey>>(() => new Set());
  const unlock = useCallback((discipline: DisciplineKey) => {
    setUnlocked((prev) => new Set(prev).add(discipline));
  }, []);
  const relock = useCallback((discipline: DisciplineKey) => {
    setUnlocked((prev) => {
      const next = new Set(prev);
      next.delete(discipline);
      return next;
    });
  }, []);
  const value = useMemo(() => ({ unlocked, unlock, relock }), [unlocked, unlock, relock]);
  return <ResultsUnlockContext.Provider value={value}>{children}</ResultsUnlockContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- hooks live beside their provider
export function useResultsUnlock(): ResultsUnlockValue {
  return useContext(ResultsUnlockContext);
}

/**
 * Whether the discipline's results are locked on this device: confirmed, in
 * phase 'complete' (the flag is ignored in any other phase), and not unlocked
 * here. Legacy rounds without the flag are never locked.
 */
// eslint-disable-next-line react-refresh/only-export-components -- hooks live beside their provider
export function useResultsLocked(discipline: DisciplineKey): boolean {
  const phase = useEventStore((s) => s.disciplines[discipline].phase);
  const confirmed = useEventStore((s) => !!s.disciplines[discipline].resultsConfirmed);
  const { unlocked } = useResultsUnlock();
  return phase === 'complete' && confirmed && !unlocked.has(discipline);
}

/**
 * Re-provides useCanEdit() as false for a locked discipline. Every mutating
 * control already gates itself on useCanEdit() (see editAccess.ts), so this
 * is how the lock reaches all of them, and new controls are locked
 * automatically. It never grants access the outer context does not.
 */
export function DisciplineEditAccess({
  discipline,
  children,
}: {
  discipline: DisciplineKey;
  children: ReactNode;
}) {
  const canEdit = useCanEdit();
  const locked = useResultsLocked(discipline);
  return (
    <EditAccessContext.Provider value={canEdit && !locked}>{children}</EditAccessContext.Provider>
  );
}
