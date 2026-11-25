import type { Engagement, Issue, Journey } from '../types'
import { JOURNEY_LABEL, formatDateLong, isBarrier, isImprovement, journeysIn } from './meta'
import { listJoin, plural } from './text'
import { CHECK_LABEL } from './steps'

export type Jurisdiction = 'saskatchewan' | 'canada' | 'aoda'

export const JURISDICTION_LABEL: Record<Jurisdiction, string> = {
  saskatchewan: 'The Accessible Saskatchewan Act',
  canada: 'Accessible Canada Act',
  aoda: 'AODA (Ontario)',
}

export interface StatementInput {
  organisation: string
  jurisdiction: Jurisdiction
  email: string
  phone: string
  responseDays: number
  date: string
}

export interface StatementSection {
  heading: string
  paragraphs: string[]
  list?: { group: string; items: string[] }[]
}

export interface Statement {
  title: string
  sections: StatementSection[]
}

const JURISDICTION_TEXT: Record<Jurisdiction, (org: string) => string> = {
  saskatchewan: (org) =>
    `${org} follows the goals of The Accessible Saskatchewan Act, which came into force on December 3, 2023. The Act does not yet set a technical standard for websites, so we use WCAG 2.2 Level AA as our target.`,
  canada: (org) =>
    `This statement is part of ${org}'s approach under the Accessible Canada Act, alongside our accessibility plan, feedback process and progress reports. Our target is WCAG 2.2 Level AA. Feedback can be given anonymously.`,
  aoda: (org) =>
    `Under the Integrated Accessibility Standards Regulation (O. Reg. 191/11) of the AODA, public websites of organizations with 50 or more employees in Ontario must meet WCAG 2.0 Level AA. ${org} targets WCAG 2.2 Level AA, which includes those requirements. Accessible formats and communication supports are available on request.`,
}

export function knownLimitations(issues: Issue[]): { group: string; items: string[] }[] {
  // Needs-review results are unconfirmed, so they are not published as limitations.
  const unresolved = issues.filter((i) => i.status !== 'fixed-retested' && isBarrier(i))
  const byJourney = (j: Journey) => unresolved.filter((i) => i.journey === j)
  return journeysIn(issues).map((j) => ({
    group: JOURNEY_LABEL[j],
    items: byJourney(j).map((i) =>
      i.status === 'wont-fix'
        ? `${i.limitation} We have asked the vendor to fix it.`
        : i.limitation,
    ),
  })).filter((g) => g.items.length > 0)
}

