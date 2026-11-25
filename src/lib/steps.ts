// Moving an engagement through Peradeo's four steps. Pure functions: each takes the current state (and the
// issues) and returns the next state with a timeline entry, or an error explaining what blocks it.
//
//   1 Audit ──(mark audit complete: no review items, at least one manual check)──▶ 2 Strategy
//   2 Strategy ──(approve plan with a future target date)──▶ 3 Remediation
//   2 Strategy ──(skip, when there are no open barriers)──▶ 4 Testing
//   3 Remediation ──(automatic: every barrier fixed and retested, or won't fix)──▶ 4 Testing
//   4 Testing ──(automatic: a barrier is open again)──▶ 3 Remediation
//   4 Testing ──(close engagement: all barriers closed, no review items)──▶ Done
//   Done ──(reopen)──▶ 4 Testing;  Done ──(automatic: a barrier is open again)──▶ 3 Remediation

import type { Actor, Engagement, Issue, ManualCheck, StepEvent, StepState } from '../types'
import { isBarrier } from './meta'
import { plural, verb } from './text'

export const DONE = 5

export const MANUAL_CHECKS: { id: ManualCheck; label: string }[] = [
  { id: 'keyboard', label: 'Keyboard only' },
  { id: 'nvda', label: 'NVDA' },
  { id: 'voiceover', label: 'VoiceOver' },
  { id: 'talkback', label: 'TalkBack' },
  { id: 'jaws', label: 'JAWS' },
  { id: 'zoom', label: 'Zoom 200% and reflow' },
  { id: 'contrast', label: 'Colour contrast spot-check' },
]
export const CHECK_LABEL = Object.fromEntries(MANUAL_CHECKS.map((c) => [c.id, c.label])) as Record<ManualCheck, string>

const KEYBOARD_SC = ['2.1.1', '2.1.2', '2.4.3', '2.4.7']
const SCREEN_READER_SC = ['1.1.1', '1.3.1', '4.1.2', '2.4.4']

/**
 * Which criteria a recorded manual check can mark "Supports" (when nothing is open against them).
 * Deliberately narrow: a keyboard pass covers keyboard access, no trap, focus order and focus visible;
 * a screen-reader pass covers text alternatives, structure, name/role/value and link purpose. Zoom and
 * contrast spot-checks are recorded but cover nothing, because a spot-check is not a full evaluation.
 */
export const CHECK_COVERAGE: Record<ManualCheck, string[]> = {
  keyboard: KEYBOARD_SC,
  nvda: SCREEN_READER_SC,
  voiceover: SCREEN_READER_SC,
  talkback: SCREEN_READER_SC,
  jaws: SCREEN_READER_SC,
  zoom: [],
  contrast: [],
}

/** Criterion → the recorded checks that cover it. */
export function coveredCriteria(checks: ManualCheck[]): Map<string, ManualCheck[]> {
  const map = new Map<string, ManualCheck[]>()
  for (const check of checks) for (const sc of CHECK_COVERAGE[check]) map.set(sc, [...(map.get(sc) ?? []), check])
  return map
}

export const STEP_NAMES = ['Accessibility assessment & audit', 'Compliance strategy & planning', 'Technical implementation & remediation', 'Testing, training & ongoing support']

// ── Counting ──

const isOpen = (i: Issue) => i.status === 'open' || i.status === 'in-remediation'

export function openBarriers(issues: Issue[]): Issue[] {
  return issues.filter((i) => isBarrier(i) && isOpen(i))
}
export function reviewItems(issues: Issue[]): Issue[] {
  return issues.filter((i) => i.status === 'needs-review')
}

// ── State ──

/** A scan starts on step 1, logged by the scan itself. */
export function initialScanState(engagement: Engagement): StepState {
  return {
    current: 1,
    timeline: [{ step: 1, at: engagement.steps[0]?.start || engagement.reportDate, by: 'Automated scan', kind: 'start', note: 'Automated scan finished; the audit starts.' }],
  }
}

/** Current step for any engagement: the saved state, or the engagement's own currentStep. */
export function stateFor(engagement: Engagement): StepState {
  return engagement.stepState ?? (engagement.source === 'scan' ? initialScanState(engagement) : { current: engagement.currentStep, timeline: [] })
}

function log(state: StepState, event: Omit<StepEvent, 'by'> & { by?: Actor }): StepEvent[] {
  return [...state.timeline, { by: 'You', ...event }]
}

/** Date a step was completed, from the timeline (the last completion, in case it was reopened). */
export function completedOn(state: StepState, step: number): string | undefined {
  return [...state.timeline].reverse().find((e) => e.step === step && (e.kind === 'complete' || e.kind === 'skip' || e.kind === 'auto-advance' || e.kind === 'close'))?.at
}

// ── Blockers ──

