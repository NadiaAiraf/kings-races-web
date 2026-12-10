import { describe, it, expect } from 'vitest';
import type { DisciplineState, Score } from '../domain/types';
import {
  buildNewEventDoc,
  createInitialDisciplines,
  diffDiscipline,
  parseDiscipline,
  parseDisciplines,
  parseEventDetail,
  parseEventSummary,
  seasonRoundName,
  toFirestoreDiscipline,
  validateNewEvent,
} from './eventDoc';

const score = (raceId: string, homeOutcome: Score['homeOutcome'] = 'win'): Score => ({
  raceId,
  homeSlot: 1,
  awaySlot: 2,
  homeOutcome,
  awayOutcome: homeOutcome === 'win' ? 'loss' : 'win',
});

const discipline = (overrides: Partial<DisciplineState> = {}): DisciplineState => ({
  teams: [
    { slot: 1, name: 'Kings' },
    { slot: 2, name: 'Imperial' },
  ],
  teamCount: 2,
  phase: 'group-stage',
  scores: [],
  manualTiebreaks: {},
  placings: {},
  notes: {},
  tiebreakRaces: {},
  ...overrides,
});

describe('toFirestoreDiscipline / parseDiscipline', () => {
  it('round-trips a discipline through the Firestore shape', () => {
    const state = discipline({ scores: [score('r1-1')], manualTiebreaks: { A: [1, 2] } });
    expect(parseDiscipline(toFirestoreDiscipline(state))).toEqual(state);
  });

  it('stores scores as a map keyed by race id', () => {
    const stored = toFirestoreDiscipline(discipline({ scores: [score('r1-1')] }));
    expect(stored.scores).toEqual({ 'r1-1': score('r1-1') });
  });

  it('does not store teamCount', () => {
    expect(toFirestoreDiscipline(discipline())).not.toHaveProperty('teamCount');
  });
});

describe('parseDiscipline', () => {
  it('returns the initial state for a missing discipline', () => {
    expect(parseDiscipline(undefined)).toEqual({
      teams: [],
      teamCount: 0,
      phase: 'setup',
      scores: [],
      manualTiebreaks: {},
      placings: {},
      notes: {},
      tiebreakRaces: {},
    });
  });

  it('derives teamCount from the teams array', () => {
    expect(parseDiscipline({ teams: [{ slot: 1, name: 'A' }], teamCount: 9 }).teamCount).toBe(1);
  });

  it('falls back to setup for an unknown phase', () => {
    expect(parseDiscipline({ phase: 'semi-finals' }).phase).toBe('setup');
  });

  it('drops malformed teams', () => {
    const parsed = parseDiscipline({ teams: [{ slot: 1, name: 'Kings' }, null, { slot: 'x' }] });
    expect(parsed.teams).toEqual([{ slot: 1, name: 'Kings' }]);
  });

  it('keeps a final recorded as not run', () => {
    const notRun = { ...score('fin-0'), homeOutcome: 'not-run', awayOutcome: 'not-run' };
    expect(parseDiscipline({ scores: { 'fin-0': notRun } }).scores).toEqual([notRun]);
  });

  it('drops malformed scores', () => {
    const parsed = parseDiscipline({
      scores: { 'r1-1': score('r1-1'), 'r1-2': { raceId: 'r1-2', homeOutcome: 'maybe' } },
    });
    expect(parsed.scores).toEqual([score('r1-1')]);
  });

  it('drops tiebreaks that are not lists of slots', () => {
    const parsed = parseDiscipline({ manualTiebreaks: { A: [1, 2], B: 'oops' } });
    expect(parsed.manualTiebreaks).toEqual({ A: [1, 2] });
  });

  it('resets a discipline with more teams than any cheat sheet supports', () => {
    const teams = Array.from({ length: 33 }, (_, i) => ({ slot: i + 1, name: `T${i}` }));
    expect(parseDiscipline({ teams, phase: 'group-stage', scores: { 'r1-1': score('r1-1') } })).toEqual(
      createInitialDisciplines().mixed
    );
  });

  it('keeps exactly 31 teams', () => {
    const teams = Array.from({ length: 31 }, (_, i) => ({ slot: i + 1, name: `T${i}` }));
    expect(parseDiscipline({ teams }).teamCount).toBe(31);
  });

  it('ignores a score whose key does not match its race id', () => {
    const parsed = parseDiscipline({ scores: { 'r1-9': score('r1-1') } });
    expect(parsed.scores).toEqual([]);
  });

  it('ignores scores stored as a list (not the Firestore shape)', () => {
    expect(parseDiscipline({ scores: [score('r1-1')] }).scores).toEqual([]);
  });

  it('returns the initial state for a non-object discipline', () => {
    expect(parseDiscipline('oops')).toEqual(createInitialDisciplines().mixed);
  });

  it('drops tiebreak lists that contain non-numbers', () => {
    expect(parseDiscipline({ manualTiebreaks: { A: [1, 'x'] } }).manualTiebreaks).toEqual({});
  });
});

