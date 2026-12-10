import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/authContext';
import { EditAccessContext } from '../auth/editAccess';
import { ResultsUnlockProvider } from '../auth/resultsLock';
import { AppShell } from '../components/layout/AppShell';
import { ErrorBoundary } from '../components/shared/ErrorBoundary';
import { startEventSync } from '../events/eventSync';
import { subscribeEvent, writeDisciplineChanges, writeRaceOrder } from '../events/eventsRepo';
import { RaceOrderContext } from '../events/raceOrder';
import { FORMAT_VERSION_LABELS } from '../domain/formatVersion';
import type { RaceOrderOption } from '../domain/combinedRaceOrder';
import { EventInfoContext } from '../events/eventInfo';
import { DISCIPLINE_KEYS, type EventDetail } from '../events/eventDoc';
import { useEventStore } from '../store/eventStore';
import { PageHeader, PageLayout } from './PageLayout';
import { formatEventDate } from '../lib/dates';
import { leagueName, seasonIdLabel } from '../seasons/seasons';
import { LeagueRoundsContext } from '../seasons/leagueRounds';
import { useLeagueRounds } from '../seasons/useLeagueRounds';
import { canStoreOffline } from '../lib/offlineStorage';
import { isPermissionDenied, withErrorCode } from '../lib/firebaseErrors';

type View =
  | { status: 'loading' }
  | { status: 'ready'; event: EventDetail }
  | { status: 'not-found' }
  | { status: 'offline-missing' }
  | { status: 'lost' }
  | { status: 'error' };

const MESSAGES: Record<Exclude<View['status'], 'ready'>, string> = {
  loading: 'Loading round...',
  'not-found': 'This round does not exist.',
  'offline-missing': 'You are offline and this round has not been opened on this device yet.',
  lost: 'This round could not be saved or was removed. Changes made on this device were not kept.',
  error: 'Could not load this round. Check your connection.',
};

function saveErrorMessage(err: unknown): string {
  if (isPermissionDenied(err)) {
    return 'A change was rejected: this account is not allowed to score. It has been undone.';
  }
  return withErrorCode('A change could not be saved. It has been undone.', err);
}

function raceOrderErrorMessage(err: unknown): string {
  // Also covers deployed rules that do not allow raceOrder yet.
  if (isPermissionDenied(err)) return 'The race order change was rejected. It has been undone.';
  return withErrorCode('The race order could not be saved. It has been undone.', err);
}

export function EventPage() {
  const { id = '' } = useParams();
  const { user, loading } = useAuth();
  const [attempt, setAttempt] = useState(0);

  // Wait for the stored sign-in to resolve so a signed-in user does not mount
  // (and subscribe) twice on load.
  if (loading) {
    return (
      <PageLayout>
        <PageHeader title="Round" backTo="/" />
        <p className="flex-1 px-4 py-8 text-center text-sm text-slate-500">Loading round...</p>
      </PageLayout>
    );
  }

  // Remount per event, per retry and per signed-in user so state and
  // listeners start fresh. Pending writes are per user: after a user change an
  // offline-created round can briefly read as missing, and without the remount
  // it would be shown as "lost".
  return (
    <EventView
      key={`${id}:${attempt}:${user?.uid ?? ''}`}
      id={id}
      onRetry={() => setAttempt((n) => n + 1)}
    />
  );
}

