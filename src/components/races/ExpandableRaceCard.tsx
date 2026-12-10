import { useEffect, useRef } from 'react';
import { clsx } from 'clsx';
import type { DisciplineKey, RaceOutcome, Score } from '../../domain/types';
import { DISCIPLINE_LABELS } from '../../domain/csvExport';
import { DISCIPLINE_ACCENT } from '../shared/disciplineAccent';
import { OutcomeButton } from '../scoring/OutcomeButton';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { useCanEdit } from '../../auth/editAccess';
import { MAX_NOTE_LENGTH } from '../../events/eventDoc';

const OUTCOME_BADGE: Record<string, { className: string; label: string }> = {
  win: { className: 'bg-green-100 text-green-800', label: 'W' },
  loss: { className: 'bg-amber-100 text-amber-800', label: 'L' },
  dsq: { className: 'bg-red-100 text-red-800', label: 'DSQ' },
};

function OutcomeBadge({ outcome, className }: { outcome: string; className?: string }) {
  const badge = OUTCOME_BADGE[outcome];
  if (!badge) return null;
  return (
    <span className={clsx('shrink-0 text-xs px-2 py-0.5 rounded font-medium', badge.className, className)}>
      {badge.label}
    </span>
  );
}

/** Long names drop a size so they wrap less on a phone. */
const LONG_TEAM_NAME = 11;
function teamNameSize(name: string) {
  return name.length > LONG_TEAM_NAME ? 'text-sm' : 'text-base';
}

interface ExpandableRaceCardProps {
  raceId: string;
  raceNum: number;
  /** Header and accessible name of the race; defaults to `Race {raceNum}`. */
  raceLabel?: string;
  homeTeamName: string;
  awayTeamName: string;
  homeSlot: number;
  awaySlot: number;
  score: Score | undefined;
  isExpanded: boolean;
  disabled?: boolean;
  groupLabel?: string;
  matchupLabel?: string;
  seedingContext?: string;
  isFinalMatch?: boolean;
  /** Colour stripe and label so officials can tell disciplines apart. */
  discipline?: DisciplineKey;
  /**
   * Round 2 and finals: offer "Race not run". In Round 2 neither team gets
   * points; in the finals both teams share the higher placing.
   */
  allowNotRun?: boolean;
  /** Official's free-text note for this race, shown to everyone. */
  note?: string;
  /** Called on blur with the edited text; empty text removes the note. */
  onNoteChange?: (raceId: string, note: string) => void;
  /** Officials only: return a scored race to unscored. */
  onClear?: (raceId: string) => void;
  onExpand: (raceId: string) => void;
  onScore: (result: {
    raceId: string;
    homeSlot: number;
    awaySlot: number;
    homeOutcome: RaceOutcome;
    awayOutcome: RaceOutcome;
  }) => void;
}

