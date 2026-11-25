import type { CodeLang } from '../types'

export interface Token {
  text: string
  /** Token class, or empty for plain text. */
  t: '' | 'tag' | 'attr' | 'str' | 'com' | 'kw' | 'num' | 'prop'
}

// A small, line-based highlighter. Good enough for short snippets; it never needs to be a parser.
const RULES: Record<CodeLang, [RegExp, Token['t']][]> = {
  html: [
    [/^<!--.*?(-->|$)/, 'com'],
    [/^\/\/.*$/, 'com'],
    [/^<\?php|^\?>/, 'kw'],
    [/^<\/?[a-zA-Z][\w-]*/, 'tag'],
    [/^\/?>/, 'tag'],
    [/^[a-zA-Z_:][\w:.-]*(?==)/, 'attr'],
    [/^"[^"]*"|^'[^']*'/, 'str'],
  ],
  css: [
    [/^\/\*.*?(\*\/|$)/, 'com'],
    [/^@media|^!important/, 'kw'],
    [/^--?[a-zA-Z][\w-]*(?=\s*:)/, 'prop'],
    [/^#[0-9a-fA-F]{3,8}\b/, 'num'],
    [/^\d+(\.\d+)?(px|em|rem|%|s)?/, 'num'],
    [/^"[^"]*"|^'[^']*'/, 'str'],
  ],
  php: [
    [/^\/\/.*$/, 'com'],
    [/^<\?php|^\?>/, 'kw'],
    [/^\b(function|return|array|array_merge|add_filter|add_action|echo|true|false)\b/, 'kw'],
    [/^\$[a-zA-Z_]\w*/, 'attr'],
    [/^<\/?[a-zA-Z][\w-]*/, 'tag'],
    [/^"[^"]*"|^'[^']*'/, 'str'],
  ],
  js: [
    [/^<!--.*?(-->|$)/, 'com'],
    [/^\/\/.*$/, 'com'],
    [/^<\/?[a-zA-Z][\w-]*/, 'tag'],
    [/^\b(function|return|if|const|let|var|true|false)\b/, 'kw'],
    [/^"[^"]*"|^'[^']*'/, 'str'],
    [/^\d+/, 'num'],
  ],
}

export function tokenizeLine(line: string, lang: CodeLang): Token[] {
  const rules = RULES[lang]
  const out: Token[] = []
  let rest = line
  let plain = ''
  while (rest.length) {
    let matched = false
    for (const [re, t] of rules) {
      const m = re.exec(rest)
      if (m && m[0].length) {
        if (plain) {
          out.push({ text: plain, t: '' })
          plain = ''
        }
        out.push({ text: m[0], t })
        rest = rest.slice(m[0].length)
        matched = true
        break
      }
    }
    if (!matched) {
      // Consume a run of characters that cannot start a token, keeping words whole.
      const m = /^[\w$-]+|^./.exec(rest)!
      plain += m[0]
      rest = rest.slice(m[0].length)
    }
  }
  if (plain) out.push({ text: plain, t: '' })
  return out
}