describe('parseDisciplines', () => {
  it('fills in all three disciplines', () => {
    const result = parseDisciplines({ mixed: { phase: 'finals' } });
    expect(result.mixed.phase).toBe('finals');
    expect(result.board.phase).toBe('setup');
    expect(result.ladies.phase).toBe('setup');
  });
});

describe('parseEventSummary', () => {
  it('reads name and date', () => {
    expect(parseEventSummary('e1', { name: 'Round 2', date: '2026-11-14' })).toEqual({
      id: 'e1',
      name: 'Round 2',
      date: '2026-11-14',
      round: null,
    });
  });

  it('labels a round with no name', () => {
    expect(parseEventSummary('e1', {}).name).toBe('Untitled round');
  });

  it('reads where the round sits in the season', () => {
    const raw = { seasonId: '2025-26', league: 'northern', roundNumber: 3, venue: 'Halifax' };
    expect(parseEventSummary('e1', raw).round).toEqual(raw);
  });

  it('ignores a round number outside R1-R4', () => {
    const raw = { seasonId: '2025-26', league: 'northern', roundNumber: 5, venue: 'Halifax' };
    expect(parseEventSummary('e1', raw).round).toBeNull();
  });

  it('ignores an unknown league', () => {
    const raw = { seasonId: '2025-26', league: 'eastern', roundNumber: 1, venue: 'Ely' };
    expect(parseEventSummary('e1', raw).round).toBeNull();
  });
});

describe('seasonRoundName', () => {
  it('names a round after its number and venue', () => {
    expect(seasonRoundName(2, ' Hemel ')).toBe('R2 - Hemel');
  });

  it('falls back to the round number without a venue', () => {
    expect(seasonRoundName(1, '')).toBe('R1');
  });
});

describe('parseEventDetail', () => {
  it('includes parsed disciplines', () => {
    const detail = parseEventDetail('e1', { name: 'R', date: '2026-01-01' });
    expect(detail.disciplines.mixed.teams).toEqual([]);
  });

  it('defaults the race order to standard for a round created before race orders', () => {
    expect(parseEventDetail('e1', { name: 'R' }).raceOrder).toBe('standard');
  });

  it.each(['northern', 'ladies-board-blocks', 'standard'])('keeps a stored race order of %s', (raceOrder) => {
    expect(parseEventDetail('e1', { name: 'R', raceOrder }).raceOrder).toBe(raceOrder);
  });

  it.each(['bogus', 42, null])('falls back to standard for an invalid race order %s', (raceOrder) => {
    expect(parseEventDetail('e1', { name: 'R', raceOrder }).raceOrder).toBe('standard');
  });
});

