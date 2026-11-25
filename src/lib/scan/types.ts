// Wire format of POST /api/scan. Mirrors ScanResult in api/_lib/scan-core.ts; kept here so browser
// code does not import from the serverless folder. Change both together.

export type AxeImpact = 'minor' | 'moderate' | 'serious' | 'critical'

export interface ScanNode {
  target: string
  html: string
  failureSummary: string
}

export interface ScanRule {
  id: string
  impact: AxeImpact | null
  tags: string[]
  help: string
  helpUrl: string
  description: string
  nodeCount: number
  nodes: ScanNode[]
}

export interface ScanPageResult {
  url: string
  finalUrl: string
  title: string
  scannedAt: string
  axeVersion: string
  violations: ScanRule[]
  incomplete: ScanRule[]
  passesCount: number
  links: string[]
  blockedRequests?: number
}
