import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { ExpandableRaceCard } from './ExpandableRaceCard';
import { DisciplineEditAccess, useResultsLocked } from '../../auth/resultsLock';
import { DISCIPLINE_ACCENT } from '../shared/disciplineAccent';
import { DISCIPLINE_LABELS } from '../../domain/csvExport';
import { cheatSheetFor } from '../../domain/cheatSheets';
import { isResultsOnly, isStoppedEarly } from '../../domain/roundPlacings';
import { COMBINED_ROUND_LABELS, combinedRaceKey, type CombinedRound } from '../../domain/combinedRaceOrder';
import type { R2State } from '../../hooks/useR2State';
import { hasRoundTwoStarted, roundOneCardSpecs, roundTwoCardSpecs, type CardSpec } from './allRacesCards';
import type { useFinalsState } from '../../hooks/useFinalsState';
import type { DisciplineKey, DisciplineState, RaceOutcome } from '../../domain/types';

type FinalsState = ReturnType<typeof useFinalsState>;

export interface ScoreResult {
  raceId: string;
  homeSlot: number;
  awaySlot: number;
  homeOutcome: RaceOutcome;
  awayOutcome: RaceOutcome;
}

interface AllRacesDisciplineSectionProps {
  discipline: DisciplineKey;
  round: CombinedRound;
  state: DisciplineState;
  r2State: R2State | null;
  finalsState: FinalsState;
  expandedKey: string | null;
  onToggle: (key: string) => void;
  onScore: (discipline: DisciplineKey, key: string, result: ScoreResult) => void;
  onClear: (discipline: DisciplineKey, raceId: string) => void;
  onNoteChange: (discipline: DisciplineKey, raceId: string, note: string) => void;
  registerCard: (key: string, el: HTMLDivElement) => void;
  /** Opens this discipline's own Races tab, where finals are confirmed and ties resolved. */
  onOpenDiscipline?: (discipline: DisciplineKey) => void;
}


interface AllRacesRaceCardProps {
  discipline: DisciplineKey;
  spec: CardSpec;
  state: DisciplineState;
  expandedKey: string | null;
  onToggle: (key: string) => void;
  onScore: (discipline: DisciplineKey, key: string, result: ScoreResult) => void;
  onClear: (discipline: DisciplineKey, raceId: string) => void;
  onNoteChange: (discipline: DisciplineKey, raceId: string, note: string) => void;
  registerCard: (key: string, el: HTMLDivElement) => void;
}

/** One race card of the All races view, scored into its own discipline. */
export function AllRacesRaceCard({
  discipline,
  spec,
  state,
  expandedKey,
  onToggle,
  onScore,
  onClear,
  onNoteChange,
  registerCard,
}: AllRacesRaceCardProps) {
  const key = combinedRaceKey(discipline, spec.raceId);
  const stoppedEarly = isStoppedEarly(state);
  // A confirmed discipline is read-only here too; officials unlock it from its own tab.
  return (
    <DisciplineEditAccess discipline={discipline}>
      <div
        data-race-key={key}
        ref={(el) => {
          if (el) registerCard(key, el);
        }}
      >
        <ExpandableRaceCard
          {...spec}
          discipline={discipline}
          isExpanded={!stoppedEarly && expandedKey === key}
          note={state.notes[spec.raceId]}
          onNoteChange={(id, text) => onNoteChange(discipline, id, text)}
          // The cleared card is already the expanded one, so it stays open for re-scoring.
          onClear={(id) => onClear(discipline, id)}
          onExpand={() => {
            if (stoppedEarly) return;
            onToggle(key);
          }}
          onScore={(result) => onScore(discipline, key, result)}
        />
      </div>
    </DisciplineEditAccess>
  );
}

const note = (text: string) => <p className="text-sm text-slate-500 px-4 py-2">{text}</p>;
const quiet = (text: string) => <p className="text-sm text-slate-400 px-4 py-2">{text}</p>;

