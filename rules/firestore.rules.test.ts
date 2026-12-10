import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { buildNewEventDoc } from '../src/events/eventDoc';

const APPROVED_UID = 'official-1';
const UNAPPROVED_UID = 'stranger-1';
const EVENT_ID = 'event-1';

// firebase emulators:exec sets FIRESTORE_EMULATOR_HOST, so the tests can also
// run against an emulator on another port.
const [EMULATOR_HOST, EMULATOR_PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');

let testEnv: RulesTestEnvironment;

const serverTimestamp = () => firebase.firestore.FieldValue.serverTimestamp();

// Firestore shape of a discipline (see FirestoreDiscipline in eventDoc.ts).
const emptyDiscipline = () => ({ teams: [], phase: 'setup', scores: {}, manualTiebreaks: {} });

// The exact payload the app sends when creating an event.
const newEvent = (createdBy: string) =>
  buildNewEventDoc({ name: 'Round 1', date: '2026-11-14' }, createdBy, serverTimestamp);

// A round created before race sheet versions: no formatVersion field (v1.4).
async function seedLegacyEvent(id = EVENT_ID) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const { formatVersion: _omit, ...legacy } = newEvent(APPROVED_UID);
    void _omit;
    await ctx.firestore().doc(`events/${id}`).set({
      ...legacy,
      createdAt: new Date('2026-11-01'),
      updatedAt: new Date('2026-11-01'),
    });
  });
}

const anonDb = () => testEnv.unauthenticatedContext().firestore();
const approvedDb = () => testEnv.authenticatedContext(APPROVED_UID).firestore();
const unapprovedDb = () => testEnv.authenticatedContext(UNAPPROVED_UID).firestore();

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-kings-races',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: EMULATOR_HOST, port: Number(EMULATOR_PORT) },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`approvedUsers/${APPROVED_UID}`).set({ note: 'race official' });
    await db.doc(`events/${EVENT_ID}`).set({
      ...newEvent(APPROVED_UID),
      createdAt: new Date('2026-11-01'),
      updatedAt: new Date('2026-11-01'),
    });
  });
});

describe('events: anonymous user', () => {
  it('can read an event', async () => {
    await assertSucceeds(anonDb().doc(`events/${EVENT_ID}`).get());
  });

  it('can list events', async () => {
    await assertSucceeds(anonDb().collection('events').orderBy('date', 'desc').limit(40).get());
  });

  it('cannot list events without a limit', async () => {
    await assertFails(anonDb().collection('events').orderBy('date', 'desc').get());
  });

  it('cannot list more than 40 events at once', async () => {
    await assertFails(anonDb().collection('events').orderBy('date', 'desc').limit(41).get());
  });

  it('cannot create an event', async () => {
    await assertFails(anonDb().collection('events').add(newEvent('anyone')));
  });

  it('cannot update an event', async () => {
    await assertFails(
      anonDb().doc(`events/${EVENT_ID}`).update({ name: 'Hacked', updatedAt: serverTimestamp() })
    );
  });

  it('cannot delete an event', async () => {
    await assertFails(anonDb().doc(`events/${EVENT_ID}`).delete());
  });
});

describe('events: signed-in user who is not approved', () => {
  it('can read an event', async () => {
    await assertSucceeds(unapprovedDb().doc(`events/${EVENT_ID}`).get());
  });

  it('cannot create an event', async () => {
    await assertFails(unapprovedDb().collection('events').add(newEvent(UNAPPROVED_UID)));
  });

  it('cannot delete an event', async () => {
    await assertFails(unapprovedDb().doc(`events/${EVENT_ID}`).delete());
  });

  it('cannot update a discipline', async () => {
    await assertFails(
      unapprovedDb()
        .doc(`events/${EVENT_ID}`)
        .update({ 'disciplines.mixed': emptyDiscipline(), updatedAt: serverTimestamp() })
    );
  });
});

