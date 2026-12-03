import type { Team } from './types';
import { getCheatSheet } from './cheatSheets';
import { TEAM_COUNT_RANGE, type FormatVersion } from './formatVersion';

/** Slots for teams in seed order, from the version's seedMap once it has a sheet. */
export function assignSlots(names: string[], version: FormatVersion = 'v1.4'): Team[] {
  if (names.length >= TEAM_COUNT_RANGE[version].min) {
    const structure = getCheatSheet(names.length, version);
    return names.map((n, i) => ({ slot: structure.seedMap[i], name: n }));
  }
  return names.map((n, i) => ({ slot: i + 1, name: n }));
}
