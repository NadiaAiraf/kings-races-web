import type { FormatVersion } from './formatVersion';

export type DisciplineKey = 'mixed' | 'board' | 'ladies';
// 'not-run' is offered for Round 2 races and finals; both teams get it. In
// Round 2 neither team scores; in a final both share the higher placing.
export type RaceOutcome = 'win' | 'loss' | 'dsq' | 'not-run';

export interface Team {
  slot: number;      // Positional slot from cheat sheet (1, 2, 11, 12, etc.)
  name: string;      // User-entered team name
}

export interface RaceMatchup {
  raceNum: number;
  homeSlot: number;
  awaySlot: number;
}

export interface GroupDefinition {
  letter: string;       // 'A', 'B', 'C', etc.
  teamSlots: number[];  // e.g., [1, 2, 3, 4] for Group A
}

export interface RoundTwoGroupDefinition {
  groupNum: string;        // 'I', 'II', 'III', etc.
  seedingEntries: RoundTwoSeeding[];
  races: RoundTwoRace[];
}

export interface RoundTwoSeeding {
  positionCode: string;  // 'A1', 'B2', 'C3', etc.
  letter: string;        // Single letter used in R2 races
  label: string;         // 'Winner A', 'Runner Up B', etc.
}

export interface RoundTwoRace {
  raceNum: number;
  homeLetter: string;    // Letter reference (e.g., 'A')
  awayLetter: string;    // Letter reference (e.g., 'B')
}

export interface FinalsMatchup {
  label: string;          // '1st/2nd', '3rd/4th', etc.
  homeRef: string;        // Reference to R2 standing (e.g., 'Winner Group I')
  awayRef: string;        // Reference to R2 standing (e.g., 'Second Group I')
  optional?: boolean;     // Marked "*" on the sheet: raced only if time allows
}

export interface TournamentStructure {
  teamCount: number;
  seedMap: number[];
  groups: GroupDefinition[];
  roundOneRaces: RaceMatchup[];
  roundTwoGroups?: RoundTwoGroupDefinition[];
  finals: FinalsMatchup[];
  roundOneRaceCount: number;     // Expected count from spreadsheet for verification
  roundTwoRaceCount?: number;    // Expected count from spreadsheet for verification
  /** Race sheet version; undefined means v1.4. */
  formatVersion?: FormatVersion;
}

export interface Score {
  raceId: string;         // Unique key like "r1-3" (round 1, race 3)
  homeSlot: number;
  awaySlot: number;
  homeOutcome: RaceOutcome;
  awayOutcome: RaceOutcome;
}

export interface TeamStanding {
  slot: number;
  points: number;
  wins: number;
  losses: number;
  dsqs: number;
  played: number;
}

export interface DisciplineState {
  teams: Team[];
  teamCount: number;
  phase: 'setup' | 'group-stage' | 'round-two' | 'finals' | 'complete';
  scores: Score[];
  manualTiebreaks: Record<string, number[]>;  // groupKey -> ordered slot numbers (per D-07)
  /** Places entered by an official, keyed by team slot; they override the computed place. */
  placings: Record<string, number>;
  /** Officials' free-text note per race, keyed by raceId. */
  notes: Record<string, string>;
  /** Tie-break races switched on by an official, keyed by tiebreak group key; the value is the tied slots when switched on, so a changed tie is detected. */
  tiebreakRaces: Record<string, number[]>;
  /**
   * Race sheet version of the round; undefined means v1.4. Derived from the
   * event doc like teamCount, never written into a discipline.
   */
  formatVersion?: FormatVersion;
  /**
   * An official confirmed the final results, which locks the discipline on
   * every device until unlocked on one (see src/auth/resultsLock.tsx).
   * Absent means not confirmed (legacy rounds). Only meaningful in phase
   * 'complete'.
   */
  resultsConfirmed?: boolean;
}

export interface EventState {
  disciplines: Record<DisciplineKey, DisciplineState>;
  activeDiscipline: DisciplineKey;
}

// Discipline team count ranges per TEAM-02
export const DISCIPLINE_TEAM_RANGES: Record<DisciplineKey, { min: number; max: number }> = {
  mixed: { min: 4, max: 31 },
  board: { min: 4, max: 17 },
  ladies: { min: 4, max: 17 },
};
