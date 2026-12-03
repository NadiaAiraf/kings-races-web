// The race sheet versions, kept free of other domain imports so the event doc
// parser (also compiled for the Node rules tests) can use them.

/**
 * Which race sheets a round runs on:
 * - v1.4: the hand-transcribed cheat sheets (4-31 teams). Every round created
 *   before v2 has no formatVersion field and runs on these.
 * - v2: generated from full-race-sheets-v2.xlsx (3-30 teams), used by new rounds.
 * Stored on the event doc as formatVersion, written once at create; the values
 * must match firestore.rules.
 */
export type FormatVersion = 'v1.4' | 'v2';

export const FORMAT_VERSIONS: readonly FormatVersion[] = ['v1.4', 'v2'];

/** The version of a round without a formatVersion field. */
export const LEGACY_FORMAT_VERSION: FormatVersion = 'v1.4';

/** The version a newly created round is written with. */
export const NEW_ROUND_FORMAT_VERSION: FormatVersion = 'v2';

export const FORMAT_VERSION_LABELS: Record<FormatVersion, string> = {
  'v1.4': 'Race sheet v1.4',
  v2: 'Race sheet v2',
};

/** Team counts each version has a race sheet for. */
export const TEAM_COUNT_RANGE: Record<FormatVersion, { min: number; max: number }> = {
  'v1.4': { min: 4, max: 31 },
  v2: { min: 3, max: 30 },
};

export function isFormatVersion(value: unknown): value is FormatVersion {
  return typeof value === 'string' && (FORMAT_VERSIONS as readonly string[]).includes(value);
}

/**
 * The version of a stored round. An absent field is a pre-v2 production round,
 * so anything other than 'v2' is v1.4 (firestore.rules only allows 'v1.4' and
 * 'v2', so an unknown value cannot be written).
 */
export function resolveFormatVersion(value: unknown): FormatVersion {
  return value === 'v2' ? 'v2' : LEGACY_FORMAT_VERSION;
}
