// Small string helpers for fix templates. They edit only the first opening tag of a snippet, which is
// what axe reports as the failing element. No DOM needed, so they run anywhere.

const OPEN_TAG = /^(\s*)<([a-zA-Z][\w:-]*)([^>]*?)(\s*\/?)>/

export function tagName(html: string): string {
  return OPEN_TAG.exec(html)?.[2].toLowerCase() ?? ''
}

function attrPattern(name: string): RegExp {
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`\\s${n}(?:\\s*=\\s*("[^"]*"|'[^']*'|[^\\s"'>]+))?(?=[\\s/>]|$)`, 'i')
}

/** Escapes a value for a double-quoted attribute. */
export function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

function unquote(v: string | undefined): string {
  if (v === undefined) return ''
  return /^["']/.test(v) ? v.slice(1, -1) : v
}

export function getAttr(html: string, name: string): string | null {
  const m = OPEN_TAG.exec(html)
  if (!m) return null
  const a = attrPattern(name).exec(m[3])
  return a ? unquote(a[1]) : null
}

/** Sets an attribute on the first tag, replacing an existing value. */
export function setAttr(html: string, name: string, value: string): string {
  const m = OPEN_TAG.exec(html)
  if (!m) return html
  const [whole, lead, tag, attrs, close] = m
  const re = attrPattern(name)
  const next = re.test(attrs) ? attrs.replace(re, ` ${name}="${escapeAttr(value)}"`) : `${attrs} ${name}="${escapeAttr(value)}"`
  return `${lead}<${tag}${next}${close}>${html.slice(whole.length)}`
}

export function removeAttr(html: string, name: string): string {
  const m = OPEN_TAG.exec(html)
  if (!m) return html
  const [whole, lead, tag, attrs, close] = m
  return `${lead}<${tag}${attrs.replace(attrPattern(name), '')}${close}>${html.slice(whole.length)}`
}

/** Adds CSS declarations to the inline style of the first tag, replacing properties already set. */
export function mergeStyle(html: string, decls: Record<string, string>): string {
  const current = getAttr(html, 'style') ?? ''
  const map = new Map<string, string>()
  for (const part of current.split(';')) {
    const i = part.indexOf(':')
    if (i > 0) map.set(part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim())
  }
  for (const [k, v] of Object.entries(decls)) map.set(k, v)
  return setAttr(html, 'style', [...map].map(([k, v]) => `${k}: ${v}`).join('; '))
}

/** Replaces the tag name of the first element and its matching closing tag at the end, if present. */
export function renameTag(html: string, to: string): string {
  const m = OPEN_TAG.exec(html)
  if (!m) return html
  const from = m[2]
  let out = `${m[1]}<${to}${m[3]}${m[4]}>${html.slice(m[0].length)}`
  const close = new RegExp(`</${from}>(\\s*)$`, 'i')
  out = out.replace(close, `</${to}>$1`)
  return out
}

/** Text content with tags removed and whitespace collapsed. */
export function textOf(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function indent(html: string, by = '  '): string {
  return html
    .split('\n')
    .map((l) => by + l)
    .join('\n')
}

// ── Colour contrast ──

export function parseHex(hex: string): [number, number, number] | null {
  let h = hex.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, (c) => c + c)
  if (!/^[0-9a-f]{6}$/i.test(h)) return null
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
}

export function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** WCAG contrast ratio of two colours. */
export function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/**
 * The closest foreground colour that reaches the target ratio on the background, found by mixing the
 * original colour toward black or white (whichever gets there with less change).
 */
export function fixForeground(fgHex: string, bgHex: string, target: number): string | null {
  const fg = parseHex(fgHex)
  const bg = parseHex(bgHex)
  if (!fg || !bg) return null
  if (contrastRatio(fg, bg) >= target) return toHex(fg)
  const towards = (end: number) => {
    for (let t = 0.01; t <= 1.0001; t += 0.01) {
      const c = fg.map((v) => v + (end - v) * t) as [number, number, number]
      const rounded = c.map(Math.round) as [number, number, number]
      if (contrastRatio(rounded, bg) >= target) return { t, hex: toHex(rounded) }
    }
    return null
  }
  const dark = towards(0)
  const light = towards(255)
  if (dark && light) return dark.t <= light.t ? dark.hex : light.hex
  return (dark ?? light)?.hex ?? null
}

export interface ContrastFinding {
  ratio: number
  fg: string
  bg: string
  expected: number
}

/** Reads axe's color-contrast failure summary. */
export function parseContrastSummary(summary: string): ContrastFinding | null {
  const m =
    /contrast of ([\d.]+) \(foreground color: (#[0-9a-f]{3,6}), background color: (#[0-9a-f]{3,6})[\s\S]*?Expected contrast ratio of ([\d.]+):1/i.exec(
      summary,
    )
  if (!m) return null
  return { ratio: Number(m[1]), fg: m[2].toLowerCase(), bg: m[3].toLowerCase(), expected: Number(m[4]) }
}