describe('parseEventDetail race sheet version', () => {
  const thirtyOne = Array.from({ length: 31 }, (_, i) => ({ slot: i + 1, name: `T${i + 1}` }));
  const raw = {
    name: 'R',
    disciplines: {
      mixed: { teams: thirtyOne, phase: 'group-stage', scores: {}, manualTiebreaks: {}, placings: {} },
      board: { teams: thirtyOne.slice(0, 5), phase: 'group-stage', scores: {}, manualTiebreaks: {}, placings: {} },
    },
  };

  it('reads a round without formatVersion as v1.4, disciplines exactly as before', () => {
    const detail = parseEventDetail('e1', raw);
    expect(detail.formatVersion).toBe('v1.4');
    expect(detail.disciplines).toEqual(parseDisciplines(raw.disciplines));
    expect(detail.disciplines.mixed).not.toHaveProperty('formatVersion');
    expect(detail.disciplines.mixed.teamCount).toBe(31);
  });

  it('marks every discipline of a v2 round and resets one with more than 30 teams', () => {
    const detail = parseEventDetail('e1', { ...raw, formatVersion: 'v2' });
    expect(detail.formatVersion).toBe('v2');
    for (const d of Object.values(detail.disciplines)) expect(d.formatVersion).toBe('v2');
    expect(detail.disciplines.mixed.teamCount).toBe(0);
    expect(detail.disciplines.board.teamCount).toBe(5);
  });

  it.each(['v3', 42, null, 'v1.4'])('reads formatVersion %s as v1.4', (formatVersion) => {
    const detail = parseEventDetail('e1', { ...raw, formatVersion });
    expect(detail.formatVersion).toBe('v1.4');
    expect(detail.disciplines.board).not.toHaveProperty('formatVersion');
  });

  it('parseDisciplines with v2 caps at 30 teams', () => {
    expect(parseDisciplines(raw.disciplines, 'v2').mixed.teamCount).toBe(0);
    expect(parseDisciplines(raw.disciplines, 'v1.4').mixed.teamCount).toBe(31);
  });
});

describe('buildNewEventDoc', () => {
  it('writes new rounds on the v2 race sheets', () => {
    const doc = buildNewEventDoc({ name: 'R', date: '2026-11-14' }, 'uid-1', () => 'TS');
    expect(doc.formatVersion).toBe('v2');
  });

  it('never writes formatVersion into a discipline', () => {
    const state = discipline({ formatVersion: 'v2' });
    expect(toFirestoreDiscipline(state)).not.toHaveProperty('formatVersion');
  });

  it('a reset of a v2 discipline still rewrites the whole discipline', () => {
    const prev = discipline({ formatVersion: 'v2' });
    const next = { ...createInitialDisciplines().mixed, formatVersion: 'v2' as const };
    const changes = diffDiscipline(prev, next);
    expect(changes).toHaveLength(1);
    expect(changes[0].path).toEqual([]);
    expect(changes[0].value).not.toHaveProperty('formatVersion');
  });

  it('trims the name and attributes the event to the creator', () => {
    const doc = buildNewEventDoc({ name: '  Round 1  ', date: '2026-11-14' }, 'uid-1', () => 'TS');
    expect(doc).toMatchObject({
      name: 'Round 1',
      date: '2026-11-14',
      createdBy: 'uid-1',
      createdAt: 'TS',
      updatedAt: 'TS',
    });
  });

  it('includes all three disciplines in Firestore shape', () => {
    const doc = buildNewEventDoc({ name: 'R', date: '2026-11-14' }, 'uid-1', () => 'TS');
    const initial = toFirestoreDiscipline(createInitialDisciplines().mixed);
    expect(doc.disciplines).toEqual({ mixed: initial, board: initial, ladies: initial });
  });

  it('leaves the race order out, so the create payload is unchanged', () => {
    const doc = buildNewEventDoc({ name: 'R', date: '2026-11-14' }, 'uid-1', () => 'TS');
    expect(doc).not.toHaveProperty('raceOrder');
  });

  it('omits season fields for a round outside any season', () => {
    const doc = buildNewEventDoc({ name: 'R', date: '2026-11-14' }, 'uid-1', () => 'TS');
    expect(doc).not.toHaveProperty('seasonId');
  });

  it('stores where the round sits in the season with a trimmed venue', () => {
    const round = { seasonId: '2026-27', league: 'southern' as const, roundNumber: 1, venue: ' Hemel ' };
    const doc = buildNewEventDoc({ name: 'R1', date: '2026-11-14', round }, 'uid-1', () => 'TS');
    expect(doc).toMatchObject({ ...round, venue: 'Hemel' });
  });
});

