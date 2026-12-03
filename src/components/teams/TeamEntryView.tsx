import { useState, useCallback } from 'react';
import type { DisciplineKey } from '../../domain/types';
import { useDisciplineState } from '../../hooks/useDisciplineState';
import { useEventStore } from '../../store/eventStore';
import { assignSlots } from '../../domain/assignSlots';
import { getValidTeamCountRange } from '../../domain/validation';
import { TeamInput } from './TeamInput';
import { TeamList } from './TeamList';
import { Toast } from '../shared/Toast';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { useCanEdit } from '../../auth/editAccess';
import { useSeedingOrder } from '../../seasons/leagueRounds';
import { CarryOverTeams } from './CarryOverTeams';

interface TeamEntryViewProps {
  discipline: DisciplineKey;
}

export function TeamEntryView({ discipline }: TeamEntryViewProps) {
  const { teams, teamCount, scores, phase, formatVersion } = useDisciplineState(discipline);
  const setTeams = useEventStore((s) => s.setTeams);
  const canEdit = useCanEdit();
  const seedingOrder = useSeedingOrder(discipline);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const { min, max } = getValidTeamCountRange(discipline, formatVersion);
  const atLimit = teamCount >= max;
  // A finished discipline (including one entered without races) is locked too.
  const hasScores = scores.length > 0 || phase === 'complete';

  const showChecklist =
    canEdit && teamCount === 0 && !hasScores && !!seedingOrder && seedingOrder.length > 0;

  const validationError = atLimit
    ? `Maximum ${max} teams for ${discipline}`
    : undefined;

  const label = discipline.charAt(0).toUpperCase() + discipline.slice(1);

  const handleAdd = useCallback(
    (name: string) => {
      if (atLimit) return;
      const allNames = [...teams.map((t) => t.name), name];
      const newTeams = assignSlots(allNames, formatVersion);
      setTeams(discipline, newTeams);
    },
    [teams, atLimit, discipline, setTeams, formatVersion]
  );

  const handleDelete = useCallback(
    (slot: number) => {
      if (hasScores) return;
      const removed = teams.find((t) => t.slot === slot);
      const remainingNames = teams
        .filter((t) => t.slot !== slot)
        .map((t) => t.name);
      const newTeams = assignSlots(remainingNames, formatVersion);
      setTeams(discipline, newTeams);
      if (removed) {
        setToastMessage(`Removed: ${removed.name}`);
      }
    },
    [teams, hasScores, discipline, setTeams, formatVersion]
  );

  // Entry order is seed order, so moving a team re-seeds it.
  const handleMove = useCallback(
    (index: number, direction: -1 | 1) => {
      if (hasScores) return;
      const names = teams.map((t) => t.name);
      const target = index + direction;
      if (target < 0 || target >= names.length) return;
      [names[index], names[target]] = [names[target], names[index]];
      setTeams(discipline, assignSlots(names, formatVersion));
    },
    [teams, hasScores, discipline, setTeams, formatVersion]
  );

  const handleCarryOver = useCallback(
    (names: string[]) => setTeams(discipline, assignSlots(names, formatVersion)),
    [discipline, setTeams, formatVersion]
  );

  const resetDiscipline = useEventStore((s) => s.resetDiscipline);

  const handleReset = useCallback(() => {
    resetDiscipline(discipline);
  }, [discipline, resetDiscipline]);

  const teamsPart = `all ${teamCount} team${teamCount === 1 ? '' : 's'}`;
  const resetDescription =
    scores.length === 0
      ? `This removes ${teamsPart} in ${label} for everyone.`
      : `This removes ${teamsPart} and ${scores.length} race result${scores.length === 1 ? '' : 's'} in ${label} for everyone.`;

  return (
    <div className="flex flex-col gap-4">
      {showChecklist && (
        <CarryOverTeams
          names={seedingOrder ?? []}
          max={max}
          onConfirm={handleCarryOver}
        />
      )}
      {canEdit && !showChecklist && (
        <TeamInput
          onAdd={handleAdd}
          disabled={atLimit || hasScores}
          error={validationError}
          existingNames={teams.map((t) => t.name)}
        />
      )}
      <p className="text-sm text-slate-500">{teamCount} teams entered</p>
      {teamCount < min && teamCount > 0 && (
        <p className="text-sm text-amber-600 dark:text-amber-400">Minimum {min} teams required</p>
      )}
      <TeamList
        teams={teams}
        onDelete={canEdit && !hasScores ? handleDelete : undefined}
        onMove={canEdit && !hasScores ? handleMove : undefined}
      />
      {canEdit && teamCount > 0 && (
        <ConfirmDialog
          triggerLabel={`Reset ${label}`}
          title={`Reset ${label}?`}
          description={resetDescription}
          confirmLabel={`Reset ${label}`}
          onConfirm={handleReset}
        />
      )}
      {toastMessage && (
        <Toast
          message={toastMessage}
          onDismiss={() => setToastMessage(null)}
        />
      )}
    </div>
  );
}
