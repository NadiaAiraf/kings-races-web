import { useMemo } from 'react';
import { useEventStore } from '../store/eventStore';
import { cheatSheetFor } from '../domain/cheatSheets';
import type { DisciplineKey, TournamentStructure } from '../domain/types';

export function useDisciplineState(discipline: DisciplineKey) {
  const { teams, teamCount, scores, phase, manualTiebreaks, formatVersion } = useEventStore(
    (s) => s.disciplines[discipline]
  );

  // Null until the discipline has enough teams for its version's race sheet.
  const structure: TournamentStructure | null = useMemo(
    () => cheatSheetFor({ teamCount, formatVersion }),
    [teamCount, formatVersion]
  );

  return { teams, teamCount, scores, phase, structure, manualTiebreaks, formatVersion };
}