describe('placings', () => {
  it('round-trips placings through the Firestore shape', () => {
    const state = discipline({ placings: { '2': 5 } });
    expect(parseDiscipline(toFirestoreDiscipline(state)).placings).toEqual({ '2': 5 });
  });

  it('defaults placings for a round stored before placings existed', () => {
    expect(parseDiscipline({ phase: 'complete' }).placings).toEqual({});
  });

  it('drops a place that is not a whole number from 1 to 31', () => {
    expect(parseDiscipline({ placings: { '1': 0, '2': 3.5, '3': 'x', '4': 32, '5': 6 } }).placings).toEqual({
      '5': 6,
    });
  });

  it('writes a changed place as its own field', () => {
    const prev = discipline({ placings: { '1': 3 } });
    const next = discipline({ placings: { '1': 4 } });
    expect(diffDiscipline(prev, next)).toEqual([{ path: ['placings', '1'], value: 4 }]);
  });

  it('deletes a removed place', () => {
    const prev = discipline({ placings: { '1': 3 } });
    expect(diffDiscipline(prev, discipline())).toEqual([{ path: ['placings', '1'], value: undefined }]);
  });
});

describe('notes', () => {
  it('omits the notes key when there are no notes', () => {
    expect(toFirestoreDiscipline(discipline())).not.toHaveProperty('notes');
  });

  it('round-trips notes through the Firestore shape', () => {
    const state = discipline({ notes: { 'r1-1': "Summit racer 2 DSQ'd at gate 4" } });
    const stored = toFirestoreDiscipline(state);
    expect(stored.notes).toEqual({ 'r1-1': "Summit racer 2 DSQ'd at gate 4" });
    expect(parseDiscipline(stored).notes).toEqual(state.notes);
  });

  it('writes no notes key in any discipline of a new event', () => {
    const doc = buildNewEventDoc({ name: 'R', date: '2026-11-14' }, 'uid-1', () => 'TS');
    for (const d of Object.values(doc.disciplines)) expect(d).not.toHaveProperty('notes');
  });

  it('defaults notes for a discipline stored without notes', () => {
    expect(parseDiscipline({ phase: 'complete' }).notes).toEqual({});
  });

  it('drops notes that are not strings', () => {
    expect(parseDiscipline({ notes: { 'r1-1': 5, 'r1-2': null, 'r1-3': 'ok' } }).notes).toEqual({
      'r1-3': 'ok',
    });
  });

  it('trims notes and drops ones that are empty after trimming', () => {
    expect(parseDiscipline({ notes: { 'r1-1': '  late start  ', 'r1-2': '   ' } }).notes).toEqual({
      'r1-1': 'late start',
    });
  });

  it('caps a note longer than 200 characters at 200', () => {
    expect(parseDiscipline({ notes: { 'r1-1': 'x'.repeat(250) } }).notes['r1-1']).toHaveLength(200);
  });

  it('writes a new or changed note as its own field', () => {
    const prev = discipline({ notes: { 'r1-1': 'old' } });
    const next = discipline({ notes: { 'r1-1': 'new', 'r1-2': 'added' } });
    expect(diffDiscipline(prev, next)).toEqual([
      { path: ['notes', 'r1-1'], value: 'new' },
      { path: ['notes', 'r1-2'], value: 'added' },
    ]);
  });

  it('deletes a removed note', () => {
    const prev = discipline({ notes: { 'r1-1': 'old' } });
    expect(diffDiscipline(prev, discipline())).toEqual([{ path: ['notes', 'r1-1'], value: undefined }]);
  });

  it('replaces the whole discipline when one with only notes is reset', () => {
    const prev = { ...createInitialDisciplines().mixed, notes: { 'r1-1': 'old' } };
    const reset = createInitialDisciplines().mixed;
    const changes = diffDiscipline(prev, reset);
    expect(changes).toEqual([{ path: [], value: toFirestoreDiscipline(reset) }]);
    expect(changes[0].value).not.toHaveProperty('notes');
  });
});