/** One discipline's races within one round of the All races view, or why there are none yet. */
export function AllRacesDisciplineSection({
  discipline,
  round,
  state,
  r2State,
  finalsState,
  expandedKey,
  onToggle,
  onScore,
  onClear,
  onNoteChange,
  registerCard,
  onOpenDiscipline,
}: AllRacesDisciplineSectionProps) {
  const label = DISCIPLINE_LABELS[discipline];
  const stoppedEarly = isStoppedEarly(state);
  const locked = useResultsLocked(discipline);

  function renderCard(spec: CardSpec) {
    return (
      <AllRacesRaceCard
        key={combinedRaceKey(discipline, spec.raceId)}
        discipline={discipline}
        spec={spec}
        state={state}
        expandedKey={expandedKey}
        onToggle={onToggle}
        onScore={onScore}
        onClear={onClear}
        onNoteChange={onNoteChange}
        registerCard={registerCard}
      />
    );
  }

  function pointer(text: string) {
    return (
      <div className="flex flex-wrap items-center gap-2 px-4 py-2">
        <p className="text-sm text-slate-600">{text}</p>
        {onOpenDiscipline && (
          <button
            type="button"
            className="min-h-[44px] px-4 text-sm font-semibold text-brand-600 dark:text-brand-400 rounded-sm focus-visible:ring-2 focus-visible:ring-brand-600"
            onClick={() => onOpenDiscipline(discipline)}
          >
            Open {label}
          </button>
        )}
      </div>
    );
  }

  function roundOne(): ReactNode {
    if (!cheatSheetFor(state)) return note('No teams entered yet.');
    if (isResultsOnly(state)) return note('Results entered after the event. No races recorded.');
    return (
      <>
        {stoppedEarly && note('Stopped early: places entered by officials.')}
        {roundOneCardSpecs(state).map(renderCard)}
      </>
    );
  }

  function roundTwo(): ReactNode {
    const structure = cheatSheetFor(state);
    if (!structure?.roundTwoGroups?.length) return quiet('No Round 2 in this format.');
    if (hasRoundTwoStarted(state, r2State)) return roundTwoCardSpecs(r2State).map(renderCard);
    const count =
      structure.roundTwoRaceCount ?? structure.roundTwoGroups.reduce((n, g) => n + g.races.length, 0);
    return quiet(`Round 2 - ${count} races, seeded from Round 1 results`);
  }

  function finals(): ReactNode {
    if (stoppedEarly) return note('Not raced: the round was stopped early.');
    if (cheatSheetFor(state)?.finals.length === 0) {
      // v2 9 teams: places come straight from Round 2.
      if (finalsState?.finalsPhase === 'ready') {
        return pointer(`Final standings ready to confirm on the ${label} tab.`);
      }
      if (finalsState?.finalsPhase === 'blocked-ties') {
        return pointer(`Resolve tied standings on the ${label} tab before confirming the final standings.`);
      }
      return quiet('No finals in this format: places come from Round 2.');
    }
    switch (finalsState?.finalsPhase) {
      case 'confirmed':
      case 'all-scored':
        return finalsState.finalsWithNames.map((matchup) =>
          matchup.homeSlot !== null && matchup.awaySlot !== null ? (
            renderCard({
              raceId: matchup.raceId,
              raceNum: matchup.index + 1,
              homeTeamName: matchup.homeTeamName,
              awayTeamName: matchup.awayTeamName,
              homeSlot: matchup.homeSlot,
              awaySlot: matchup.awaySlot,
              score: matchup.score ?? undefined,
              matchupLabel: matchup.label,
              seedingContext: `${matchup.homeRef} vs ${matchup.awayRef}${
                matchup.optional ? ' · If time allows' : ''
              }`,
              isFinalMatch: matchup.label.startsWith('1st/'),
              allowNotRun: true,
            })
          ) : (
            <p key={matchup.raceId} className="text-sm text-slate-400 py-2">
              {matchup.label} - Teams not yet resolved
            </p>
          ),
        );
      case 'ready':
        return pointer(`Finals ready to confirm on the ${label} tab.`);
      case 'blocked-ties':
        return pointer(`Resolve tied standings on the ${label} tab before finals.`);
      default:
        return quiet('Finals seeded from group stage results');
    }
  }

  return (
    <DisciplineEditAccess discipline={discipline}>
      <section aria-label={`${COMBINED_ROUND_LABELS[round]} ${label}`}>
        <h3
          className={clsx(
            'text-base font-semibold border-l-4 pl-2 mt-4 mb-2',
            DISCIPLINE_ACCENT[discipline].heading,
          )}
        >
          {label}
          {locked && <span className="ml-2 text-xs font-medium text-slate-600">Results confirmed</span>}
        </h3>
        {round === 'r1' ? roundOne() : round === 'r2' ? roundTwo() : finals()}
      </section>
    </DisciplineEditAccess>
  );
}
