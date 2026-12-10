import { useCanEdit } from '../../auth/editAccess';
import { useResultsLocked, useResultsUnlock } from '../../auth/resultsLock';
import { useEventStore } from '../../store/eventStore';
import type { DisciplineKey } from '../../domain/types';
import { DISCIPLINE_LABELS } from '../../domain/csvExport';
import { ConfirmDialog } from '../shared/ConfirmDialog';

/**
 * Confirm results / Results confirmed / Unlock to edit for a completed
 * discipline. Rendered outside DisciplineEditAccess so it sees the official's
 * real access, not the locked one.
 */
export function ResultsLockBar({ discipline }: { discipline: DisciplineKey }) {
  const phase = useEventStore((s) => s.disciplines[discipline].phase);
  const confirmed = useEventStore((s) => !!s.disciplines[discipline].resultsConfirmed);
  const confirmResults = useEventStore((s) => s.confirmResults);
  const canEdit = useCanEdit();
  const locked = useResultsLocked(discipline);
  const { unlock, relock } = useResultsUnlock();
  const label = DISCIPLINE_LABELS[discipline];

  if (phase !== 'complete') return null;

  if (!confirmed) {
    if (!canEdit) return null;
    return (
      <div className="mb-4 flex items-center gap-3">
        <ConfirmDialog
          triggerLabel={`Confirm ${label} results`}
          title={`Confirm ${label} results?`}
          description={`This locks the ${label} results on every device so they cannot be changed by accident. An official can still unlock them on their own device if a correction is needed.`}
          confirmLabel="Confirm"
          onConfirm={() => confirmResults(discipline)}
          className="w-full"
        />
      </div>
    );
  }

  if (locked) {
    return (
      <div className="mb-4 flex min-h-[44px] items-center gap-3 rounded-sm border border-slate-300 bg-surface px-3">
        <p className="flex-1 text-sm font-semibold text-slate-900">Results confirmed</p>
        {canEdit && (
          <ConfirmDialog
            triggerLabel="Unlock to edit"
            title="Unlock results on this device?"
            description="Unlocking applies only on this device. Changing results can change Round 2 groups, finals and final placings. This discipline locks again when you leave this round."
            confirmLabel="Unlock"
            onConfirm={() => unlock(discipline)}
          />
        )}
      </div>
    );
  }

  // Confirmed but unlocked here: only an official can get here.
  return (
    <div className="mb-4 flex min-h-[44px] items-center gap-3 rounded-sm border border-amber-400 bg-amber-50 px-3">
      <p className="flex-1 text-sm font-semibold text-amber-900">
        Unlocked on this device. Locks again when you leave this round.
      </p>
      <button
        type="button"
        onClick={() => relock(discipline)}
        className="min-h-14 px-4 rounded-sm font-semibold text-sm bg-slate-100 text-slate-700"
      >
        Lock again
      </button>
    </div>
  );
}