describe('tiebreakRaces', () => {
  it('omits the tiebreakRaces key when no group has tie-break races', () => {
    expect(toFirestoreDiscipline(discipline())).not.toHaveProperty('tiebreakRaces');
  });

  it('writes tiebreakRaces when a group has them', () => {
    const state = discipline({ tiebreakRaces: { A: [2, 3, 4] } });
    expect(toFirestoreDiscipline(state).tiebreakRaces).toEqual({ A: [2, 3, 4] });
  });

  it('round-trips tiebreakRaces through the Firestore shape', () => {
    const state = discipline({ tiebreakRaces: { A: [2, 3, 4], 'r2-I': [1, 5, 9] } });
    expect(parseDiscipline(toFirestoreDiscipline(state)).tiebreakRaces).toEqual(state.tiebreakRaces);
  });

  it('writes no tiebreakRaces key in any discipline of a new event', () => {
    const doc = buildNewEventDoc({ name: 'R', date: '2026-11-14' }, 'uid-1', () => 'TS');
    for (const d of Object.values(doc.disciplines)) expect(d).not.toHaveProperty('tiebreakRaces');
  });

  it('defaults tiebreakRaces for a discipline stored without them', () => {
    expect(parseDiscipline({ phase: 'complete' }).tiebreakRaces).toEqual({});
  });

  it('defaults tiebreakRaces when stored as something other than a map', () => {
    expect(parseDiscipline({ tiebreakRaces: [[1, 2, 3]] }).tiebreakRaces).toEqual({});
  });

  it('drops entries that are not lists of slot numbers', () => {
    expect(
      parseDiscipline({ tiebreakRaces: { A: true, B: [1, 'x'], C: [1, 2, 3] } }).tiebreakRaces
    ).toEqual({ C: [1, 2, 3] });
  });

  it('writes a new or changed group as its own field', () => {
    const prev = discipline({ tiebreakRaces: { A: [1, 2, 3] } });
    const next = discipline({ tiebreakRaces: { A: [1, 2, 4], B: [5, 6, 7] } });
    expect(diffDiscipline(prev, next)).toEqual([
      { path: ['tiebreakRaces', 'A'], value: [1, 2, 4] },
      { path: ['tiebreakRaces', 'B'], value: [5, 6, 7] },
    ]);
  });

  it('deletes a removed group and its tie-break results', () => {
    const prev = discipline({
      tiebreakRaces: { A: [1, 2, 3] },
      scores: [score('r1-1'), score('tb-A-r1-1')],
    });
    const next = discipline({ scores: [prev.scores[0]] });
    expect(diffDiscipline(prev, next)).toEqual([
      { path: ['scores', 'tb-A-r1-1'], value: undefined },
      { path: ['tiebreakRaces', 'A'], value: undefined },
    ]);
  });

  it('replaces the whole discipline when one with only tie-break races is reset', () => {
    const prev = { ...createInitialDisciplines().mixed, tiebreakRaces: { A: [1, 2, 3] } };
    const reset = createInitialDisciplines().mixed;
    const changes = diffDiscipline(prev, reset);
    expect(changes).toEqual([{ path: [], value: toFirestoreDiscipline(reset) }]);
  });
});

