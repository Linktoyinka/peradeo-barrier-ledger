export type Level = 'A' | 'AA'
export type Severity = 'blocker' | 'serious' | 'moderate' | 'minor'
export type Journey = 'browse' | 'product' | 'cart' | 'checkout'
export type Status = 'open' | 'in-remediation' | 'fixed-retested' | 'wont-fix'
export type Method =
  | 'axe'
  | 'wave'
  | 'lighthouse'
  | 'keyboard'
  | 'nvda'
  | 'voiceover'
  | 'talkback'
  | 'zoom'
  | 'inspection'
export type AssistiveTech = 'nvda-firefox' | 'voiceover-safari' | 'keyboard'
export type RetestResult = 'pass' | 'fail' | 'not-run' | 'na'
export type CodeLang = 'html' | 'css' | 'php' | 'js'
export type Actor = 'Audit lead' | 'Remediation developer' | 'Client store manager' | 'You'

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
}

export interface Step {
  name: string
  detail: string
  duration: string
  start: string
  end?: string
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
}
