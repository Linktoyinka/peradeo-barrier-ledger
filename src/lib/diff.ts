export type DiffKind = 'same' | 'removed' | 'added'

export interface DiffLine {
  kind: DiffKind
  text: string
  /** Line number in the before snippet (absent for added lines). */
  oldNo?: number
  /** Line number in the after snippet (absent for removed lines). */
  newNo?: number
}

/** Line diff using a longest-common-subsequence table. Snippets are short, so O(n*m) is fine. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split('\n')
  const b = after.split('\n')
  const n = a.length
  const m = b.length
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i], oldNo: i + 1, newNo: j + 1 })
      i++
      j++
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      out.push({ kind: 'removed', text: a[i], oldNo: i + 1 })
      i++
    } else {
      out.push({ kind: 'added', text: b[j], newNo: j + 1 })
      j++
    }
  }
  while (i < n) out.push({ kind: 'removed', text: a[i], oldNo: ++i })
  while (j < m) out.push({ kind: 'added', text: b[j], newNo: ++j })
  return out
}

export function diffStats(lines: DiffLine[]): { added: number; removed: number } {
  return {
    added: lines.filter((l) => l.kind === 'added').length,
    removed: lines.filter((l) => l.kind === 'removed').length,
  }
}
