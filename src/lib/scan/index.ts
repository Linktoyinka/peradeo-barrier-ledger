// Converts /api/scan results into ledger issues and an engagement.
export * from './types'
export { mapRuleToCriteria, severityFor, tagToSc, type CriterionMapping } from './criteria'
export { journeyForUrl, looksLikeStore, SITE_JOURNEYS, STORE_JOURNEYS, type JourneyConfig, type JourneyRule } from './journeys'
export { applyFixTemplate, FIX_TEMPLATES, SUGGESTED_FIX_MARKER, type FixContext, type FixTemplate } from './fixes'
export { buildScanEngagement, clientName, pageLabel, scanToIssues, type ConvertOptions } from './convert'