describe('events: approved user', () => {
  it('can create an event as themselves', async () => {
    await assertSucceeds(approvedDb().collection('events').add(newEvent(APPROVED_UID)));
  });

  it('cannot create an event attributed to someone else', async () => {
    await assertFails(approvedDb().collection('events').add(newEvent(UNAPPROVED_UID)));
  });

  it('cannot create an event with a client-chosen createdAt', async () => {
    await assertFails(
      approvedDb()
        .collection('events')
        .add({ ...newEvent(APPROVED_UID), createdAt: new Date('2020-01-01') })
    );
  });

  it('cannot create an event with an empty name', async () => {
    await assertFails(
      approvedDb().collection('events').add({ ...newEvent(APPROVED_UID), name: '' })
    );
  });

  it('cannot create an event with unexpected fields', async () => {
    await assertFails(
      approvedDb().collection('events').add({ ...newEvent(APPROVED_UID), admin: true })
    );
  });

  it('can update a single discipline', async () => {
    await assertSucceeds(
      approvedDb()
        .doc(`events/${EVENT_ID}`)
        .update({
          'disciplines.board': { ...emptyDiscipline(), phase: 'group-stage' },
          updatedAt: serverTimestamp(),
        })
    );
  });

  it('cannot change createdBy', async () => {
    await assertFails(
      approvedDb()
        .doc(`events/${EVENT_ID}`)
        .update({ createdBy: 'someone-else', updatedAt: serverTimestamp() })
    );
  });

  it('cannot add an unknown discipline', async () => {
    await assertFails(
      approvedDb()
        .doc(`events/${EVENT_ID}`)
        .update({ 'disciplines.snowboard': emptyDiscipline(), updatedAt: serverTimestamp() })
    );
  });

  it('can delete an event', async () => {
    await assertSucceeds(approvedDb().doc(`events/${EVENT_ID}`).delete());
  });
});

