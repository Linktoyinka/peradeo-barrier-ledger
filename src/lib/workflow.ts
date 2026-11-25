import type { AssistiveTech, Issue, RetestResult, Status } from '../types'
import { ATS, AT_LABEL, STATUS_LABEL } from './meta'

/** Returns a copy of the issue with a new status and a history entry. */
export function applyStatusChange(issue: Issue, status: Status, note: string, date: string): Issue {
  if (status === issue.status && !note.trim()) return issue
  const text = note.trim() || `Status changed to ${STATUS_LABEL[status].toLowerCase()}.`
  return {
    ...issue,
    status,
    history: [...issue.history, { date, actor: 'You', status: status === issue.status ? null : status, note: text }],
  }
}

/**
 * Records a retest round. Any fail sends the issue back to remediation.
 * When every applicable technology passes, the issue becomes fixed and retested.
 * Otherwise the status is unchanged and the round is logged.
 */
export function applyRetest(issue: Issue, results: Record<AssistiveTech, RetestResult>, date: string): Issue {
  const retests = { ...issue.retests }
  for (const at of ATS) {
    const result = results[at]
    const prev = issue.retests[at]
    retests[at] = {
      result,
      date: result === 'pass' || result === 'fail' ? date : undefined,
      note: result === prev.result ? prev.note : undefined,
    }
  }

  const applicable = ATS.filter((at) => results[at] !== 'na')
  const failed = applicable.filter((at) => results[at] === 'fail')
  const allPass = applicable.length > 0 && applicable.every((at) => results[at] === 'pass')

  let status: Status = issue.status
  let note: string
  if (failed.length) {
    status = issue.status === 'wont-fix' ? 'wont-fix' : 'in-remediation'
    note = `Retest failed with ${failed.map((at) => AT_LABEL[at]).join(' and ')}.`
  } else if (allPass) {
    status = 'fixed-retested'
    note = `Retest passed with ${applicable.map((at) => AT_LABEL[at]).join(', ')}.`
  } else {
    note = 'Retest recorded; some technologies not run yet.'
  }

  return {
    ...issue,
    status,
    retests,
    history: [...issue.history, { date, actor: 'You', status: status === issue.status ? null : status, note }],
  }
}