describe('diffDiscipline', () => {
  it('returns no changes for identical state', () => {
    const state = discipline({ scores: [score('r1-1')] });
    expect(diffDiscipline(state, { ...state })).toEqual([]);
  });

  it('writes a new score as its own field', () => {
    const prev = discipline();
    const next = discipline({ scores: [score('r1-1')] });
    expect(diffDiscipline(prev, next)).toEqual([{ path: ['scores', 'r1-1'], value: score('r1-1') }]);
  });

  it('writes a changed score', () => {
    const prev = discipline({ scores: [score('r1-1', 'win')] });
    const next = discipline({ scores: [score('r1-1', 'dsq')] });
    expect(diffDiscipline(prev, next)).toEqual([
      { path: ['scores', 'r1-1'], value: score('r1-1', 'dsq') },
    ]);
  });

  it('deletes a removed score', () => {
    const prev = discipline({ scores: [score('r1-1')] });
    const next = discipline({ scores: [] });
    expect(diffDiscipline(prev, next)).toEqual([{ path: ['scores', 'r1-1'], value: undefined }]);
  });

  it('writes the phase alone', () => {
    expect(diffDiscipline(discipline(), discipline({ phase: 'round-two' }))).toEqual([
      { path: ['phase'], value: 'round-two' },
    ]);
  });

  it('writes a tiebreak as its own field', () => {
    expect(diffDiscipline(discipline(), discipline({ manualTiebreaks: { A: [2, 1] } }))).toEqual([
      { path: ['manualTiebreaks', 'A'], value: [2, 1] },
    ]);
  });

  it('writes teams whole when they change', () => {
    const teams = [{ slot: 1, name: 'Kings' }];
    expect(diffDiscipline(discipline(), discipline({ teams, teamCount: 1 }))).toEqual([
      { path: ['teams'], value: teams },
    ]);
  });

  it('replaces the whole discipline when it is reset', () => {
    const prev = discipline({ scores: [score('r1-1')], manualTiebreaks: { A: [1, 2] } });
    const reset = createInitialDisciplines().mixed;
    expect(diffDiscipline(prev, reset)).toEqual([
      { path: [], value: toFirestoreDiscipline(reset) },
    ]);
  });

  it('writes nothing when an already-empty discipline is reset', () => {
    const empty = createInitialDisciplines().mixed;
    expect(diffDiscipline(empty, createInitialDisciplines().mixed)).toEqual([]);
  });

  it('writes nothing for teams that are equal but a new array', () => {
    const prev = discipline();
    expect(diffDiscipline(prev, { ...prev, teams: prev.teams.map((t) => ({ ...t })) })).toEqual([]);
  });

  it('writes nothing for a re-recorded score with the same outcome', () => {
    const prev = discipline({ scores: [score('r1-1')] });
    expect(diffDiscipline(prev, discipline({ scores: [score('r1-1')] }))).toEqual([]);
  });

  it('writes a tiebreak whose order changed', () => {
    const prev = discipline({ manualTiebreaks: { A: [1, 2] } });
    expect(diffDiscipline(prev, discipline({ manualTiebreaks: { A: [2, 1] } }))).toEqual([
      { path: ['manualTiebreaks', 'A'], value: [2, 1] },
    ]);
  });

  it('deletes only the tiebreak that was removed', () => {
    const prev = discipline({ manualTiebreaks: { A: [1, 2], B: [3, 4] } });
    expect(diffDiscipline(prev, discipline({ manualTiebreaks: { B: [3, 4] } }))).toEqual([
      { path: ['manualTiebreaks', 'A'], value: undefined },
    ]);
  });
});

