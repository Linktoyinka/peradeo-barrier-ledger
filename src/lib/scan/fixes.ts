// Hand-written fix templates for the most common axe rules.
//
// Each template turns the failing element's HTML into a plausible After snippet and explains the fix in
// plain words. Placeholders in [square brackets] must be replaced by a person who knows the content.
// Every After snippet is a suggested fix to review before shipping, never a verified one.

import {
  getAttr,
  indent,
  mergeStyle,
  parseContrastSummary,
  fixForeground,
  removeAttr,
  renameTag,
  setAttr,
  tagName,
  textOf,
} from './html'

export interface FixContext {
  /** HTML of the first failing element, as axe reported it. */
  html: string
  target: string
  failureSummary: string
  /** Elements axe flagged for this rule on the page. */
  count: number
}

export interface FixTemplate {
  /** Issue title for the number of flagged elements. */
  title: (count: number) => string
  /** Who is affected and how. */
  impact: string
  /** Sentence for the public accessibility statement. */
  limitation: string
  /** What to change, in plain words. */
  notes: string
  /** Returns the After snippet, or null when the fix cannot be shown from the element alone. */
  fix?: (ctx: FixContext) => string | null
}

export const SUGGESTED_FIX_MARKER = '<!-- Suggested fix: review before shipping -->'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Attribute named in axe summaries such as 'ARIA attribute is not allowed: aria-checked="true"'. */
function attrFromSummary(summary: string): string | null {
  return /(aria-[a-z]+)/i.exec(summary)?.[1].toLowerCase() ?? null
}

function addLabel(ctx: FixContext, text = '[Field label]'): string {
  const id = getAttr(ctx.html, 'id') || `${getAttr(ctx.html, 'name') || 'field'}-input`.replace(/[^\w-]/g, '-')
  const field = getAttr(ctx.html, 'id') ? ctx.html : setAttr(ctx.html, 'id', id)
  return `<label for="${id}">${text}</label>\n${field}`
}

/** Guesses an autocomplete token from the field's name, id or type. */
function autocompleteToken(html: string): string {
  const hint = `${getAttr(html, 'name') ?? ''} ${getAttr(html, 'id') ?? ''} ${getAttr(html, 'type') ?? ''}`.toLowerCase()
  const table: [RegExp, string][] = [
    [/e-?mail/, 'email'],
    [/phone|tel/, 'tel'],
    [/first|given|fname/, 'given-name'],
    [/last|family|surname|lname/, 'family-name'],
    [/post|zip/, 'postal-code'],
    [/address|street/, 'street-address'],
    [/city|town/, 'address-level2'],
    [/country/, 'country-name'],
    [/organi[sz]ation|company/, 'organization'],
    [/user/, 'username'],
    [/pass/, 'current-password'],
    [/name/, 'name'],
  ]
  return table.find(([re]) => re.test(hint))?.[1] ?? '[valid token, for example email]'
}

const nameWithAriaLabel = (placeholder: string) => (ctx: FixContext) => setAttr(ctx.html, 'aria-label', placeholder)