export function ExpandableRaceCard({
  raceId,
  raceNum,
  raceLabel = `Race ${raceNum}`,
  homeTeamName,
  awayTeamName,
  homeSlot,
  awaySlot,
  score,
  isExpanded: isExpandedProp,
  disabled,
  groupLabel,
  matchupLabel,
  seedingContext,
  isFinalMatch,
  discipline,
  allowNotRun,
  note,
  onNoteChange,
  onClear,
  onExpand,
  onScore,
}: ExpandableRaceCardProps) {
  const canEdit = useCanEdit();
  const isExpanded = canEdit && isExpandedProp;
  const interactive = canEdit && !disabled;
  // isExpanded already requires canEdit, so only officials get the editor.
  const isEditingNote = isExpanded && !!onNoteChange;

  // Unsaved note text. Blur saves it, but the textarea can also unmount
  // without a blur (another device confirms results, locking this card), so
  // the editor saves any draft as it closes.
  const draftRef = useRef<string | null>(null);
  const latest = useRef({ note, onNoteChange });
  useEffect(() => {
    latest.current = { note, onNoteChange };
  });
  useEffect(() => {
    // Another device changed the note: the textarea remounts with it.
    draftRef.current = null;
  }, [note]);
  useEffect(() => {
    if (!isEditingNote) return;
    return () => {
      const draft = draftRef.current;
      draftRef.current = null;
      const { note: saved, onNoteChange: save } = latest.current;
      if (draft !== null && draft.trim() !== (saved ?? '')) save?.(raceId, draft);
    };
  }, [isEditingNote, raceId]);
  const canClear = interactive && isExpanded && !!score && !!onClear;

  function handleScore(team: 'home' | 'away', outcome: 'win' | 'dsq') {
    let homeOutcome: RaceOutcome;
    let awayOutcome: RaceOutcome;

    if (team === 'home' && outcome === 'win') {
      homeOutcome = 'win';
      awayOutcome = 'loss';
    } else if (team === 'home' && outcome === 'dsq') {
      homeOutcome = 'dsq';
      awayOutcome = 'win';
    } else if (team === 'away' && outcome === 'win') {
      awayOutcome = 'win';
      homeOutcome = 'loss';
    } else {
      // team === 'away' && outcome === 'dsq'
      awayOutcome = 'dsq';
      homeOutcome = 'win';
    }

    onScore({ raceId, homeSlot, awaySlot, homeOutcome, awayOutcome });
  }

  function handleNotRun() {
    onScore({ raceId, homeSlot, awaySlot, homeOutcome: 'not-run', awayOutcome: 'not-run' });
  }

  const wasNotRun = score?.homeOutcome === 'not-run';

  return (
    <div
      className={clsx(
        'bg-surface border border-slate-200 rounded-sm px-3 py-2.5 mb-1.5',
        'focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2',
        disabled && 'opacity-40 pointer-events-none',
        discipline && ['border-l-4', DISCIPLINE_ACCENT[discipline].stripe],
      )}
      style={{ scrollMarginTop: '92px' }}
      aria-expanded={canEdit ? isExpanded : undefined}
      aria-label={`${raceLabel}: ${homeTeamName} versus ${awayTeamName}`}
      onClick={() => interactive && onExpand(raceId)}
      role={canEdit ? 'button' : undefined}
      tabIndex={interactive ? 0 : -1}
    >
      {/* Header row */}
      <div className="text-sm text-slate-500 mb-1 flex items-center gap-2">
        {discipline && (
          <span className={clsx('text-xs font-semibold px-1.5 py-0.5 rounded', DISCIPLINE_ACCENT[discipline].chip)}>
            {DISCIPLINE_LABELS[discipline]}
          </span>
        )}
        <span>{raceLabel}</span>
        {groupLabel && (
          <span className="text-xs bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-medium">
            {groupLabel}
          </span>
        )}
        {matchupLabel && (
          <span className="text-xs text-slate-600 font-medium">{matchupLabel}</span>
        )}
        {isFinalMatch && (
          <span className="text-xs font-semibold text-brand-600 dark:text-brand-400">FINAL</span>
        )}
        {canClear && (
          // The dialog renders inline inside this clickable card, so its
          // clicks must not toggle the card. Keys are left to bubble: the
          // card has no key handler, and the dialog's Escape listener is on
          // document.
          <span className="ml-auto" onClick={(e) => e.stopPropagation()}>
            <ConfirmDialog
              unstyledTrigger
              triggerLabel="Clear result"
              title="Clear this result?"
              description={`This removes the result of ${raceLabel}: ${homeTeamName} v ${awayTeamName} for everyone. Standings, Round 2 groups, finals and final placings can change.`}
              confirmLabel="Clear"
              onConfirm={() => onClear(raceId)}
              className="-my-3 min-h-[44px] min-w-[44px] px-2 text-sm font-medium text-red-700 dark:text-red-400 hover:text-red-800 rounded-sm focus-visible:ring-2 focus-visible:ring-brand-600"
            />
          </span>
        )}
      </div>

      {/* Seeding context for finals */}
      {seedingContext && (
        <div className="text-sm text-slate-500 mt-1">{seedingContext}</div>
      )}

      {/* Team row - the same in both states, so names do not move on expand */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="min-w-0 font-semibold text-slate-900">
          <span
            lang="en"
            className={clsx('min-w-0 hyphens-auto wrap-break-word', teamNameSize(homeTeamName))}
          >
            {homeTeamName}
          </span>
        </div>
        {wasNotRun ? (
          <span className="text-xs px-2 py-0.5 rounded font-medium bg-slate-100 text-slate-700">
            Not run
          </span>
        ) : (
          <span className="text-slate-500">vs</span>
        )}
        <div className="min-w-0 font-semibold text-slate-900 text-right">
          <span
            lang="en"
            className={clsx('min-w-0 hyphens-auto wrap-break-word', teamNameSize(awayTeamName))}
          >
            {awayTeamName}
          </span>
        </div>
      </div>

      {/* Badges get their own line so names keep the full column */}
      {!isExpanded && score && !wasNotRun && (
        <div className="grid grid-cols-2 mt-1">
          <OutcomeBadge outcome={score.homeOutcome} className="justify-self-start" />
          <OutcomeBadge outcome={score.awayOutcome} className="justify-self-end" />
        </div>
      )}

      {/* Expanded state with scoring buttons */}
      {isExpanded && (
        <div
          className="flex gap-4 mt-2"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Home team buttons */}
          <div className="flex-1 flex gap-2">
            <OutcomeButton
              outcome="win"
              selected={score?.homeOutcome === 'win'}
              onSelect={() => handleScore('home', 'win')}
            />
            <OutcomeButton
              outcome="dsq"
              selected={score?.homeOutcome === 'dsq'}
              onSelect={() => handleScore('home', 'dsq')}
            />
          </div>

          {/* Away team buttons, mirrored so each Win sits on the outer edge */}
          <div className="flex-1 flex gap-2">
            <OutcomeButton
              outcome="dsq"
              selected={score?.awayOutcome === 'dsq'}
              onSelect={() => handleScore('away', 'dsq')}
            />
            <OutcomeButton
              outcome="win"
              selected={score?.awayOutcome === 'win'}
              onSelect={() => handleScore('away', 'win')}
            />
          </div>
        </div>
      )}
      {isExpanded && allowNotRun && (
        <div className="flex mt-3" onClick={(e) => e.stopPropagation()}>
          <OutcomeButton outcome="not-run" selected={wasNotRun} onSelect={handleNotRun} />
        </div>
      )}
      {isEditingNote && (
        <div className="mt-3" onClick={(e) => e.stopPropagation()}>
          <textarea
            // Remount when another device changes the note, so the box shows it.
            key={note ?? ''}
            aria-label="Race note"
            placeholder="Add a note"
            maxLength={MAX_NOTE_LENGTH}
            rows={2}
            defaultValue={note ?? ''}
            className="w-full text-sm border border-slate-300 rounded-sm p-2 focus-visible:ring-2 focus-visible:ring-brand-600"
            onChange={(e) => {
              draftRef.current = e.currentTarget.value;
            }}
            onBlur={(e) => {
              draftRef.current = null;
              if (e.currentTarget.value.trim() !== (note ?? '')) {
                onNoteChange(raceId, e.currentTarget.value);
              }
            }}
          />
        </div>
      )}
      {/* While an official edits, the textarea already shows the note. */}
      {note && !isEditingNote && (
        <p className="text-xs text-slate-600 text-center bg-slate-100 rounded px-3 py-1.5 mt-2 break-words whitespace-pre-wrap">
          {note}
        </p>
      )}
    </div>
  );
}