/** What stops the current step from moving on, in plain words. Empty when the action is available. */
export function blockers(state: StepState, issues: Issue[]): string[] {
  const review = reviewItems(issues).length
  const open = openBarriers(issues).length
  const reviewText = `${plural(review, 'item')} still ${verb(review, 'needs', 'need')} review`
  switch (state.current) {
    case 1:
      return review ? [reviewText] : []
    case 3:
      return open ? [`${plural(open, 'barrier')} ${verb(open, 'is', 'are')} still open`] : []
    case 4: {
      const out: string[] = []
      if (open) out.push(`${plural(open, 'barrier')} ${verb(open, 'is', 'are')} still open`)
      if (review) out.push(reviewText)
      return out
    }
    default:
      return []
  }
}

// ── Transitions ──

export type Result = { ok: true; state: StepState } | { ok: false; error: string }

export function completeAudit(state: StepState, issues: Issue[], input: { checks: ManualCheck[]; note: string; at: string }): Result {
  if (state.current !== 1) return { ok: false, error: 'The audit step is already complete.' }
  const blocked = blockers(state, issues)
  if (blocked.length) return { ok: false, error: `${blocked[0]}.` }
  if (!input.checks.length) return { ok: false, error: 'Choose at least one manual check that was done.' }
  const checks = MANUAL_CHECKS.map((c) => c.id).filter((c) => input.checks.includes(c))
  const note = `Audit complete. Manual checks: ${checks.map((c) => CHECK_LABEL[c]).join(', ')}.${input.note.trim() ? ` ${input.note.trim()}` : ''}`
  return {
    ok: true,
    state: {
      ...state,
      current: 2,
      manualChecks: { checks, at: input.at, note: input.note.trim() },
      timeline: log(state, { step: 1, at: input.at, kind: 'complete', note }),
    },
  }
}

export function approvePlan(state: StepState, issues: Issue[], input: { target: string; note: string; at: string }): Result {
  if (state.current !== 2) return { ok: false, error: 'The plan can only be approved on step 2.' }
  if (!openBarriers(issues).length) return { ok: false, error: 'There are no open barriers to plan for. Skip to final testing instead.' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.target)) return { ok: false, error: 'Enter the target date for remediation.' }
  if (input.target <= input.at) return { ok: false, error: 'The target date must be in the future.' }
  const n = openBarriers(issues).length
  return {
    ok: true,
    state: {
      ...state,
      current: 3,
      remediationTarget: input.target,
      timeline: log(state, {
        step: 2,
        at: input.at,
        kind: 'complete',
        note: `Remediation plan approved for ${plural(n, 'barrier')}, target ${input.target}.${input.note.trim() ? ` ${input.note.trim()}` : ''}`,
      }),
    },
  }
}

export function skipToTesting(state: StepState, issues: Issue[], at: string): Result {
  if (state.current !== 2) return { ok: false, error: 'Skipping is only possible on step 2.' }
  if (openBarriers(issues).length) return { ok: false, error: 'Open barriers need a remediation plan first.' }
  return {
    ok: true,
    state: { ...state, current: 4, timeline: log(state, { step: 2, at, kind: 'skip', note: 'No open barriers, so remediation was skipped; final testing is next.' }) },
  }
}

export function closeEngagement(state: StepState, issues: Issue[], at: string): Result {
  if (state.current !== 4) return { ok: false, error: 'The engagement can only be closed from step 4.' }
  const blocked = blockers(state, issues)
  if (blocked.length) return { ok: false, error: `${blocked.join(' and ')}.` }
  return { ok: true, state: { ...state, current: DONE, closedAt: at, timeline: log(state, { step: 4, at, kind: 'close', note: 'Engagement closed. The report and statement are final.' }) } }
}

export function reopenEngagement(state: StepState, at: string, note = ''): Result {
  if (state.current !== DONE) return { ok: false, error: 'Only a closed engagement can be reopened.' }
  return {
    ok: true,
    state: {
      ...state,
      current: 4,
      closedAt: undefined,
      timeline: log(state, { step: 4, at, kind: 'reopen', note: `Engagement reopened.${note.trim() ? ` ${note.trim()}` : ''}` }),
    },
  }
}

/**
 * Moves the step on or back after an issue changes. Returns the new state and a notice, or null when
 * nothing moves. Step 3 → 4 when no barrier is open; step 4 or Done → 3 when one is open again.
 */
export function autoSync(state: StepState, issues: Issue[], at: string): { state: StepState; notice: string } | null {
  const open = openBarriers(issues).length
  if (state.current === 3 && open === 0) {
    const notice = 'All barriers closed, so final retest is next.'
    return { state: { ...state, current: 4, timeline: log(state, { step: 3, at, kind: 'auto-advance', by: 'Barrier Ledger', note: notice }) }, notice }
  }
  if ((state.current === 4 || state.current === DONE) && open > 0) {
    const notice = `${plural(open, 'barrier')} ${verb(open, 'is', 'are')} open again, so the engagement is back on remediation.`
    return {
      state: { ...state, current: 3, closedAt: undefined, timeline: log(state, { step: 4, at, kind: 'auto-revert', by: 'Barrier Ledger', note: notice }) },
      notice,
    }
  }
  return null
}