export const FIX_TEMPLATES: Record<string, FixTemplate> = {
  // ── Text alternatives ──
  'image-alt': {
    title: (n) => `${plural(n, 'image')} without a text alternative`,
    impact: 'Screen reader users hear the file name or nothing at all, so they miss what the image shows or does.',
    limitation: 'Some images have no text alternative, so screen reader users miss what they show.',
    notes:
      'Add an alt attribute. Describe what the image shows or does in a few words. If the image is decorative (borders, spacers, background shapes), use alt="" so screen readers skip it.',
    fix: (ctx) => setAttr(ctx.html, 'alt', '[Describe the image, or leave empty if decorative]'),
  },
  'input-image-alt': {
    title: (n) => `${plural(n, 'image button')} without a text alternative`,
    impact: 'Screen reader users hear "button" with no name, so they cannot tell what it does.',
    limitation: 'Some image buttons have no text name, so screen reader users cannot tell what they do.',
    notes: 'Add an alt attribute that says what the button does, for example "Search" or "Add to cart".',
    fix: (ctx) => setAttr(ctx.html, 'alt', '[What the button does]'),
  },
  'role-img-alt': {
    title: (n) => `${plural(n, 'element')} with role="img" but no text alternative`,
    impact: 'Screen reader users hear "image" with no description.',
    limitation: 'Some graphics have no text alternative.',
    notes: 'Give the element an aria-label that describes the image, or remove role="img" if it is decorative and add aria-hidden="true".',
    fix: nameWithAriaLabel('[Describe the image]'),
  },
  'svg-img-alt': {
    title: (n) => `${plural(n, 'SVG image')} without a text alternative`,
    impact: 'Screen reader users hear "image" with no description.',
    limitation: 'Some SVG graphics have no text alternative.',
    notes: 'Add aria-label (or a <title> as the first child) to the SVG. If the SVG is decorative, use aria-hidden="true" instead of role="img".',
    fix: nameWithAriaLabel('[Describe the image]'),
  },
  'area-alt': {
    title: (n) => `${plural(n, 'image map area')} without a text alternative`,
    impact: 'Screen reader users cannot tell where the image map links go.',
    limitation: 'Some image map links have no text alternative.',
    notes: 'Add an alt attribute to each <area> that says where the link goes.',
    fix: (ctx) => setAttr(ctx.html, 'alt', '[Where this link goes]'),
  },
  'object-alt': {
    title: (n) => `${plural(n, 'embedded object')} without a text alternative`,
    impact: 'Screen reader users get no description of the embedded content.',
    limitation: 'Some embedded objects have no text alternative.',
    notes: 'Add an aria-label describing the object, and fallback text inside the <object> element.',
    fix: nameWithAriaLabel('[Describe the embedded content]'),
  },
  'image-redundant-alt': {
    title: (n) => `${plural(n, 'image')} with alt text that repeats nearby text`,
    impact: 'Screen reader users hear the same words twice.',
    limitation: 'Some image descriptions repeat the text next to them.',
    notes: 'When the link or button text already says it, make the image alt empty (alt="").',
    fix: (ctx) => setAttr(ctx.html, 'alt', ''),
  },
  'video-caption': {
    title: (n) => `${plural(n, 'video')} without captions`,
    impact: 'Deaf and hard-of-hearing visitors miss everything said in the video.',
    limitation: 'Some videos have no captions.',
    notes: 'Add a captions track in WebVTT format. Auto-generated captions must be checked and corrected by a person.',
    fix: (ctx) => {
      const open = /^\s*<video[^>]*>/i.exec(ctx.html)?.[0]
      if (!open) return null
      return `${open}\n  <track kind="captions" src="[captions.vtt]" srclang="en" label="English">\n  ...\n</video>`
    },
  },

  // ── Names of links, buttons and controls ──
  'link-name': {
    title: (n) => `${plural(n, 'link')} with no accessible name`,
    impact: 'Screen reader users hear "link" with no destination, and voice control users cannot say its name.',
    limitation: 'Some links have no text, so screen reader users cannot tell where they go.',
    notes:
      'Give every link text that says where it goes. For a link that wraps only an image, put that text in the image alt. Otherwise add visible text, or an aria-label as a last resort.',
    fix: (ctx) => {
      if (/<img\b/i.test(ctx.html) && !/<img\b[^>]*\balt\s*=\s*"[^"]+"/i.test(ctx.html)) {
        return ctx.html.replace(/<img\b([^>]*?)(\s*\/?)>/i, (m, attrs: string, close: string) =>
          /\balt\s*=/.test(attrs) ? m.replace(/\balt\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, 'alt="[Where this link goes]"') : `<img${attrs} alt="[Where this link goes]"${close}>`,
        )
      }
      return setAttr(ctx.html, 'aria-label', '[Where this link goes]')
    },
  },
  'button-name': {
    title: (n) => `${plural(n, 'button')} with no accessible name`,
    impact: 'Screen reader users hear "button" with no name and cannot tell what it does.',
    limitation: 'Some buttons have no name, so screen reader users cannot tell what they do.',
    notes: 'Give the button visible text. For icon-only buttons, add an aria-label that says what it does, and hide the icon with aria-hidden="true".',
    fix: nameWithAriaLabel('[What the button does]'),
  },
  'input-button-name': {
    title: (n) => `${plural(n, 'input button')} with no accessible name`,
    impact: 'Screen reader users hear "button" with no name.',
    limitation: 'Some buttons have no name.',
    notes: 'Add a value attribute with the button text.',
    fix: (ctx) => setAttr(ctx.html, 'value', '[Button text]'),
  },
  'aria-command-name': {
    title: (n) => `${plural(n, 'ARIA button, link or menu item')} with no accessible name`,
    impact: 'Screen reader users hear the role with no name.',
    limitation: 'Some controls have no name.',
    notes: 'Add text inside the element, or an aria-label that says what it does.',
    fix: nameWithAriaLabel('[What this control does]'),
  },
  'aria-input-field-name': {
    title: (n) => `${plural(n, 'ARIA input field')} with no accessible name`,
    impact: 'Screen reader users do not know what to enter.',
    limitation: 'Some custom fields have no label.',
    notes: 'Point aria-labelledby at the visible label, or add an aria-label.',
    fix: nameWithAriaLabel('[Field label]'),
  },
  'aria-toggle-field-name': {
    title: (n) => `${plural(n, 'ARIA toggle')} with no accessible name`,
    impact: 'Screen reader users hear "checkbox" or "switch" with no name.',
    limitation: 'Some toggles have no label.',
    notes: 'Point aria-labelledby at the visible label, or add an aria-label.',
    fix: nameWithAriaLabel('[What this toggles]'),
  },
  'aria-meter-name': {
    title: (n) => `${plural(n, 'meter')} with no accessible name`,
    impact: 'Screen reader users hear a value with no context.',
    limitation: 'Some meters have no label.',
    notes: 'Add an aria-label or aria-labelledby that says what the meter measures.',
    fix: nameWithAriaLabel('[What this measures]'),
  },
  'aria-progressbar-name': {
    title: (n) => `${plural(n, 'progress bar')} with no accessible name`,
    impact: 'Screen reader users hear a percentage with no context.',
    limitation: 'Some progress bars have no label.',
    notes: 'Add an aria-label or aria-labelledby that says what is loading or progressing.',
    fix: nameWithAriaLabel('[What is in progress]'),
  },
  'aria-tooltip-name': {
    title: (n) => `${plural(n, 'tooltip')} with no accessible name`,
    impact: 'Screen reader users get an empty tooltip.',
    limitation: 'Some tooltips are empty for screen readers.',
    notes: 'Put the tooltip text inside the element, or add an aria-label.',
    fix: nameWithAriaLabel('[Tooltip text]'),
  },
  'aria-dialog-name': {
    title: (n) => `${plural(n, 'dialog')} with no accessible name`,
    impact: 'Screen reader users hear "dialog" with no title when it opens.',
    limitation: 'Some dialogs have no title for screen readers.',
    notes: 'Point aria-labelledby at the dialog heading.',
    fix: (ctx) => setAttr(ctx.html, 'aria-labelledby', '[id of the dialog heading]'),
  },
  'frame-title': {
    title: (n) => `${plural(n, 'frame')} without a title`,
    impact: 'Screen reader users hear "frame" with no idea what is inside.',
    limitation: 'Some embedded frames have no title.',
    notes: 'Add a title attribute that says what the frame contains, for example "Map of our store" or "Payment form".',
    fix: (ctx) => setAttr(ctx.html, 'title', '[What this frame contains]'),
  },
  'label-content-name-mismatch': {
    title: (n) => `${plural(n, 'control')} whose spoken name does not match the visible text`,
    impact: 'Voice control users say the words they see, and nothing happens.',
    limitation: 'Some controls have a hidden name that differs from their visible text.',
    notes:
      'Make the accessible name start with the visible text. Usually the simplest fix is to remove the aria-label so the visible text becomes the name, or rewrite it so it begins with the same words.',
    fix: (ctx) => {
      const visible = textOf(ctx.html)
      return visible ? setAttr(ctx.html, 'aria-label', `${visible} [optional extra context]`) : removeAttr(ctx.html, 'aria-label')
    },
  },

  // ── Forms ──
  label: {
    title: (n) => `${plural(n, 'form field')} without a label`,
    impact: 'Screen reader users do not know what to type or choose, and the label cannot be clicked to focus the field.',
    limitation: 'Some form fields have no label, so screen reader users do not know what to enter.',
    notes: 'Add a visible <label> tied to the field with for and id. For radio buttons and checkboxes, wrap each group in a <fieldset> with a <legend>.',
    fix: (ctx) => addLabel(ctx),
  },
  'select-name': {
    title: (n) => `${plural(n, 'drop-down')} without a label`,
    impact: 'Screen reader users hear "combo box" with no idea what it chooses.',
    limitation: 'Some drop-down menus have no label.',
    notes: 'Add a visible <label> tied to the <select> with for and id.',
    fix: (ctx) => addLabel(ctx, '[What this list chooses]'),
  },
  'label-title-only': {
    title: (n) => `${plural(n, 'form field')} labelled only by a title or placeholder`,
    impact: 'Sighted users lose the label as soon as they start typing, and some screen readers ignore title.',
    limitation: 'Some form fields have no visible label.',
    notes: 'Add a visible <label> tied to the field. Keep the placeholder for examples only.',
    fix: (ctx) => addLabel(ctx, getAttr(ctx.html, 'title') || getAttr(ctx.html, 'placeholder') || '[Field label]'),
  },
  'form-field-multiple-labels': {
    title: (n) => `${plural(n, 'form field')} with more than one label`,
    impact: 'Screen readers may read only one label, or both in a confusing order.',
    limitation: 'Some form fields have conflicting labels.',
    notes: 'Keep one <label> per field. Move extra hints into text linked with aria-describedby.',
  },
  'autocomplete-valid': {
    title: (n) => `${plural(n, 'form field')} with an invalid autocomplete value`,
    impact: 'Browsers and assistive tools cannot fill in personal details, which costs people with memory or motor impairments extra effort.',
    limitation: 'Some form fields do not support autofill.',
    notes: 'Use a valid token from the HTML autocomplete list, such as email, tel, given-name or postal-code.',
    fix: (ctx) => setAttr(ctx.html, 'autocomplete', autocompleteToken(ctx.html)),
  },

  // ── Colour and visual ──
  'color-contrast': {
    title: (n) => `${plural(n, 'text element')} with low colour contrast`,
    impact: 'People with low vision or colour deficiencies, and anyone in bright light, struggle to read the text.',
    limitation: 'Some text does not have enough contrast against its background.',
    notes:
      'Darken or lighten the text colour until it reaches 4.5:1 (3:1 for large text). The suggested colour is the nearest one that passes on the reported background. Make the change in the stylesheet rule that sets the colour rather than inline.',
    fix: (ctx) => {
      const c = parseContrastSummary(ctx.failureSummary)
      if (!c) return null
      const next = fixForeground(c.fg, c.bg, c.expected + 0.05)
      if (!next) return null
      return mergeStyle(ctx.html, { color: `${next} /* was ${c.fg}, ${c.ratio}:1 on ${c.bg} */` })
    },
  },
  'link-in-text-block': {
    title: (n) => `${plural(n, 'link')} told apart from text by colour alone`,
    impact: 'People who cannot see the colour difference do not notice the link.',
    limitation: 'Some links inside paragraphs are shown only by colour.',
    notes: 'Underline links in body text, or give them a 3:1 contrast with the text around them plus a non-colour cue on hover and focus.',
    fix: (ctx) => mergeStyle(ctx.html, { 'text-decoration': 'underline' }),
  },
  'target-size': {
    title: (n) => `${plural(n, 'touch target')} smaller than 24 by 24 pixels`,
    impact: 'People with tremors or limited dexterity, and anyone on a phone, tap the wrong control.',
    limitation: 'Some links and buttons are too small or too close together to tap reliably.',
    notes: 'Make the target at least 24 by 24 CSS pixels, through padding or min-width and min-height, or leave enough space around it.',
    fix: (ctx) => mergeStyle(ctx.html, { display: 'inline-block', 'min-width': '24px', 'min-height': '24px' }),
  },
  'meta-viewport': {
    title: () => 'Zoom is disabled on mobile',
    impact: 'People with low vision cannot pinch to zoom on phones.',
    limitation: 'Pages blocked zooming on mobile devices.',
    notes: 'Remove user-scalable=no and maximum-scale from the viewport meta tag.',
    fix: (ctx) => setAttr(ctx.html, 'content', 'width=device-width, initial-scale=1'),
  },
  'meta-viewport-large': {
    title: () => 'Mobile zoom is limited',
    impact: 'People with low vision cannot zoom far enough on phones.',
    limitation: 'Pages limited how far mobile users could zoom.',
    notes: 'Remove maximum-scale, or set it to at least 5.',
    fix: (ctx) => setAttr(ctx.html, 'content', 'width=device-width, initial-scale=1'),
  },

  // ── Page structure ──
  'html-has-lang': {
    title: () => 'Page language is not set',
    impact: 'Screen readers guess the language and may read the page with the wrong pronunciation.',
    limitation: 'Pages did not declare their language, so screen readers could mispronounce the text.',
    notes: 'Add a lang attribute to the <html> element with the main language of the page.',
    fix: (ctx) => setAttr(ctx.html, 'lang', 'en'),
  },
  'html-lang-valid': {
    title: () => 'Page language code is not valid',
    impact: 'Screen readers cannot pick the right voice.',
    limitation: 'Pages declared a language code that does not exist.',
    notes: 'Use a valid BCP 47 code such as en, en-CA or fr-CA.',
    fix: (ctx) => setAttr(ctx.html, 'lang', '[valid code, for example en-CA]'),
  },
  'valid-lang': {
    title: (n) => `${plural(n, 'element')} with an invalid language code`,
    impact: 'Screen readers cannot switch voice for the passage.',
    limitation: 'Some passages in another language declare an invalid language code.',
    notes: 'Use a valid BCP 47 code on the lang attribute.',
    fix: (ctx) => setAttr(ctx.html, 'lang', '[valid code, for example fr]'),
  },
  'document-title': {
    title: () => 'Page has no title',
    impact: 'Screen reader users and anyone with many tabs open cannot tell which page this is.',
    limitation: 'Some pages have no title.',
    notes: 'Add a <title> in the <head> that names the page first and the site second.',
    fix: () => '<title>[Page name] | [Site name]</title>',
  },
  bypass: {
    title: () => 'No way to skip repeated navigation',
    impact: 'Keyboard users must tab through every menu link on every page before reaching the content.',
    limitation: 'Pages had no way to skip past the navigation.',
    notes: 'Add a "Skip to main content" link as the first focusable element, pointing at the main content, and make it visible on focus.',
    fix: () => '<a class="skip-link" href="#main">Skip to main content</a>\n...\n<main id="main" tabindex="-1">',
  },
  region: {
    title: (n) => `${plural(n, 'block')} of content outside landmarks`,
    impact: 'Screen reader users who move by landmarks skip this content.',
    limitation: 'Some content sits outside the page landmarks.',
    // No After code: the right landmark depends on where the block sits (a logo belongs in <header>, links in <nav>).
    notes:
      'Put all visible content inside landmarks: <header>, <nav>, <main> and <footer>. Usually one <main> around the page content, plus a <header> and <footer>, fixes most of these.',
  },
  'landmark-one-main': {
    title: () => 'Page has no main landmark',
    impact: 'Screen reader users cannot jump straight to the content.',
    limitation: 'Pages have no main content landmark.',
    notes: 'Wrap the main content of the page (not the header, navigation or footer) in one <main> element.',
    fix: () => '<main id="main">\n  [Page content, without header, navigation or footer]\n</main>',
  },
  'landmark-unique': {
    title: (n) => `${plural(n, 'landmark')} that cannot be told apart`,
    impact: 'Screen reader users hear two identical landmarks, for example two "navigation" regions.',
    limitation: 'Some page regions have the same name.',
    notes: 'Give each landmark of the same type a different aria-label, for example "Main" and "Footer".',
    fix: nameWithAriaLabel('[Unique name, for example Footer]'),
  },
  'heading-order': {
    title: (n) => `${plural(n, 'heading')} that skip a level`,
    impact: 'Screen reader users who browse by heading may think content is missing.',
    limitation: 'Some headings skip levels.',
    notes: 'Use heading levels in order (h2 after h1, h3 after h2). Change the level, not the look; style it with CSS if needed.',
    fix: (ctx) => {
      const level = Number(tagName(ctx.html).slice(1))
      return level > 2 ? renameTag(ctx.html, `h${level - 1}`) : null
    },
  },
  'page-has-heading-one': {
    title: () => 'Page has no level-one heading',
    impact: 'Screen reader users cannot find the page topic by heading.',
    limitation: 'Some pages have no main heading.',
    notes: 'Add one <h1> that names the page content, usually the visible page title.',
    fix: () => '<h1>[Page title]</h1>',
  },
  'empty-heading': {
    title: (n) => `${plural(n, 'empty heading')}`,
    impact: 'Screen reader users hear "heading" with no text.',
    limitation: 'Some headings are empty.',
    notes: 'Add text to the heading, or remove the heading element if it is only used for spacing.',
    fix: (ctx) => {
      const tag = tagName(ctx.html)
      const open = /^\s*<[^>]+>/.exec(ctx.html)?.[0]
      return tag && open ? `${open.trim()}[Heading text]</${tag}>` : null
    },
  },
  'p-as-heading': {
    title: (n) => `${plural(n, 'paragraph')} styled to look like a heading`,
    impact: 'Screen reader users cannot find the section by heading.',
    limitation: 'Some section titles are styled text rather than headings.',
    notes: 'Use a real heading element at the right level instead of bold paragraph text.',
    fix: (ctx) => renameTag(ctx.html, 'h2'),
  },
  list: {
    title: (n) => `${plural(n, 'list')} with invalid children`,
    impact: 'Screen readers announce the wrong number of items or skip some.',
    limitation: 'Some lists are not marked up correctly.',
    notes: 'A <ul> or <ol> may contain only <li>, <script> or <template> children. Wrap each other child in an <li>.',
  },
  listitem: {
    title: (n) => `${plural(n, 'list item')} outside a list`,
    impact: 'Screen readers do not announce the items as a list.',
    limitation: 'Some list items are not inside a list.',
    notes: 'Put <li> elements inside a <ul> or <ol>.',
    fix: (ctx) => `<ul>\n${indent(ctx.html)}\n</ul>`,
  },
  dlitem: {
    title: (n) => `${plural(n, 'definition term')} outside a definition list`,
    impact: 'Screen readers do not relate terms to their descriptions.',
    limitation: 'Some definition lists are not marked up correctly.',
    notes: 'Put <dt> and <dd> elements inside a <dl>.',
    fix: (ctx) => `<dl>\n${indent(ctx.html)}\n</dl>`,
  },
  'definition-list': {
    title: (n) => `${plural(n, 'definition list')} with invalid children`,
    impact: 'Screen readers do not relate terms to their descriptions.',
    limitation: 'Some definition lists are not marked up correctly.',
    notes: 'A <dl> may contain only <dt> and <dd> groups, optionally wrapped in <div>.',
  },
  'empty-table-header': {
    title: (n) => `${plural(n, 'empty table header')}`,
    impact: 'Screen reader users hear no header for the cells in that column or row.',
    limitation: 'Some table headers are empty.',
    notes: 'Put text in every <th>. If the header is an image, give it alt text; if the cell is not a header, make it a <td>.',
    fix: (ctx) => (/<img\b/i.test(ctx.html) ? ctx.html.replace(/<img\b/i, '<img alt="[Header text]"') : null),
  },
  'td-headers-attr': {
    title: (n) => `${plural(n, 'table cell')} pointing at missing headers`,
    impact: 'Screen readers read the wrong headers, or none, for the cell.',
    limitation: 'Some complex tables have broken header references.',
    notes: 'Every id in a headers attribute must belong to a <th> in the same table.',
  },
  'th-has-data-cells': {
    title: (n) => `${plural(n, 'table header')} with no data cells`,
    impact: 'Screen readers announce headers that describe nothing.',
    limitation: 'Some table headers describe no cells.',
    notes: 'Check the table structure. Remove empty columns or make the header a normal cell.',
  },
  'scrollable-region-focusable': {
    title: (n) => `${plural(n, 'scrolling area')} that keyboard users cannot reach`,
    impact: 'Keyboard users cannot scroll to read the hidden content.',
    limitation: 'Some scrolling areas cannot be scrolled with a keyboard.',
    notes: 'Make the scrolling container focusable with tabindex="0" and give it a role and name so screen readers announce it.',
    fix: (ctx) => setAttr(setAttr(setAttr(ctx.html, 'tabindex', '0'), 'role', 'region'), 'aria-label', '[What this area contains]'),
  },
  tabindex: {
    title: (n) => `${plural(n, 'element')} with a positive tabindex`,
    impact: 'Keyboard focus jumps around the page out of reading order.',
    limitation: 'Keyboard focus order on some pages does not follow the visual order.',
    notes: 'Use tabindex="0" (or remove it) and fix the order in the source instead.',
    fix: (ctx) => setAttr(ctx.html, 'tabindex', '0'),
  },
  'nested-interactive': {
    title: (n) => `${plural(n, 'control')} nested inside another control`,
    impact: 'Screen readers may not announce the inner control, and keyboard users may not reach it.',
    limitation: 'Some controls are nested inside other controls.',
    notes: 'Do not put links or buttons inside other links or buttons. Split them into separate elements side by side.',
  },
  'duplicate-id-aria': {
    title: (n) => `${plural(n, 'ID')} used by ARIA or labels that is not unique`,
    impact: 'Labels and descriptions point at the wrong element, so screen readers read the wrong text.',
    limitation: 'Some form labels and descriptions point at the wrong element.',
    notes: 'Make each id unique on the page, then update the label for, aria-labelledby or aria-describedby that points at it.',
    fix: (ctx) => {
      const id = getAttr(ctx.html, 'id')
      return id ? setAttr(ctx.html, 'id', `${id}-2`) : null
    },
  },
  'meta-refresh': {
    title: () => 'Page refreshes or redirects on a timer',
    impact: 'People who read slowly, and screen reader users, lose their place when the page reloads.',
    limitation: 'Some pages reload or redirect automatically.',
    notes: 'Remove the meta refresh. Redirect on the server, or let people choose when to refresh.',
    fix: () => '<!-- Removed <meta http-equiv="refresh">; redirect on the server instead -->',
  },

  // ── ARIA ──
  'aria-allowed-attr': {
    title: (n) => `${plural(n, 'element')} with an ARIA attribute its role does not allow`,
    impact: 'Screen readers may ignore the attribute or announce wrong state.',
    limitation: 'Some elements use ARIA attributes that do not apply to them.',
    notes: 'Remove the attribute, or change the role to one that supports it.',
    fix: (ctx) => {
      const attr = attrFromSummary(ctx.failureSummary)
      return attr ? removeAttr(ctx.html, attr) : null
    },
  },
  'aria-prohibited-attr': {
    title: (n) => `${plural(n, 'element')} with an ARIA attribute that is not allowed`,
    impact: 'Screen readers ignore the label, so the element has no name or the wrong one.',
    limitation: 'Some elements are labelled in a way screen readers ignore.',
    notes: 'aria-label is not allowed on elements without a suitable role (for example a plain <div> or <span>). Add a role, or move the text into visible content.',
    fix: (ctx) => {
      const attr = attrFromSummary(ctx.failureSummary)
      return attr ? removeAttr(ctx.html, attr) : null
    },
  },
  'aria-required-attr': {
    title: (n) => `${plural(n, 'element')} missing a required ARIA attribute`,
    impact: 'Screen readers cannot report the state or value of the control.',
    limitation: 'Some custom controls do not report their state.',
    notes: 'Add the attribute the role needs, and update it from script when the state changes.',
    fix: (ctx) => {
      const attr = attrFromSummary(ctx.failureSummary)
      return attr ? setAttr(ctx.html, attr, '[current value]') : null
    },
  },
  'aria-valid-attr': {
    title: (n) => `${plural(n, 'element')} with a misspelled or unknown ARIA attribute`,
    impact: 'Screen readers ignore the attribute.',
    limitation: 'Some elements use ARIA attributes that do not exist.',
    notes: 'Correct the spelling (for example aria-labelledby, with two l letters) or remove the attribute.',
    fix: (ctx) => {
      const attr = attrFromSummary(ctx.failureSummary)
      if (!attr) return null
      const fixes: Record<string, string> = { 'aria-labeledby': 'aria-labelledby', 'aria-role': 'role', 'aria-description-by': 'aria-describedby' }
      const value = getAttr(ctx.html, attr) ?? ''
      return fixes[attr] ? setAttr(removeAttr(ctx.html, attr), fixes[attr], value) : removeAttr(ctx.html, attr)
    },
  },
  'aria-valid-attr-value': {
    title: (n) => `${plural(n, 'element')} with an invalid ARIA attribute value`,
    impact: 'Screen readers ignore the value or announce wrong state.',
    limitation: 'Some elements use ARIA values that are not valid.',
    notes: 'Use an allowed value (true or false for states) and make sure id references point at elements that exist.',
  },
  'aria-roles': {
    title: (n) => `${plural(n, 'element')} with an invalid role`,
    impact: 'Screen readers ignore the role and announce the element as something else.',
    limitation: 'Some elements use roles that do not exist.',
    notes: 'Use a valid ARIA role, or remove the role and use the right HTML element.',
    fix: (ctx) => removeAttr(ctx.html, 'role'),
  },
  'aria-required-children': {
    title: (n) => `${plural(n, 'ARIA widget')} missing required child roles`,
    impact: 'Screen readers announce an empty or broken list, menu or tab set.',
    limitation: 'Some custom widgets are not built correctly for screen readers.',
    notes: 'Give the children the roles the parent needs, for example role="tab" inside role="tablist", or use native HTML.',
  },
  'aria-required-parent': {
    title: (n) => `${plural(n, 'ARIA item')} outside its required parent`,
    impact: 'Screen readers do not announce the item as part of a list, menu or tab set.',
    limitation: 'Some custom widgets are not built correctly for screen readers.',
    notes: 'Put the item inside an element with the right parent role, for example role="option" inside role="listbox".',
  },
  'aria-hidden-focus': {
    title: (n) => `${plural(n, 'hidden element')} that can still take keyboard focus`,
    impact: 'Keyboard users land on controls that screen readers say nothing about.',
    limitation: 'Some hidden content can still be reached with the keyboard.',
    notes: 'Remove focusable elements from hidden content with tabindex="-1" or the inert attribute, or stop hiding it.',
    fix: (ctx) => setAttr(ctx.html, 'inert', ''),
  },
  'aria-hidden-body': {
    title: () => 'Whole page hidden from screen readers',
    impact: 'Screen reader users get no content at all.',
    limitation: 'Pages were hidden from screen readers.',
    notes: 'Remove aria-hidden="true" from the <body>. It is often left behind by a modal script.',
    fix: (ctx) => removeAttr(ctx.html, 'aria-hidden'),
  },
  'presentation-role-conflict': {
    title: (n) => `${plural(n, 'element')} marked presentational but still exposed`,
    impact: 'Screen readers announce elements that were meant to be hidden.',
    limitation: 'Some decorative elements are still announced.',
    notes: 'Remove the focusable or global ARIA attributes, or remove role="none" / role="presentation".',
    fix: (ctx) => removeAttr(ctx.html, 'role'),
  },
}

export interface AppliedFix {
  /** After snippet with the suggested-fix marker, or '' when no template could produce one. */
  after: string
  notes: string
  template?: FixTemplate
}

/** Runs the template for a rule. Without a template, After stays empty and axe's own text is used. */
export function applyFixTemplate(ruleId: string, ctx: FixContext, fallback: { help: string; helpUrl: string }): AppliedFix {
  const template = FIX_TEMPLATES[ruleId]
  const reference = `Rule reference: ${fallback.helpUrl}`
  if (!template) {
    return { after: '', notes: `${fallback.help}. No fix template for this rule yet; follow the rule guidance. ${reference}` }
  }
  let snippet: string | null = null
  try {
    snippet = template.fix ? template.fix(ctx) : null
  } catch {
    snippet = null
  }
  const after = snippet && snippet !== ctx.html ? `${SUGGESTED_FIX_MARKER}\n${snippet}` : ''
  const lead = after ? 'Suggested fix, review before shipping. ' : ''
  return { after, notes: `${lead}${template.notes} ${reference}`, template }
}
