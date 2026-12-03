import { useCanEdit } from '../../auth/editAccess';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import type { FinalsPhase } from '../../hooks/useFinalsState';

interface NoFinalsConfirmProps {
  finalsPhase: FinalsPhase;
  onConfirm: () => void;
}

/**
 * For a format without finals (v2 9 teams): every place comes straight from
 * Round 2, so the official confirms the standings where finals would start.
 */
export function NoFinalsConfirm({ finalsPhase, onConfirm }: NoFinalsConfirmProps) {
  const canEdit = useCanEdit();

  switch (finalsPhase) {
    case 'blocked-incomplete':
    case 'blocked-ties':
      return (
        <div role="status" className="bg-slate-100 border border-slate-200 rounded-sm p-4">
          <p className="text-base text-slate-500">
            {finalsPhase === 'blocked-ties'
              ? 'Resolve tied standings below to confirm the final standings.'
              : 'Complete all group stage races to confirm the final standings.'}
          </p>
        </div>
      );
    case 'ready':
      return (
        <div role="status" aria-live="polite" className="bg-green-50 border border-green-200 rounded-sm p-4">
          <h2 className="text-lg font-semibold text-green-800">Group stage complete</h2>
          <p className="text-sm text-green-700 dark:text-green-400 mt-1">
            No finals in this format: every place comes from the Round 2 groups.
          </p>
          {canEdit ? (
            <ConfirmDialog
              triggerLabel="Confirm final standings"
              title="Confirm final standings?"
              description="Places are taken from the Round 2 groups as they stand, and the discipline is finished."
              confirmLabel="Confirm final standings"
              onConfirm={onConfirm}
              className="w-full mt-4 min-h-16 text-base bg-brand-600 text-white"
            />
          ) : (
            <p className="text-sm text-green-700 dark:text-green-400 mt-2">
              Waiting for an official to confirm the final standings.
            </p>
          )}
        </div>
      );
    default:
      return (
        <p className="text-sm text-slate-500 px-4 py-2">
          Final standings confirmed. See Standings for the places.
        </p>
      );
  }
}