describe('validateNewEvent', () => {
  it('accepts a name and ISO date', () => {
    expect(validateNewEvent({ name: 'Round 1', date: '2026-11-14' })).toBeNull();
  });

  it('rejects a blank name', () => {
    expect(validateNewEvent({ name: '   ', date: '2026-11-14' })).toBe('Enter a name');
  });

  it('rejects a name over 100 characters', () => {
    expect(validateNewEvent({ name: 'x'.repeat(101), date: '2026-11-14' })).toMatch(/100/);
  });

  it('rejects an impossible calendar date', () => {
    expect(validateNewEvent({ name: 'Round 1', date: '2026-02-30' })).toBe('Choose a date');
  });

  it('rejects a missing date', () => {
    expect(validateNewEvent({ name: 'Round 1', date: '' })).toBe('Choose a date');
  });

  it('rejects a season round with no venue', () => {
    const round = { seasonId: '2026-27', league: 'southern' as const, roundNumber: 1, venue: ' ' };
    expect(validateNewEvent({ name: 'R1', date: '2026-11-14', round })).toBe('Enter a venue');
  });

  it('rejects a venue over 60 characters', () => {
    const round = {
      seasonId: '2026-27',
      league: 'southern' as const,
      roundNumber: 1,
      venue: 'x'.repeat(61),
    };
    expect(validateNewEvent({ name: 'R1', date: '2026-11-14', round })).toMatch(/60/);
  });
});

describe('resultsConfirmed', () => {
  it('reads a confirmed discipline', () => {
    const raw = { ...toFirestoreDiscipline(discipline({ phase: 'complete' })), resultsConfirmed: true };
    expect(parseDiscipline(raw).resultsConfirmed).toBe(true);
  });

  it.each([false, 'yes', 1, null])('treats resultsConfirmed %j as not confirmed', (value) => {
    const raw = { ...toFirestoreDiscipline(discipline({ phase: 'complete' })), resultsConfirmed: value };
    expect(parseDiscipline(raw)).not.toHaveProperty('resultsConfirmed');
  });

  it('parses a legacy discipline without the field exactly as before', () => {
    const state = discipline({ phase: 'complete', scores: [score('r1-1')] });
    const parsed = parseDiscipline(toFirestoreDiscipline(state));
    expect(parsed).toEqual(state);
    expect(parsed).not.toHaveProperty('resultsConfirmed');
  });

  it('writes resultsConfirmed only when true', () => {
    expect(toFirestoreDiscipline(discipline({ resultsConfirmed: true }))).toMatchObject({
      resultsConfirmed: true,
    });
    expect(toFirestoreDiscipline(discipline())).not.toHaveProperty('resultsConfirmed');
    expect(toFirestoreDiscipline(discipline({ resultsConfirmed: false }))).not.toHaveProperty(
      'resultsConfirmed'
    );
  });

  it('round-trips a confirmed discipline', () => {
    const state = discipline({ phase: 'complete', resultsConfirmed: true });
    expect(parseDiscipline(toFirestoreDiscipline(state))).toEqual(state);
  });

  it('writes no resultsConfirmed key in any discipline of a new event', () => {
    const doc = buildNewEventDoc({ name: 'R1', date: '2026-11-14' }, 'uid', () => 'ts');
    for (const d of Object.values(doc.disciplines)) expect(d).not.toHaveProperty('resultsConfirmed');
  });

  it('writes a confirm as its own field', () => {
    const prev = discipline({ phase: 'complete' });
    const next = { ...prev, resultsConfirmed: true };
    expect(diffDiscipline(prev, next)).toEqual([{ path: ['resultsConfirmed'], value: true }]);
  });

  it('deletes the field when a discipline is unconfirmed', () => {
    const prev = discipline({ phase: 'complete', resultsConfirmed: true });
    const { resultsConfirmed: _omit, ...next } = prev;
    void _omit;
    expect(diffDiscipline(prev, next)).toEqual([{ path: ['resultsConfirmed'], value: undefined }]);
  });

  it('writes nothing for an unchanged confirm', () => {
    const prev = discipline({ phase: 'complete', resultsConfirmed: true });
    expect(diffDiscipline(prev, { ...prev })).toEqual([]);
  });

  it('replaces the whole discipline when a confirmed one is reset, dropping the flag', () => {
    const prev = { ...createInitialDisciplines().mixed, resultsConfirmed: true };
    const reset = createInitialDisciplines().mixed;
    const changes = diffDiscipline(prev, reset);
    expect(changes).toEqual([{ path: [], value: toFirestoreDiscipline(reset) }]);
    expect(changes[0].value).not.toHaveProperty('resultsConfirmed');
  });
});
