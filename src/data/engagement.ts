import type { Engagement } from '../types'

// Sample engagement. The client is fictional.
export const engagement: Engagement = {
  client: 'Halcyon Lug & Strap',
  clientSummary: 'Leather and FKM rubber watch straps, sold online to Canada and the USA',
  platform: 'WordPress 6.8, WooCommerce 9.3, Storefront child theme',
  standard: 'WCAG 2.2 Level AA',
  laws: ['ADA Title III', 'AODA'],
  templatesTested: 14,
  currentStep: 3,
  reportDate: '2026-11-25',
  remediationTarget: '2026-12-18',
  steps: [
    {
      name: 'Accessibility assessment & audit',
      detail: 'Automated scans with axe, WAVE and Lighthouse, then manual testing with keyboard, NVDA, VoiceOver and TalkBack across 14 templates.',
      duration: '3 weeks',
      start: '2026-10-05',
      end: '2026-10-23',
    },
    {
      name: 'Compliance strategy & planning',
      detail: 'Barriers sequenced by user impact: checkout and login first, then cart, product pages and browsing.',
      duration: '1 week',
      start: '2026-10-26',
      end: '2026-10-30',
    },
    {
      name: 'Technical implementation & remediation',
      detail: 'Fixes made in the child theme, template overrides and plugin settings. Existing design kept.',
      duration: '7 weeks',
      start: '2026-11-02',
      end: '2026-12-18',
    },
    {
      name: 'Testing, training & ongoing support',
      detail: 'Full retest, ACR and accessibility statement, content editor training, then monthly monitoring.',
      duration: 'Retainer',
      start: '2027-01-04',
    },
  ],
  notApplicable: {
    '1.2.1': 'No audio-only or video-only content on the store.',
    '1.2.2': 'No prerecorded video with audio.',
    '1.2.3': 'No prerecorded video.',
    '1.2.4': 'No live audio or video.',
    '1.2.5': 'No prerecorded video.',
    '1.4.2': 'No audio plays automatically.',
    '2.1.4': 'No single-key keyboard shortcuts.',
    '2.5.4': 'No functions triggered by device motion.',
  },
}
