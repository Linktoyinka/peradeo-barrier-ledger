export type Level = 'A' | 'AA'
export type Severity = 'blocker' | 'serious' | 'moderate' | 'minor'
/** 'other' is for pages outside a shopping journey; the sample store engagement does not use it. */
export type Journey = 'browse' | 'product' | 'cart' | 'checkout' | 'other'
/**
 * 'needs-review' is an automated result a person still has to confirm; it is not a confirmed barrier.
 * 'not-a-barrier' is a needs-review result a person checked and dismissed; it never counts.
 */
export type Status = 'needs-review' | 'open' | 'in-remediation' | 'fixed-retested' | 'wont-fix' | 'not-a-barrier'
export type Method =
  | 'axe'
  /** axe could not decide; listed under "needs review" in its results. */
  | 'axe-review'
  | 'wave'
  | 'lighthouse'
  | 'keyboard'
  | 'nvda'
  | 'voiceover'
  | 'talkback'
  | 'zoom'
  | 'inspection'
  | 'jaws'
  | 'narrator'
  | 'user-report'
export type AssistiveTech = 'nvda-firefox' | 'voiceover-safari' | 'keyboard'
export type RetestResult = 'pass' | 'fail' | 'not-run' | 'na'
export type CodeLang = 'html' | 'css' | 'php' | 'js'
export type Actor = 'Audit lead' | 'Remediation developer' | 'Client store manager' | 'You' | 'Automated scan' | 'Barrier Ledger'

export interface Criterion {
  sc: string
  name: string
  level: Level
  /** Slug used by the W3C "Understanding WCAG 2.2" pages. */
  slug: string
}

export interface Retest {
  result: RetestResult
  date?: string
  note?: string
}

export interface HistoryEntry {
  date: string
  actor: Actor
  /** New status, or null when the entry is a comment without a status change. */
  status: Status | null
  note: string
}

/** Where a scanned issue came from. Absent on hand-written (sample) issues. */
export interface ScanOrigin {
  ruleId: string
  helpUrl: string
  pageUrl: string
  /** Elements axe flagged on the page (may be more than the selectors listed). */
  nodeCount: number
  /** First few selectors, in axe's order. */
  selectors: string[]
  axeTags: string[]
  /** True when axe files the rule as best practice, so it maps to no WCAG criterion. */
  bestPractice: boolean
  /** Nearest criterion for a best-practice rule, for context only; it does not count in the ACR. */
  relatedSc?: string
  /** Plain note on how the rule was mapped, for example why there is no criterion. */
  mappingNote: string
  /** True when the After code came from a fix template and must be reviewed before shipping. */
  suggestedFix: boolean
  /** Why axe could not decide (needs-review items), grouped, most common first. */
  reasons?: { reason: string; count: number; selectors: string[] }[]
  /** Why a failed rule was sent to review instead of logged as a barrier (experimental and similar rules). */
  reviewNote?: string
}

/** Which automated checks ran and passed, per rule, for "Not evaluated" remarks in the report. */
export interface AutomatedCoverage {
  pages: number
  rules: { id: string; tags: string[]; passedOn: number[]; ranOn: number[] }[]
}

export interface Issue {
  id: string
  title: string
  /** Success criteria, primary first. */
  sc: string[]
  journey: Journey
  page: string
  /** True when the barrier comes from a shared template and appears on every page. */
  siteWide: boolean
  template: string
  selector: string
  severity: Severity
  status: Status
  foundBy: Method[]
  whyItFails: string
  impact: string
  /** Plain-language sentence for the public accessibility statement. */
  limitation: string
  lang: CodeLang
  before: string
  after: string
  remediation: string
  retests: Record<AssistiveTech, Retest>
  history: HistoryEntry[]
  scan?: ScanOrigin
  /** Set on findings a person logged by hand (the "Add a finding" form). Only these can be edited or deleted. */
  manual?: { createdAt: string }
}

export interface Step {
  name: string
  detail: string
  duration: string
  start: string
  end?: string
}

/** Manual checks a tester can record when completing the audit. */
export type ManualCheck = 'keyboard' | 'nvda' | 'voiceover' | 'talkback' | 'jaws' | 'zoom' | 'contrast'

export interface StepEvent {
  /** The step the event happened on. */
  step: number
  at: string
  by: Actor
  kind: 'start' | 'complete' | 'skip' | 'auto-advance' | 'auto-revert' | 'close' | 'reopen'
  note: string
}

/** Where an engagement is in Peradeo's four steps. current is 1 to 4, or 5 once closed. */
export interface StepState {
  current: number
  timeline: StepEvent[]
  manualChecks?: { checks: ManualCheck[]; at: string; note: string }
  remediationTarget?: string
  closedAt?: string
}

export interface Engagement {
  client: string
  clientSummary: string
  platform: string
  standard: string
  laws: string[]
  templatesTested: number
  currentStep: number
  reportDate: string
  remediationTarget: string
  steps: Step[]
  notApplicable: Record<string, string>
  /** 'scan' when built from automated scan results. The sample engagement leaves these unset. */
  source?: 'sample' | 'scan'
  /** True while only automated testing has been done; criteria without findings are then "not evaluated". */
  automatedOnly?: boolean
  /** Wording for statements: an online store or a website. Defaults to store. */
  siteKind?: 'store' | 'site'
  /** Page URLs in scope. */
  pages?: string[]
  /** Rules axe ran and passed. Missing on scans saved before passes were recorded. */
  coverage?: AutomatedCoverage
  /** What the scan could not reach, for example embedded frames. */
  coverageNotes?: string[]
  /** Step progress and its timeline. Saved with the engagement; scans start on step 1. */
  stepState?: StepState
}