function EventView({ id, onRetry }: { id: string; onRetry: () => void }) {
  const { isApproved } = useAuth();
  const [view, setView] = useState<View>({ status: 'loading' });
  const [liveUpdatesStopped, setLiveUpdatesStopped] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [canSaveOffline, setCanSaveOffline] = useState(true);
  const hasLoaded = useRef(false);
  // League rounds only seed team entry, so stop listening once every
  // discipline has teams: the open round is in its own league query, so each
  // score would otherwise re-read the league for the whole event.
  const needsSeeding = useEventStore((s) =>
    DISCIPLINE_KEYS.some((key) => s.disciplines[key].teams.length === 0)
  );
  const leagueRounds = useLeagueRounds(
    view.status === 'ready' && needsSeeding ? view.event.round : null
  );

  useEffect(() => {
    let active = true;
    canStoreOffline().then((ok) => {
      if (active) setCanSaveOffline(ok);
    });
    return () => {
      active = false;
    };
  }, []);

  // Read through a ref so approval changes take effect without restarting
  // the Firestore subscription. A layout effect updates it before AppShell's
  // passive effects (phase transitions) run in the same commit.
  const canWriteRef = useRef(isApproved);
  useLayoutEffect(() => {
    canWriteRef.current = isApproved;
  }, [isApproved]);

  useEffect(() => {
    return startEventSync(useEventStore, {
      subscribe: (onDisciplines, onError) =>
        subscribeEvent(
          id,
          (event, { fromCache }) => {
            if (event) {
              hasLoaded.current = true;
              setView({ status: 'ready', event });
              onDisciplines(event.disciplines);
            } else if (hasLoaded.current) {
              // e.g. an offline-created round the server later rejected
              setView({ status: 'lost' });
            } else {
              setView({ status: fromCache ? 'offline-missing' : 'not-found' });
            }
          },
          onError
        ),
      writeChanges: (key, changes) => writeDisciplineChanges(id, key, changes),
      canWrite: () => canWriteRef.current,
      onWriteError: (err, context) => {
        console.error('Failed to save change', { eventId: id, ...context }, err);
        setSaveError(saveErrorMessage(err));
      },
      onSubscribeError: (err) => {
        console.error('Event subscription failed', { eventId: id }, err);
        // Firestore stops a listener after an error. Keep showing the last
        // data if there is any, and offer a retry that re-subscribes.
        if (hasLoaded.current) {
          setLiveUpdatesStopped(withErrorCode('Live updates stopped.', err));
        } else {
          setLoadError(err);
          setView({ status: 'error' });
        }
      },
    });
  }, [id]);

  if (view.status !== 'ready') {
    return (
      <PageLayout>
        <PageHeader title="Round" backTo="/" />
        <main className="flex-1 px-4 py-8 text-center">
          <p className="text-sm text-slate-500">
            {view.status === 'error' ? withErrorCode(MESSAGES.error, loadError) : MESSAGES[view.status]}
          </p>
          {view.status === 'error' && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-4 min-h-11 px-4 text-sm font-semibold text-brand-600 dark:text-brand-400"
            >
              Retry
            </button>
          )}
          {view.status !== 'loading' && (
            <Link to="/" className="block mt-4 text-sm font-semibold text-brand-600 dark:text-brand-400">
              All rounds
            </Link>
          )}
        </main>
      </PageLayout>
    );
  }

  const { event } = view;
  const currentOrder = event.raceOrder ?? 'standard';

  // No local optimistic state: Firestore's latency-compensated snapshot shows
  // the new order at once, and rolls it back if the server rejects it.
  function setRaceOrder(order: RaceOrderOption) {
    // The same gate eventSync uses, so a user who cannot edit never writes.
    if (!canWriteRef.current || order === currentOrder) return;
    writeRaceOrder(id, order).catch((err) => {
      console.error('Failed to save race order', { eventId: id, raceOrder: order }, err);
      setSaveError(raceOrderErrorMessage(err));
    });
  }

  const subtitle = [
    event.round && `${leagueName(event.round.league)} ${seasonIdLabel(event.round.seasonId)}`,
    formatEventDate(event.date),
    FORMAT_VERSION_LABELS[event.formatVersion],
    !isApproved && 'View only',
  ]
    .filter(Boolean)
    .join(' · ');
  const header = (
    <>
      <PageHeader
        title={event.name}
        subtitle={subtitle}
        {...(event.round
          ? { backTo: `/seasons/${event.round.seasonId}/${event.round.league}`, backLabel: 'Back to league' }
          : { backTo: '/rounds' })}
      />
      {isApproved && !canSaveOffline && (
        <p role="alert" className="bg-amber-50 text-amber-800 text-sm px-4 py-2">
          This browser cannot save results offline. Stay connected while scoring.
        </p>
      )}
      {liveUpdatesStopped && (
        <div role="alert" className="flex items-center gap-2 bg-amber-50 text-amber-800 text-sm px-4 py-2">
          <span className="flex-1">{liveUpdatesStopped}</span>
          <button type="button" onClick={onRetry} className="min-h-11 px-2 font-semibold">
            Retry
          </button>
        </div>
      )}
      {saveError && (
        <div role="alert" className="flex items-center gap-2 bg-red-50 text-red-700 dark:text-red-400 text-sm px-4 py-2">
          <span className="flex-1">{saveError}</span>
          <button
            type="button"
            onClick={() => setSaveError(null)}
            className="min-h-11 px-2 font-semibold"
          >
            Dismiss
          </button>
        </div>
      )}
    </>
  );

  return (
    <EventInfoContext.Provider value={event}>
      <LeagueRoundsContext.Provider value={leagueRounds}>
        <EditAccessContext.Provider value={isApproved}>
          <ErrorBoundary
            fallback={
              <PageLayout>
                {header}
                <div className="px-4 py-8 text-center">
                  <p className="text-sm text-slate-500">Something went wrong showing this round.</p>
                  <button
                    type="button"
                    onClick={onRetry}
                    className="mt-4 min-h-11 px-4 text-sm font-semibold text-brand-600 dark:text-brand-400"
                  >
                    Retry
                  </button>
                </div>
              </PageLayout>
            }
          >
            <RaceOrderContext.Provider
              value={{ order: currentOrder, setOrder: isApproved ? setRaceOrder : null }}
            >
              {/* Inside the keyed EventView: leaving or switching round relocks. */}
              <ResultsUnlockProvider>
                <AppShell header={header} />
              </ResultsUnlockProvider>
            </RaceOrderContext.Provider>
          </ErrorBoundary>
        </EditAccessContext.Provider>
      </LeagueRoundsContext.Provider>
    </EventInfoContext.Provider>
  );
}