describe('events: approved user field-level scoring', () => {
  const eventDoc = () => approvedDb().doc(`events/${EVENT_ID}`);
  const score = {
    raceId: 'r1-1',
    homeSlot: 1,
    awaySlot: 2,
    homeOutcome: 'win',
    awayOutcome: 'loss',
  };

  it('can write a single score field', async () => {
    await assertSucceeds(
      eventDoc().update(
        new firebase.firestore.FieldPath('disciplines', 'mixed', 'scores', 'r1-1'),
        score,
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('can write only the phase field', async () => {
    await assertSucceeds(
      eventDoc().update({ 'disciplines.mixed.phase': 'round-two', updatedAt: serverTimestamp() })
    );
  });

  it('cannot set an unknown phase', async () => {
    await assertFails(
      eventDoc().update({ 'disciplines.mixed.phase': 'semi-finals', updatedAt: serverTimestamp() })
    );
  });

  it('cannot store more than 31 teams in a discipline', async () => {
    const teams = Array.from({ length: 32 }, (_, i) => ({ slot: i + 1, name: `Team ${i + 1}` }));
    await assertFails(
      eventDoc().update({ 'disciplines.mixed.teams': teams, updatedAt: serverTimestamp() })
    );
  });

  it('cannot add unknown fields to a discipline', async () => {
    await assertFails(
      eventDoc().update({ 'disciplines.mixed.teamCount': 4, updatedAt: serverTimestamp() })
    );
  });
});

describe('events: field-level write shapes the app sends', () => {
  const FieldPath = firebase.firestore.FieldPath;
  const FieldValue = firebase.firestore.FieldValue;
  const eventDoc = () => approvedDb().doc(`events/${EVENT_ID}`);
  const score = { raceId: 'r1-1', homeSlot: 1, awaySlot: 2, homeOutcome: 'win', awayOutcome: 'loss' };
  const teams = [
    { slot: 1, name: 'Kings' },
    { slot: 2, name: 'Imperial' },
  ];

  const seedScoredMixed = () =>
    testEnv.withSecurityRulesDisabled((ctx) =>
      ctx
        .firestore()
        .doc(`events/${EVENT_ID}`)
        .update({ 'disciplines.mixed.teams': teams, 'disciplines.mixed.scores': { 'r1-1': score } })
    );

  it('can clear a score with deleteField', async () => {
    await seedScoredMixed();
    await assertSucceeds(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'scores', 'r1-1'),
        FieldValue.delete(),
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('can write a single tiebreak field', async () => {
    await assertSucceeds(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'manualTiebreaks', 'A'),
        [2, 1],
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('can write a single placing field', async () => {
    await assertSucceeds(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'placings', '11'),
        7,
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('cannot store placings as a list', async () => {
    await assertFails(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'placings'),
        [7],
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('can write a single note field', async () => {
    await assertSucceeds(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'notes', 'r1-1'),
        "Summit racer 2 DSQ'd at gate 4",
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('can delete a note field', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      ctx.firestore().doc(`events/${EVENT_ID}`).update({ 'disciplines.mixed.notes': { 'r1-1': 'late start' } })
    );
    await assertSucceeds(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'notes', 'r1-1'),
        FieldValue.delete(),
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('cannot store notes as a list', async () => {
    await assertFails(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'notes'),
        ['x'],
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('cannot store more than 200 notes', async () => {
    const notes = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`r1-${i + 1}`, 'x']));
    await assertFails(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'notes'),
        notes,
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('can confirm results with a single resultsConfirmed field', async () => {
    await assertSucceeds(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'resultsConfirmed'),
        true,
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('can delete the resultsConfirmed field', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      ctx.firestore().doc(`events/${EVENT_ID}`).update({ 'disciplines.mixed.resultsConfirmed': true })
    );
    await assertSucceeds(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'resultsConfirmed'),
        FieldValue.delete(),
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('cannot store resultsConfirmed as a non-boolean', async () => {
    await assertFails(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'resultsConfirmed'),
        'yes',
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('can still score a legacy discipline without resultsConfirmed', async () => {
    await assertSucceeds(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'manualTiebreaks', 'A'),
        [2, 1],
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('can write a single tie-break races field', async () => {
    await assertSucceeds(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'tiebreakRaces', 'A'),
        [2, 3, 4],
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('can delete a tie-break races field', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      ctx.firestore().doc(`events/${EVENT_ID}`).update({ 'disciplines.mixed.tiebreakRaces': { A: [2, 3, 4] } })
    );
    await assertSucceeds(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'tiebreakRaces', 'A'),
        FieldValue.delete(),
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('can write a tie-break race score', async () => {
    await assertSucceeds(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'scores', 'tb-A-r1-3'),
        { raceId: 'tb-A-r1-3', homeSlot: 3, awaySlot: 2, homeOutcome: 'win', awayOutcome: 'loss' },
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('cannot store tie-break races as a list', async () => {
    await assertFails(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'tiebreakRaces'),
        [2, 3, 4],
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('cannot store more than 32 tie-break race groups', async () => {
    const tiebreakRaces = Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`g${i}`, [1, 2, 3]]));
    await assertFails(
      eventDoc().update(
        new FieldPath('disciplines', 'mixed', 'tiebreakRaces'),
        tiebreakRaces,
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('accepts a round stored before placings existed', async () => {
    await assertSucceeds(
      eventDoc().update({
        'disciplines.mixed': { teams: [], phase: 'setup', scores: {}, manualTiebreaks: {} },
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('can reset a scored discipline by replacing it whole', async () => {
    await seedScoredMixed();
    await assertSucceeds(
      eventDoc().update({ 'disciplines.mixed': emptyDiscipline(), updatedAt: serverTimestamp() })
    );
  });

  it('can store exactly 31 teams in a round without formatVersion (v1.4)', async () => {
    await seedLegacyEvent();
    const many = Array.from({ length: 31 }, (_, i) => ({ slot: i + 1, name: `Team ${i + 1}` }));
    await assertSucceeds(
      eventDoc().update({ 'disciplines.mixed.teams': many, updatedAt: serverTimestamp() })
    );
  });

  it('cannot change teams while the discipline has scores', async () => {
    await seedScoredMixed();
    await assertFails(
      eventDoc().update({ 'disciplines.mixed.teams': [teams[0]], updatedAt: serverTimestamp() })
    );
  });

  it('cannot delete a whole discipline', async () => {
    await assertFails(
      eventDoc().update({ 'disciplines.mixed': FieldValue.delete(), updatedAt: serverTimestamp() })
    );
  });

  it('cannot store scores as a list', async () => {
    await assertFails(
      eventDoc().update({ 'disciplines.mixed.scores': [score], updatedAt: serverTimestamp() })
    );
  });

  it('cannot write without stamping updatedAt', async () => {
    await assertFails(eventDoc().update({ 'disciplines.mixed.phase': 'round-two' }));
  });

  it('rejects a field-level score write from an unapproved user', async () => {
    await assertFails(
      unapprovedDb()
        .doc(`events/${EVENT_ID}`)
        .update(new FieldPath('disciplines', 'mixed', 'scores', 'r1-1'), score, 'updatedAt', serverTimestamp())
    );
  });
});

describe('events: create validation', () => {
  it('rejects a create with a malformed discipline', async () => {
    const event = newEvent(APPROVED_UID);
    await assertFails(
      approvedDb()
        .collection('events')
        .add({ ...event, disciplines: { ...event.disciplines, mixed: { teams: [], phase: 'setup', scores: [] } } })
    );
  });

  it('rejects a create without disciplines', async () => {
    const { disciplines: _omit, ...withoutDisciplines } = newEvent(APPROVED_UID);
    void _omit;
    await assertFails(approvedDb().collection('events').add(withoutDisciplines));
  });

  it('accepts a create with a confirmed discipline', async () => {
    const event = newEvent(APPROVED_UID);
    await assertSucceeds(
      approvedDb()
        .collection('events')
        .add({
          ...event,
          disciplines: { ...event.disciplines, mixed: { ...event.disciplines.mixed, resultsConfirmed: true } },
        })
    );
  });

  it('rejects a create with a non-boolean resultsConfirmed', async () => {
    const event = newEvent(APPROVED_UID);
    await assertFails(
      approvedDb()
        .collection('events')
        .add({
          ...event,
          disciplines: { ...event.disciplines, mixed: { ...event.disciplines.mixed, resultsConfirmed: 'yes' } },
        })
    );
  });

  it('rejects a create with a client-chosen updatedAt', async () => {
    await assertFails(
      approvedDb().collection('events').add({ ...newEvent(APPROVED_UID), updatedAt: new Date() })
    );
  });

  it('rejects a create with an impossible date', async () => {
    await assertFails(
      approvedDb().collection('events').add({ ...newEvent(APPROVED_UID), date: '2026-13-01' })
    );
  });
});

describe('events: approved user update validation', () => {
  const eventDoc = () => approvedDb().doc(`events/${EVENT_ID}`);

  it('cannot set a client-chosen updatedAt', async () => {
    await assertFails(eventDoc().update({ name: 'Round 1b', updatedAt: new Date('2020-01-01') }));
  });

  it('cannot change createdAt', async () => {
    await assertFails(
      eventDoc().update({ createdAt: new Date('2020-01-01'), updatedAt: serverTimestamp() })
    );
  });

  it('cannot set an invalid date', async () => {
    await assertFails(eventDoc().update({ date: '2026-13-45', updatedAt: serverTimestamp() }));
  });

  it('cannot set a name over 100 characters', async () => {
    await assertFails(eventDoc().update({ name: 'x'.repeat(101), updatedAt: serverTimestamp() }));
  });

  it('can rename an event', async () => {
    await assertSucceeds(eventDoc().update({ name: 'Round 1 - Hemel', updatedAt: serverTimestamp() }));
  });
});

describe('events: race order', () => {
  const FieldValue = firebase.firestore.FieldValue;
  const eventDoc = () => approvedDb().doc(`events/${EVENT_ID}`);
  const score = { raceId: 'r1-1', homeSlot: 1, awaySlot: 2, homeOutcome: 'win', awayOutcome: 'loss' };

  const seedRaceOrder = (raceOrder: string) =>
    testEnv.withSecurityRulesDisabled((ctx) =>
      ctx.firestore().doc(`events/${EVENT_ID}`).update({ raceOrder })
    );

  it.each(['standard', 'ladies-board-blocks', 'northern'])(
    'lets an approved user set the race order to %s',
    async (raceOrder) => {
      await assertSucceeds(eventDoc().update({ raceOrder, updatedAt: serverTimestamp() }));
    }
  );

  it.each(['Northern', 'random', 3, null])(
    'rejects an unknown race order %s',
    async (raceOrder) => {
      await assertFails(eventDoc().update({ raceOrder, updatedAt: serverTimestamp() }));
    }
  );

  it('rejects deleting the race order once it is set', async () => {
    await seedRaceOrder('northern');
    await assertFails(eventDoc().update({ raceOrder: FieldValue.delete(), updatedAt: serverTimestamp() }));
  });

  it('rejects a race order change without bumping updatedAt', async () => {
    await assertFails(eventDoc().update({ raceOrder: 'northern' }));
  });

  it('rejects a race order change from a signed-in user who is not approved', async () => {
    await assertFails(
      unapprovedDb().doc(`events/${EVENT_ID}`).update({ raceOrder: 'northern', updatedAt: serverTimestamp() })
    );
  });

  it('rejects a race order change from an anonymous user', async () => {
    await assertFails(
      anonDb().doc(`events/${EVENT_ID}`).update({ raceOrder: 'northern', updatedAt: serverTimestamp() })
    );
  });

  it('still lets an approved user record a score on a round with a race order', async () => {
    await seedRaceOrder('northern');
    await assertSucceeds(
      eventDoc().update(
        new firebase.firestore.FieldPath('disciplines', 'mixed', 'scores', 'r1-1'),
        score,
        'updatedAt',
        serverTimestamp()
      )
    );
  });

  it('rejects creating an event that includes a race order', async () => {
    await assertFails(
      approvedDb().collection('events').add({ ...newEvent(APPROVED_UID), raceOrder: 'northern' })
    );
  });
});

describe('events: race sheet format version', () => {
  const eventDoc = () => approvedDb().doc(`events/${EVENT_ID}`);
  const teamsOf = (n: number) => Array.from({ length: n }, (_, i) => ({ slot: i + 1, name: `Team ${i + 1}` }));
  const withoutVersion = () => {
    const { formatVersion: _omit, ...legacy } = newEvent(APPROVED_UID);
    void _omit;
    return legacy;
  };

  it('accepts the create payload the app sends, with formatVersion v2', async () => {
    const event = newEvent(APPROVED_UID);
    expect(event.formatVersion).toBe('v2');
    await assertSucceeds(approvedDb().collection('events').add(event));
  });

  it('accepts a create without formatVersion (an older cached app, v1.4)', async () => {
    await assertSucceeds(approvedDb().collection('events').add(withoutVersion()));
  });

  it('accepts a create with formatVersion v1.4', async () => {
    await assertSucceeds(approvedDb().collection('events').add({ ...withoutVersion(), formatVersion: 'v1.4' }));
  });

  it.each(['v3', 2, null, ['v2']])('rejects a create with formatVersion %j', async (formatVersion) => {
    await assertFails(approvedDb().collection('events').add({ ...withoutVersion(), formatVersion }));
  });

  it('rejects adding formatVersion to a round without one', async () => {
    await seedLegacyEvent();
    await assertFails(eventDoc().update({ formatVersion: 'v2', updatedAt: serverTimestamp() }));
  });

  it('rejects changing formatVersion from v2 to v1.4', async () => {
    await assertFails(eventDoc().update({ formatVersion: 'v1.4', updatedAt: serverTimestamp() }));
  });

  it('rejects deleting formatVersion', async () => {
    await assertFails(
      eventDoc().update({
        formatVersion: firebase.firestore.FieldValue.delete(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('still lets a v2 round be scored, moved on and given a race order', async () => {
    await assertSucceeds(eventDoc().update({ 'disciplines.mixed.teams': teamsOf(8), updatedAt: serverTimestamp() }));
    await assertSucceeds(
      eventDoc().update(
        new firebase.firestore.FieldPath('disciplines', 'mixed', 'scores', 'r1-1'),
        { raceId: 'r1-1', homeSlot: 1, awaySlot: 2, homeOutcome: 'win', awayOutcome: 'loss' },
        'updatedAt',
        serverTimestamp()
      )
    );
    await assertSucceeds(eventDoc().update({ 'disciplines.mixed.phase': 'group-stage', updatedAt: serverTimestamp() }));
    await assertSucceeds(eventDoc().update({ raceOrder: 'northern', updatedAt: serverTimestamp() }));
  });

  it('lets a v2 round hold 30 teams but not 31', async () => {
    await assertSucceeds(eventDoc().update({ 'disciplines.mixed.teams': teamsOf(30), updatedAt: serverTimestamp() }));
    await assertFails(eventDoc().update({ 'disciplines.board.teams': teamsOf(31), updatedAt: serverTimestamp() }));
  });

  it('rejects creating a v2 round with a 31-team discipline', async () => {
    const event = newEvent(APPROVED_UID);
    await assertFails(
      approvedDb()
        .collection('events')
        .add({ ...event, disciplines: { ...event.disciplines, mixed: { ...emptyDiscipline(), teams: teamsOf(31) } } })
    );
  });

  it('still lets a round without formatVersion hold and update 31 teams', async () => {
    await seedLegacyEvent();
    await assertSucceeds(eventDoc().update({ 'disciplines.mixed.teams': teamsOf(31), updatedAt: serverTimestamp() }));
    await assertSucceeds(eventDoc().update({ 'disciplines.mixed.phase': 'group-stage', updatedAt: serverTimestamp() }));
  });
});

describe('approvedUsers', () => {
  it('lets a user read their own approval doc', async () => {
    await assertSucceeds(approvedDb().doc(`approvedUsers/${APPROVED_UID}`).get());
  });

  it('lets an unapproved user check their own (missing) approval doc', async () => {
    await assertSucceeds(unapprovedDb().doc(`approvedUsers/${UNAPPROVED_UID}`).get());
  });

  it("does not let a user read someone else's approval doc", async () => {
    await assertFails(unapprovedDb().doc(`approvedUsers/${APPROVED_UID}`).get());
  });

  it('does not let a signed-in user list who is approved', async () => {
    await assertFails(unapprovedDb().collection('approvedUsers').get());
  });

  it('does not let an approved user list who is approved', async () => {
    await assertFails(approvedDb().collection('approvedUsers').get());
  });

  it('does not let an anonymous user read approval docs', async () => {
    await assertFails(anonDb().doc(`approvedUsers/${APPROVED_UID}`).get());
  });

  it('does not let a user approve themselves', async () => {
    await assertFails(unapprovedDb().doc(`approvedUsers/${UNAPPROVED_UID}`).set({}));
  });

  it('does not let an approved user write approval docs', async () => {
    await assertFails(approvedDb().doc(`approvedUsers/${UNAPPROVED_UID}`).set({}));
  });

  it('does not let an approved user remove their approval doc', async () => {
    await assertFails(approvedDb().doc(`approvedUsers/${APPROVED_UID}`).delete());
  });
});

const SEASON_ID = '2026-27';

const newSeason = (createdBy: string, startYear = 2026) => ({
  startYear,
  createdBy,
  createdAt: serverTimestamp(),
});

const seasonRound = { seasonId: SEASON_ID, league: 'southern' as const, roundNumber: 2, venue: 'Hemel' };
const SEASON_ROUND_ID = '2026-27_southern_r2';

// The exact payload the app sends when creating a round in a season.
const newSeasonRound = (createdBy: string, round = seasonRound) =>
  buildNewEventDoc({ name: 'R2 - Hemel', date: '2026-11-14', round }, createdBy, serverTimestamp);

async function seedSeason() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`seasons/${SEASON_ID}`).set({
      startYear: 2026,
      createdBy: APPROVED_UID,
      createdAt: new Date('2026-09-01'),
    });
  });
}

describe('seasons', () => {
  it('lets anyone list seasons', async () => {
    await assertSucceeds(anonDb().collection('seasons').orderBy('startYear', 'desc').limit(20).get());
  });

  it('rejects an unbounded season list', async () => {
    await assertFails(anonDb().collection('seasons').orderBy('startYear', 'desc').get());
  });

  it('lets an approved user create a season', async () => {
    await assertSucceeds(approvedDb().doc('seasons/2026-27').set(newSeason(APPROVED_UID)));
  });

  it('does not let an unapproved user create a season', async () => {
    await assertFails(unapprovedDb().doc('seasons/2026-27').set(newSeason(UNAPPROVED_UID)));
  });

  it('rejects a season whose id does not match its start year', async () => {
    await assertFails(approvedDb().doc('seasons/2026-28').set(newSeason(APPROVED_UID)));
  });

  it('does not let an existing season be overwritten', async () => {
    await seedSeason();
    await assertFails(approvedDb().doc(`seasons/${SEASON_ID}`).set(newSeason(APPROVED_UID)));
  });

  it('does not let a season be deleted', async () => {
    await seedSeason();
    await assertFails(approvedDb().doc(`seasons/${SEASON_ID}`).delete());
  });
});

describe('events: season rounds', () => {
  beforeEach(seedSeason);

  it('lets an approved user create a round in a season', async () => {
    await assertSucceeds(
      approvedDb().doc(`events/${SEASON_ROUND_ID}`).set(newSeasonRound(APPROVED_UID))
    );
  });

  it('lets anyone list the rounds of a league in a season', async () => {
    await assertSucceeds(
      anonDb()
        .collection('events')
        .where('seasonId', '==', SEASON_ID)
        .where('league', '==', 'southern')
        .limit(4)
        .get()
    );
  });

  it('rejects a round whose id does not match its season fields', async () => {
    await assertFails(
      approvedDb().doc('events/2026-27_southern_r3').set(newSeasonRound(APPROVED_UID))
    );
  });

  it('rejects a second R2 for the same league and season', async () => {
    await approvedDb().doc(`events/${SEASON_ROUND_ID}`).set(newSeasonRound(APPROVED_UID));
    await assertFails(
      approvedDb().doc(`events/${SEASON_ROUND_ID}`).set(newSeasonRound(APPROVED_UID))
    );
  });

  it('lets a deleted round be set up again', async () => {
    await approvedDb().doc(`events/${SEASON_ROUND_ID}`).set(newSeasonRound(APPROVED_UID));
    await approvedDb().doc(`events/${SEASON_ROUND_ID}`).delete();
    await assertSucceeds(
      approvedDb().doc(`events/${SEASON_ROUND_ID}`).set(newSeasonRound(APPROVED_UID))
    );
  });

  it('rejects a round in a season that does not exist', async () => {
    const round = { ...seasonRound, seasonId: '2030-31' };
    await assertFails(
      approvedDb().doc('events/2030-31_southern_r2').set(newSeasonRound(APPROVED_UID, round))
    );
  });

  it('rejects an R5', async () => {
    const round = { ...seasonRound, roundNumber: 5 };
    await assertFails(
      approvedDb().doc('events/2026-27_southern_r5').set(newSeasonRound(APPROVED_UID, round))
    );
  });

  it('rejects an unknown league', async () => {
    const round = { ...seasonRound, league: 'eastern' as 'southern' };
    await assertFails(
      approvedDb().doc('events/2026-27_eastern_r2').set(newSeasonRound(APPROVED_UID, round))
    );
  });

  it('rejects a round with only some season fields', async () => {
    const partial: Record<string, unknown> = { ...newSeasonRound(APPROVED_UID) };
    delete partial.venue;
    await assertFails(approvedDb().doc(`events/${SEASON_ROUND_ID}`).set(partial));
  });

  it('does not let a round move to another league', async () => {
    await approvedDb().doc(`events/${SEASON_ROUND_ID}`).set(newSeasonRound(APPROVED_UID));
    await assertFails(
      approvedDb()
        .doc(`events/${SEASON_ROUND_ID}`)
        .update({ league: 'western', updatedAt: serverTimestamp() })
    );
  });
});

describe('league teams', () => {
  const teamsDoc = (db: ReturnType<typeof approvedDb>, league = 'southern', season = SEASON_ID) =>
    db.doc(`seasons/${season}/leagues/${league}`);
  const names = (n: number) => Array.from({ length: n }, (_, i) => `Team ${i + 1}`);

  beforeEach(seedSeason);

  it('lets anyone read a league team list', async () => {
    await assertSucceeds(teamsDoc(anonDb()).get());
  });

  it('lets an approved user list more than 31 teams', async () => {
    await assertSucceeds(
      teamsDoc(approvedDb()).set({ mixed: names(34), updatedAt: serverTimestamp() }, { merge: true })
    );
  });

  it('rejects more than 100 teams in a discipline', async () => {
    await assertFails(
      teamsDoc(approvedDb()).set({ mixed: names(101), updatedAt: serverTimestamp() }, { merge: true })
    );
  });

  it('does not let an unapproved user change the list', async () => {
    await assertFails(
      teamsDoc(unapprovedDb()).set({ mixed: names(4), updatedAt: serverTimestamp() }, { merge: true })
    );
  });

  it('rejects an unknown league', async () => {
    await assertFails(
      teamsDoc(approvedDb(), 'eastern').set({ mixed: names(4), updatedAt: serverTimestamp() })
    );
  });

  it('rejects a list for a season that does not exist', async () => {
    await assertFails(
      teamsDoc(approvedDb(), 'southern', '2030-31').set({ mixed: names(4), updatedAt: serverTimestamp() })
    );
  });

  it('rejects unknown fields', async () => {
    await assertFails(
      teamsDoc(approvedDb()).set({ freestyle: names(4), updatedAt: serverTimestamp() })
    );
  });
});

describe('deletedEvents archive', () => {
  const ARCHIVE_ID = `${EVENT_ID}_1700000000000`;

  const archive = (deletedBy: string) => ({
    eventId: EVENT_ID,
    event: newEvent(APPROVED_UID),
    deletedBy,
    deletedAt: serverTimestamp(),
  });

  const seedArchive = () =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`deletedEvents/${ARCHIVE_ID}`).set({
        eventId: EVENT_ID,
        event: { name: 'Round 1' },
        deletedBy: APPROVED_UID,
        deletedAt: new Date('2026-11-20'),
      });
    });

  it('approved user can archive and delete an event in one batch', async () => {
    const db = approvedDb();
    const event = (await db.doc(`events/${EVENT_ID}`).get()).data();
    const batch = db.batch();
    batch.set(db.doc(`deletedEvents/${ARCHIVE_ID}`), { ...archive(APPROVED_UID), event });
    batch.delete(db.doc(`events/${EVENT_ID}`));
    await assertSucceeds(batch.commit());
  });

  it('unapproved user cannot archive and delete an event', async () => {
    const db = unapprovedDb();
    const batch = db.batch();
    batch.set(db.doc(`deletedEvents/${ARCHIVE_ID}`), archive(UNAPPROVED_UID));
    batch.delete(db.doc(`events/${EVENT_ID}`));
    await assertFails(batch.commit());
  });

  it('cannot write an archive without deleting the event', async () => {
    await assertFails(
      approvedDb().doc(`deletedEvents/${ARCHIVE_ID}`).set(archive(APPROVED_UID))
    );
  });

  it('cannot archive in someone else\'s name', async () => {
    const db = approvedDb();
    const batch = db.batch();
    batch.set(db.doc(`deletedEvents/${ARCHIVE_ID}`), archive('official-2'));
    batch.delete(db.doc(`events/${EVENT_ID}`));
    await assertFails(batch.commit());
  });

  it('archive id must be the event id and a timestamp', async () => {
    const db = approvedDb();
    const batch = db.batch();
    batch.set(db.doc('deletedEvents/other_123'), archive(APPROVED_UID));
    batch.delete(db.doc(`events/${EVENT_ID}`));
    await assertFails(batch.commit());
  });

  it('archive cannot carry extra keys', async () => {
    const db = approvedDb();
    const batch = db.batch();
    batch.set(db.doc(`deletedEvents/${ARCHIVE_ID}`), { ...archive(APPROVED_UID), note: 'x' });
    batch.delete(db.doc(`events/${EVENT_ID}`));
    await assertFails(batch.commit());
  });

  it('archive is not readable', async () => {
    await seedArchive();
    await assertFails(approvedDb().doc(`deletedEvents/${ARCHIVE_ID}`).get());
  });

  it('archive cannot be updated or deleted', async () => {
    await seedArchive();
    const ref = approvedDb().doc(`deletedEvents/${ARCHIVE_ID}`);
    await assertFails(ref.update({ deletedBy: 'official-2' }));
    await assertFails(ref.delete());
  });
});