export function generateStatement(input: StatementInput, issues: Issue[], engagement: Engagement): Statement {
  const org = input.organisation.trim() || engagement.client
  const limitations = knownLimitations(issues)
  const hasWontFix = issues.some((i) => i.status === 'wont-fix')
  const unresolvedCount = limitations.reduce((n, g) => n + g.items.length, 0)
  const audit = engagement.steps[0]
  const isSite = engagement.siteKind === 'site'
  const place = isSite ? 'website' : 'online store'
  const automatedOnly = engagement.automatedOnly === true
  const fixBy = engagement.remediationTarget
    ? ` We plan to fix ${hasWontFix ? 'them' : 'all of them'} by ${formatDateLong(engagement.remediationTarget)}${hasWontFix ? ', except for third-party components, which depend on their vendors' : ''}.`
    : ' We are planning the fixes now and will add a date to this statement.'
  const isScan = engagement.source === 'scan'
  const manual = engagement.stepState?.manualChecks
  const manualList = manual ? listJoin(manual.checks.map((c) => CHECK_LABEL[c])) : ''
  let conformance: string
  if (isScan && !automatedOnly) {
    // A scan plus spot checks never supports a full-conformance claim.
    conformance =
      unresolvedCount === 0
        ? `We have not yet confirmed full conformance of our ${place} with WCAG 2.2 Level AA. The automated and manual checks we ran found no open barriers, but some criteria still need testing.`
        : `Our ${place} partially conforms with WCAG 2.2 Level AA. Partially conforms means that some parts of the content do not yet fully meet the standard. The known gaps below come from automated and manual testing.`
  } else if (automatedOnly) {
    conformance =
      unresolvedCount === 0
        ? `We have not yet confirmed whether our ${place} conforms with WCAG 2.2 Level AA. Automated testing found no barriers, but automated tools find only part of them, so manual testing comes next.`
        : `Our ${place} partially conforms with WCAG 2.2 Level AA. Partially conforms means that some parts of the content do not yet fully meet the standard. The known gaps below come from automated testing; manual testing comes next and may find more.`
  } else {
    conformance =
      unresolvedCount === 0
        ? `Our online store fully conforms with WCAG 2.2 Level AA in the journeys we tested: browsing, product pages, cart and checkout.`
        : `Our online store partially conforms with WCAG 2.2 Level AA. Partially conforms means that some parts of the content do not yet fully meet the standard. The known gaps are listed below.`
  }
  const improvements = issues.filter(isImprovement).length
  const improvementNote = improvements
    ? `Automated testing also suggested ${plural(improvements, 'best-practice improvement')}. ${improvements === 1 ? 'It is' : 'They are'} not a failure of WCAG, so ${improvements === 1 ? 'it is' : 'they are'} not listed here.`
    : ''
  const pageCount = engagement.pages?.length ?? engagement.templatesTested
  const assessed = isScan && manual
    ? `On ${formatDateLong(audit.start)} we tested ${plural(pageCount, 'page')} of the ${place} with axe-core, an automated checker, and on ${formatDateLong(manual.at)} we checked by hand with: ${manualList}. Fixes are retested before we mark them complete.`
    : automatedOnly
    ? `On ${formatDateLong(audit.start)} we tested ${pageCount} page${pageCount === 1 ? '' : 's'} of the ${place} with axe-core, an automated checker. Automated tools find only part of the barriers, so we will follow with manual testing using a keyboard and screen readers. Fixes are retested before we mark them complete.`
    : `The store was audited between ${formatDateLong(audit.start)} and ${formatDateLong(audit.end ?? audit.start)} with automated tools (axe, WAVE and Lighthouse) and manual testing with a keyboard, NVDA, VoiceOver and TalkBack. Fixes are retested with the same tools before we mark them complete.`

  const contact: string[] = []
  if (input.email.trim()) contact.push(`Email: ${input.email.trim()}`)
  if (input.phone.trim()) contact.push(`Phone: ${input.phone.trim()}`)

  return {
    title: `Accessibility statement for ${org}`,
    sections: [
      {
        heading: 'Our commitment',
        paragraphs: [
          isSite
            ? `${org} wants everyone to be able to use our website, including people who use screen readers, keyboards, magnification, voice control or other assistive technology.`
            : `${org} wants everyone to be able to browse, choose and buy from our online store, including people who use screen readers, keyboards, magnification, voice control or other assistive technology.`,
        ],
      },
      {
        heading: 'Conformance status',
        paragraphs: [
          conformance,
          JURISDICTION_TEXT[input.jurisdiction](org),
        ],
      },
      {
        heading: 'Known limitations',
        paragraphs: [
          unresolvedCount
            ? `We know about ${plural(unresolvedCount, 'barrier')} that we have not fixed yet.${fixBy}`
            : automatedOnly
              ? 'Automated testing found no barriers. Manual testing has not been done yet.'
              : 'We are not aware of any barriers in the tested journeys.',
          ...(improvementNote ? [improvementNote] : []),
        ],
        list: limitations,
      },
      {
        heading: isSite ? 'How we assessed the website' : 'How we assessed the store',
        paragraphs: [assessed],
      },
      {
        heading: 'Feedback and contact',
        paragraphs: [
          `If you find a barrier, or need information in another format, please contact us. We aim to reply within ${input.responseDays} business day${input.responseDays === 1 ? '' : 's'}.`,
          ...contact,
        ],
      },
      {
        heading: 'Date',
        paragraphs: [`This statement was prepared on ${formatDateLong(input.date)}. We review it at least once a year and after major changes to the ${isSite ? 'website' : 'store'}.`],
      },
    ],
  }
}

export function statementPlainText(s: Statement): string {
  const out: string[] = [s.title, '']
  for (const sec of s.sections) {
    out.push(sec.heading, ...sec.paragraphs)
    for (const g of sec.list ?? []) {
      out.push(`${g.group}:`, ...g.items.map((i) => `- ${i}`))
    }
    out.push('')
  }
  return out.join('\n').trim()
}
