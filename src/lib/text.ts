// Small wording helpers so counts in sentences agree: "1 barrier is", "2 barriers are".

/** "1 barrier", "2 barriers", "1 summary"/"2 summaries" with an explicit plural. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** Picks the verb form for a count: verb(1, 'is', 'are') is "is". */
export function verb(n: number, one: string, many: string): string {
  return n === 1 ? one : many
}

/** "a", "a and b", "a, b and c". */
export function listJoin(parts: string[]): string {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/** "0 barriers, 4 best-practice improvements and 2 items that need manual review". Zero improvements are left out. */
export function findingsSentence(counts: { barriers: number; improvements: number; review: number }, reviewWording: 'long' | 'short' = 'long'): string {
  const parts = [plural(counts.barriers, 'barrier')]
  if (counts.improvements) parts.push(plural(counts.improvements, 'best-practice improvement'))
  parts.push(
    reviewWording === 'long'
      ? `${plural(counts.review, 'item')} that ${verb(counts.review, 'needs', 'need')} manual review`
      : `${plural(counts.review, 'item')} to review`,
  )
  return listJoin(parts)
}
