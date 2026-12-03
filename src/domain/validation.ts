import type { DisciplineKey } from './types';
import { TEAM_COUNT_RANGE, type FormatVersion } from './formatVersion';

export interface ValidationResult {
  valid: boolean;
  reason?: string;
}

/** Most teams Board and Ladies take, whatever the race sheet version. */
const SMALL_DISCIPLINE_MAX = 17;

export function validateTeamCount(
  discipline: DisciplineKey,
  teamCount: number,
  version: FormatVersion = 'v1.4'
): ValidationResult {
  if (!Number.isInteger(teamCount)) {
    return { valid: false, reason: `Team count must be a whole number` };
  }

  const range = getValidTeamCountRange(discipline, version);
  if (teamCount < range.min || teamCount > range.max) {
    const label = discipline.charAt(0).toUpperCase() + discipline.slice(1);
    return {
      valid: false,
      reason: `${label} supports ${range.min}-${range.max} teams`,
    };
  }

  return { valid: true };
}

/**
 * Team counts a discipline takes under a race sheet version: the version's
 * range for Mixed, capped at 17 for Board and Ladies. For v1.4 this is
 * DISCIPLINE_TEAM_RANGES.
 */
export function getValidTeamCountRange(
  discipline: DisciplineKey,
  version: FormatVersion = 'v1.4'
): { min: number; max: number } {
  const { min, max } = TEAM_COUNT_RANGE[version];
  return { min, max: discipline === 'mixed' ? max : SMALL_DISCIPLINE_MAX };
}
