import type { Actor, HistoryEntry, Issue, Retest, RetestResult, Status } from '../types'

// Sample audit of a fictional WooCommerce store. Every barrier, date and code snippet is sample data.

function rt(nvda: RetestResult, vo: RetestResult, kb: RetestResult, date?: string, note?: Partial<Record<'nvda' | 'vo' | 'kb', string>>): Issue['retests'] {
  const mk = (result: RetestResult, n?: string): Retest => ({
    result,
    date: result === 'pass' || result === 'fail' ? date : undefined,
    note: n,
  })
  return {
    'nvda-firefox': mk(nvda, note?.nvda),
    'voiceover-safari': mk(vo, note?.vo),
    keyboard: mk(kb, note?.kb),
  }
}

function h(date: string, actor: Actor, status: Status | null, note: string): HistoryEntry {
  return { date, actor, status, note }
}

const logged = (date: string, note: string) => h(date, 'Audit lead', 'open', note)

export const SEED_ISSUES: Issue[] = [
  // ───────────────────────── Browse ─────────────────────────
  {
    id: 'HL-001',
    title: 'No skip link before the 23-link mega menu',
    sc: ['2.4.1'],
    journey: 'browse',
    page: 'All templates',
    siteWide: true,
    template: 'header.php (child theme override)',
    selector: 'body > #page',
    severity: 'moderate',
    status: 'fixed-retested',
    foundBy: ['keyboard'],
    whyItFails:
      "The child theme's header.php override dropped Storefront's skip links. The first focus stop on every page is the promo bar, then 23 mega-menu links, before the main content.",
    impact: 'Keyboard and switch users press Tab 24 times on every page before they reach the product grid or the checkout form.',
    limitation: 'Pages had no "Skip to content" link, so keyboard users had to tab through the full menu.',
    lang: 'html',
    before: `<body class="home page-template-default woocommerce-js">
<div id="page" class="hfeed site">
  <div class="hl-promo-bar">
    <a href="/shipping/">Free shipping on orders over $75 CAD</a>
  </div>
  <header id="masthead" class="site-header" role="banner">`,
    after: `<body class="home page-template-default woocommerce-js">
<a class="skip-link screen-reader-text" href="#site-navigation">Skip to navigation</a>
<a class="skip-link screen-reader-text" href="#content">Skip to content</a>
<div id="page" class="hfeed site">
  <div class="hl-promo-bar">
    <a href="/shipping/">Free shipping on orders over $75 CAD</a>
  </div>
  <header id="masthead" class="site-header" role="banner">`,
    remediation:
      'Restored the storefront_skip_links() output in the overridden header and kept Storefront\'s .screen-reader-text:focus styles, so the link appears top left on the first Tab. #content gets tabindex="-1" so focus lands inside the main area in Safari.',
    retests: rt('pass', 'pass', 'pass', '2026-11-06'),
    history: [
      logged('2026-10-07', 'Logged during the keyboard pass of the home page.'),
      h('2026-11-03', 'Remediation developer', 'in-remediation', 'Picked up in remediation sprint 1.'),
      h('2026-11-06', 'Audit lead', 'fixed-retested', 'Retested on home, category and product templates.'),
    ],
  },
  {
    id: 'HL-002',
    title: 'Page language not set on any template',
    sc: ['3.1.1'],
    journey: 'browse',
    page: 'All templates',
    siteWide: true,
    template: 'header.php (child theme override)',
    selector: 'html',
    severity: 'serious',
    status: 'fixed-retested',
    foundBy: ['axe', 'nvda'],
    whyItFails: 'The header override prints a bare <html> tag instead of calling language_attributes(), so no page has a lang attribute.',
    impact:
      'Screen readers guess the language. NVDA set to a French Canadian voice read the English product copy with French pronunciation, which made strap names and prices hard to follow.',
    limitation: 'Pages did not declare their language, so some screen readers used the wrong pronunciation.',
    lang: 'php',
    before: `<!doctype html>
<html>
<head>
<meta charset="<?php bloginfo( 'charset' ); ?>">
<meta name="viewport" content="width=device-width, initial-scale=1">`,
    after: `<!doctype html>
<html <?php language_attributes(); ?>>
<head>
<meta charset="<?php bloginfo( 'charset' ); ?>">
<meta name="viewport" content="width=device-width, initial-scale=1">`,
    remediation:
      'language_attributes() prints lang="en-CA" from the site locale. The French strap-care page gets lang="fr-CA" from its own locale, which we checked against 3.1.2 at the same time.',
    retests: rt('pass', 'pass', 'na', '2026-11-05'),
    history: [
      logged('2026-10-06', 'Flagged by axe (html-has-lang) and confirmed with NVDA.'),
      h('2026-11-03', 'Remediation developer', 'in-remediation', 'One-line fix, bundled with HL-001.'),
      h('2026-11-05', 'Audit lead', 'fixed-retested', 'Verified on 14 templates.'),
    ],
  },
  {
    id: 'HL-003',
    title: 'Focus outline removed on links and buttons',
    sc: ['2.4.7'],
    journey: 'browse',
    page: 'All templates',
    siteWide: true,
    template: 'style.css (child theme)',
    selector: 'a:focus, button:focus',
    severity: 'serious',
    status: 'fixed-retested',
    foundBy: ['keyboard'],
    whyItFails: 'A reset rule sets outline: none on links and buttons and adds no replacement, so keyboard focus is invisible across the store.',
    impact: 'Keyboard users cannot see which link or button is active, so they cannot shop without a mouse.',
    limitation: 'Keyboard focus was not visible on links and buttons.',
    lang: 'css',
    before: `a:focus,
button:focus,
input[type="submit"]:focus {
  outline: none;
}`,
    after: `a:focus-visible,
button:focus-visible,
input:focus-visible,
select:focus-visible,
[tabindex]:focus-visible {
  outline: 3px solid #1d3557;
  outline-offset: 2px;
  box-shadow: 0 0 0 5px #ffffff;
}`,
    remediation:
      'Two-tone indicator: a navy outline with a white halo stays visible on the cream background and on dark product photos. :focus-visible keeps rings off mouse clicks, which the client asked for.',
    retests: rt('na', 'na', 'pass', '2026-11-07'),
    history: [
      logged('2026-10-07', 'Logged during the keyboard pass.'),
      h('2026-11-04', 'Remediation developer', 'in-remediation', 'Focus style agreed with the client designer.'),
      h('2026-11-07', 'Audit lead', 'fixed-retested', 'Checked on cream, white and photo backgrounds.'),
    ],
  },
  {
    id: 'HL-004',
    title: 'Heading levels skip from h1 to h5 in the product grid',
    sc: ['1.3.1'],
    journey: 'browse',
    page: '/product-category/leather-straps/',
    siteWide: false,
    template: 'woocommerce/content-product.php (override)',
    selector: 'ul.products li.product h5',
    severity: 'moderate',
    status: 'in-remediation',
    foundBy: ['nvda', 'axe'],
    whyItFails:
      'Product names in the category grid are <h5> under the <h1> page title, and the sidebar filter titles are <h2> styled as small labels. The heading outline does not match the visual structure.',
    impact:
      'Screen reader users who jump by heading to scan 48 straps land in the filter sidebar first, then hear "heading level 5" for every product, which suggests they are deep inside a sub-section.',
    limitation: 'Headings on category pages are out of order, which makes it harder to skim products with a screen reader.',
    lang: 'html',
    before: `<h1 class="woocommerce-products-header__title page-title">Leather straps</h1>
<aside class="widget-area">
  <h2 class="widget-title">Lug width</h2>
</aside>
<ul class="products columns-4">
  <li class="product type-product">
    <a href="/product/horween-chromexcel-20mm/" class="woocommerce-LoopProduct-link">
      <img src="chromexcel-tan-300x300.jpg" alt="">
      <h5 class="woocommerce-loop-product__title">Horween Chromexcel, Tan, 20 mm</h5>`,
    after: `<h1 class="woocommerce-products-header__title page-title">Leather straps</h1>
<aside class="widget-area" aria-labelledby="filters-heading">
  <h2 id="filters-heading" class="screen-reader-text">Filter straps</h2>
  <h3 class="widget-title">Lug width</h3>
</aside>
<ul class="products columns-4">
  <li class="product type-product">
    <a href="/product/horween-chromexcel-20mm/" class="woocommerce-LoopProduct-link">
      <img src="chromexcel-tan-300x300.jpg" alt="">
      <h2 class="woocommerce-loop-product__title">Horween Chromexcel, Tan, 20 mm</h2>`,
    remediation:
      'Reverting the override of woocommerce_template_loop_product_title so it outputs h2 again (the WooCommerce default). Widget titles move to h3 under a hidden "Filter straps" h2. Visual sizes stay the same through the existing class styles. Waiting on the client to confirm the blog sidebar, which shares the widget markup.',
    retests: rt('not-run', 'not-run', 'na'),
    history: [
      logged('2026-10-09', 'Found with the NVDA headings list (Insert+F7). axe also reports heading-order.'),
      h('2026-11-12', 'Remediation developer', 'in-remediation', 'Template change in review.'),
    ],
  },
  {
    id: 'HL-005',
    title: 'Sticky header covers the focused product card',
    sc: ['2.4.11'],
    journey: 'browse',
    page: '/shop/',
    siteWide: false,
    template: 'assets/js/sticky-header.js',
    selector: '.site-header.is-sticky',
    severity: 'serious',
    status: 'in-remediation',
    foundBy: ['keyboard'],
    whyItFails:
      'After scrolling, the header becomes position: fixed and 132 px tall. Shift+Tab back through the grid scrolls the focused card to the top of the viewport, where the header hides it completely.',
    impact: 'Sighted keyboard users lose their place: the focused product is under the header, so they cannot see which strap they are about to open.',
    limitation: 'On the shop page, the sticky header can hide the item that has keyboard focus.',
    lang: 'css',
    before: `.site-header.is-sticky {
  position: fixed;
  top: 0;
  width: 100%;
  z-index: 999;
}`,
    after: `:root { --hl-header-h: 132px; }

html {
  scroll-padding-top: calc(var(--hl-header-h) + 16px);
}

.site-header.is-sticky {
  position: fixed;
  top: 0;
  width: 100%;
  z-index: 999;
}

@media (max-width: 767px), (max-height: 500px) {
  .site-header.is-sticky { position: static; }
}`,
    remediation:
      'scroll-padding-top keeps focused elements clear of the header. On small or zoomed viewports the header stops sticking, which also helps the reflow barrier (HL-011). sticky-header.js now updates --hl-header-h on resize.',
    retests: rt('na', 'na', 'fail', '2026-11-19', { kb: 'Mini-cart flyout still overlaps focus at 1280 px. Header height is measured before the cart icon loads.' }),
    history: [
      logged('2026-10-08', 'Shift+Tab through /shop/ at 1440 px.'),
      h('2026-11-10', 'Remediation developer', 'in-remediation', 'scroll-padding approach agreed.'),
      h('2026-11-19', 'Audit lead', null, 'Retest failed with keyboard only: the mini-cart flyout still overlaps.'),
    ],
  },
  {
    id: 'HL-006',
    title: 'Home hero carousel rotates with no pause control',
    sc: ['2.2.2'],
    journey: 'browse',
    page: '/',
    siteWide: false,
    template: 'template-parts/home-hero.php (Slick slider)',
    selector: '.hl-hero.slick-slider',
    severity: 'serious',
    status: 'open',
    foundBy: ['inspection', 'keyboard'],
    whyItFails:
      'The hero rotates four slides every 5 seconds and loops forever. There is no pause, stop or hide control, and rotation continues while a slide link has keyboard focus.',
    impact:
      'People with attention or reading disabilities cannot finish the offer before it changes. Screen magnifier users see the area they zoomed into replaced every few seconds.',
    limitation: 'The home page slideshow moves automatically and cannot be paused.',
    lang: 'html',
    before: `<div class="hl-hero" data-slick='{"autoplay": true, "autoplaySpeed": 5000, "pauseOnFocus": false, "arrows": false}'>
  <div class="hl-hero__slide">
    <img src="hero-rubber-fkm.jpg" alt="FKM rubber straps in six colours">
    <a href="/product-category/rubber-straps/" class="button">Shop rubber</a>
  </div>
</div>`,
    after: `<section class="hl-hero" aria-roledescription="carousel" aria-label="Featured collections">
  <button type="button" class="hl-hero__toggle" aria-pressed="false">Pause slideshow</button>
  <div class="hl-hero__track" data-slick='{"autoplay": true, "autoplaySpeed": 7000, "pauseOnFocus": true, "pauseOnHover": true, "arrows": true}'>
    <div class="hl-hero__slide" role="group" aria-roledescription="slide" aria-label="1 of 4">
      <img src="hero-rubber-fkm.jpg" alt="FKM rubber straps in six colours">
      <a href="/product-category/rubber-straps/" class="button">Shop rubber</a>
    </div>
  </div>
</section>`,
    remediation:
      'Plan: a visible Pause button before the slides, pause on hover and focus, arrows turned on, and no autoplay when prefers-reduced-motion is set. The client asked whether autoplay can simply be removed. That is the simplest fix and our recommendation.',
    retests: rt('not-run', 'not-run', 'not-run'),
    history: [logged('2026-10-07', 'Timed at 5 s per slide; no control found with keyboard or pointer.')],
  },
  {
    id: 'HL-007',
    title: 'Decorative dividers announced as "halcyon-leaf-divider"',
    sc: ['1.1.1'],
    journey: 'browse',
    page: '/',
    siteWide: false,
    template: 'template-parts/section-divider.php',
    selector: 'img.hl-divider',
    severity: 'minor',
    status: 'fixed-retested',
    foundBy: ['nvda'],
    whyItFails:
      'An image SEO plugin fills empty alt attributes with the file name, so purely decorative leaf dividers carry alt="halcyon-leaf-divider". Scanners pass them because an alt exists.',
    impact: 'NVDA reads "graphic, halcyon leaf divider" five times on the home page, which is noise between real content.',
    limitation: 'Decorative images were announced by screen readers.',
    lang: 'html',
    before: `<img src="/wp-content/themes/halcyon/img/leaf-divider@2x.svg"
     class="hl-divider" width="240" height="24"
     alt="halcyon-leaf-divider">`,
    after: `<img src="/wp-content/themes/halcyon/img/leaf-divider@2x.svg"
     class="hl-divider" width="240" height="24"
     alt="">`,
    remediation: 'Turned off "auto alt from file name" in the SEO plugin and hard-coded alt="" in the template so the dividers stay decorative.',
    retests: rt('pass', 'pass', 'na', '2026-11-05'),
    history: [
      logged('2026-10-07', 'Heard during the NVDA read-through of the home page.'),
      h('2026-11-04', 'Remediation developer', 'in-remediation', 'Plugin setting changed on staging.'),
      h('2026-11-05', 'Audit lead', 'fixed-retested', 'No longer announced in NVDA or VoiceOver.'),
    ],
  },
  {
    id: 'HL-008',
    title: 'Sale banner is an image of text with empty alt',
    sc: ['1.1.1', '1.4.5'],
    journey: 'browse',
    page: '/product-category/leather-straps/',
    siteWide: false,
    template: 'Category description (block editor)',
    selector: '.term-description img',
    severity: 'serious',
    status: 'open',
    foundBy: ['voiceover'],
    whyItFails:
      'The category banner is a JPEG reading "Gift season: 20% off all leather straps until 24 December". It has alt="", so the offer exists only as pixels.',
    impact: 'Blind shoppers never hear about the discount or its end date, and low-vision users who enlarge text or change colours cannot adapt the offer text.',
    limitation: 'A promotional banner on the leather straps page is an image of text with no text alternative.',
    lang: 'html',
    before: `<div class="term-description">
  <figure class="wp-block-image size-full">
    <img src="/wp-content/uploads/2026/11/gift-season-banner.jpg" alt="" width="1600" height="420">
  </figure>
</div>`,
    after: `<div class="term-description">
  <section class="hl-promo-banner" style="--bg: url(/wp-content/uploads/2026/11/gift-season-bg.jpg)">
    <h2 class="hl-promo-banner__title">Gift season</h2>
    <p>20% off all leather straps until 24 December.</p>
  </section>
</div>`,
    remediation:
      'Recommended live text over the background photo, which also fixes 1.4.5. If marketing must keep image banners, the alt text has to carry the full offer and dates; we are adding that rule to the content guide in step 4 training.',
    retests: rt('not-run', 'not-run', 'na'),
    history: [logged('2026-10-09', 'VoiceOver skips the banner entirely.')],
  },
  {
    id: 'HL-009',
    title: 'Colour filter links have no text',
    sc: ['2.4.4', '4.1.2'],
    journey: 'browse',
    page: '/product-category/leather-straps/',
    siteWide: false,
    template: 'Layered nav widget (swatches add-on)',
    selector: '.wc-layered-nav-term a.swatch',
    severity: 'serious',
    status: 'fixed-retested',
    foundBy: ['axe', 'nvda'],
    whyItFails: 'Each colour under "Filter by colour" is a link containing only an empty span with a background colour. The links have no text and no aria-label.',
    impact: 'Screen reader users hear "link" 11 times with no colour names and cannot filter by colour at all.',
    limitation: 'Colour filters had no names for screen readers.',
    lang: 'html',
    before: `<ul class="woocommerce-widget-layered-nav-list">
  <li class="wc-layered-nav-term">
    <a rel="nofollow" href="?filter_colour=cognac" class="swatch">
      <span class="swatch-color" style="background:#9a4f24"></span>
    </a>
    <span class="count">(14)</span>
  </li>`,
    after: `<ul class="woocommerce-widget-layered-nav-list">
  <li class="wc-layered-nav-term">
    <a rel="nofollow" href="?filter_colour=cognac" class="swatch">
      <span class="swatch-color" style="background:#9a4f24" aria-hidden="true"></span>
      <span class="swatch-label">Cognac</span>
    </a>
    <span class="count">(14 straps)</span>
  </li>`,
    remediation: 'Colour names are now visible next to each swatch, which also helps colour-blind shoppers. The count reads "14 straps" instead of a bare number in brackets.',
    retests: rt('pass', 'pass', 'pass', '2026-11-11'),
    history: [
      logged('2026-10-06', 'axe link-name; confirmed in the NVDA links list.'),
      h('2026-11-09', 'Remediation developer', 'in-remediation', 'Widget template overridden.'),
      h('2026-11-11', 'Audit lead', 'fixed-retested', 'All 11 colours announced by name.'),
    ],
  },
  {
    id: 'HL-010',
    title: 'Price filter works only by dragging the slider',
    sc: ['2.5.7'],
    journey: 'browse',
    page: '/shop/',
    siteWide: false,
    template: 'WooCommerce price filter widget',
    selector: '.price_slider_wrapper',
    severity: 'moderate',
    status: 'in-remediation',
    foundBy: ['inspection'],
    whyItFails:
      "The child theme hides WooCommerce's min and max price inputs, leaving only the jQuery UI slider. With a mouse or touch, the only way to set a range is to drag the handles. Arrow keys work, so this is a pointer-only gap.",
    impact: 'People with tremors, or who use a head pointer or voice control, cannot set a price range by pointing and clicking.',
    limitation: 'The price filter on the shop page needs a dragging motion when used with a mouse or touch screen.',
    lang: 'css',
    before: `.price_slider_amount input#min_price,
.price_slider_amount input#max_price {
  display: none !important;
}`,
    after: `.price_slider_amount input#min_price,
.price_slider_amount input#max_price {
  display: inline-block;
  width: 6.5em;
  min-height: 44px;
}

.price_slider_amount label {
  display: block;
  font-weight: 600;
}`,
    remediation: 'Showing the existing number inputs gives a click-and-type alternative. Visible "Min price" and "Max price" labels are added in the price-filter.php widget override.',
    retests: rt('not-run', 'not-run', 'pass', '2026-11-20'),
    history: [
      logged('2026-10-08', 'Pointer review of the shop sidebar.'),
      h('2026-11-17', 'Remediation developer', 'in-remediation', 'Inputs restored on staging; labels pending.'),
    ],
  },
  {
    id: 'HL-011',
    title: 'Header forces sideways scrolling at 320 px',
    sc: ['1.4.10'],
    journey: 'browse',
    page: 'All templates',
    siteWide: true,
    template: 'style.css (child theme)',
    selector: '.site-header .col-full',
    severity: 'serious',
    status: 'open',
    foundBy: ['zoom'],
    whyItFails: 'The header container has min-width: 1024px. At 320 CSS px (1280 px wide at 400% zoom) every page scrolls sideways and the search field and cart link sit off-screen.',
    impact: 'Low-vision shoppers who zoom to 400% scroll left and right on every line and may not find the cart at all.',
    limitation: 'At high zoom levels, pages scroll sideways and the cart link can be off-screen.',
    lang: 'css',
    before: `.site-header .col-full {
  min-width: 1024px;
  display: flex;
  justify-content: space-between;
}

.hl-mega-menu { width: 1024px; }`,
    after: `.site-header .col-full {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  justify-content: space-between;
}

.hl-mega-menu { width: min(1024px, 100%); }

@media (max-width: 767px) {
  .hl-mega-menu { position: static; columns: 1; }
}`,
    remediation: "Scheduled with HL-005, since both touch the header. Storefront's handheld menu already exists below 768 px; the override had disabled it.",
    retests: rt('not-run', 'not-run', 'not-run'),
    history: [logged('2026-10-10', 'Chrome at 1280 px and 400% zoom; also at 320 px viewport.')],
  },

  // ───────────────────────── Product page ─────────────────────────
  {
    id: 'HL-012',
    title: 'Colour swatches are unnamed buttons',
    sc: ['4.1.2'],
    journey: 'product',
    page: '/product/horween-chromexcel-20mm/',
    siteWide: false,
    template: 'Variation swatches plugin',
    selector: '.variable-items-wrapper li.color-variable-item',
    severity: 'blocker',
    status: 'fixed-retested',
    foundBy: ['axe', 'nvda'],
    whyItFails:
      'Colour swatches are <li role="button"> elements whose only content is a coloured span. They have no accessible name, and the selected state is shown only by a border.',
    impact: 'A screen reader user hears "button, button, button" and cannot choose a colour. Colour is required, so they cannot add the strap to the cart.',
    limitation: 'Strap colour options had no names for screen readers.',
    lang: 'html',
    before: `<ul class="variable-items-wrapper color-variable-wrapper" data-attribute_name="attribute_pa_colour">
  <li class="variable-item color-variable-item selected" data-value="tan" role="button" tabindex="0">
    <span class="variable-item-span" style="background-color:#b5763c"></span>
  </li>
  <li class="variable-item color-variable-item" data-value="oxblood" role="button" tabindex="0">
    <span class="variable-item-span" style="background-color:#5c1a1b"></span>
  </li>
</ul>`,
    after: `<fieldset class="hl-swatches">
  <legend>Colour: <span class="hl-swatches__current">Tan</span></legend>
  <label class="hl-swatch">
    <input type="radio" name="attribute_pa_colour" value="tan" checked>
    <span class="hl-swatch__fill" style="--swatch:#b5763c" aria-hidden="true"></span>
    <span class="screen-reader-text">Tan</span>
  </label>
  <label class="hl-swatch">
    <input type="radio" name="attribute_pa_colour" value="oxblood">
    <span class="hl-swatch__fill" style="--swatch:#5c1a1b" aria-hidden="true"></span>
    <span class="screen-reader-text">Oxblood</span>
  </label>
</fieldset>`,
    remediation:
      "Replaced the plugin's swatch markup with a native radio group through its template filter, so arrow keys, checked state and the group name come for free. The hidden select that WooCommerce reads stays in sync through the existing variation script.",
    retests: rt('pass', 'pass', 'pass', '2026-11-13'),
    history: [
      logged('2026-10-13', 'axe button-name on 8 swatches; NVDA cannot pick a colour.'),
      h('2026-11-03', 'Remediation developer', 'in-remediation', 'Top of the product-page queue.'),
      h('2026-11-13', 'Audit lead', 'fixed-retested', 'Completed purchase flow with NVDA and VoiceOver.'),
    ],
  },
  {
    id: 'HL-013',
    title: 'Swatch and lug-width targets smaller than 24 px',
    sc: ['2.5.8'],
    journey: 'product',
    page: '/product/horween-chromexcel-20mm/',
    siteWide: false,
    template: 'style.css (child theme)',
    selector: '.hl-swatch, .hl-option',
    severity: 'moderate',
    status: 'in-remediation',
    foundBy: ['inspection'],
    whyItFails: 'Swatches are 18 by 18 CSS px with 4 px gaps, so neither size nor spacing meets the 24 px minimum. The lug-width options beside them are 22 px tall.',
    impact: 'Shoppers with tremor or limited dexterity tap the wrong colour, often without noticing until the strap arrives.',
    limitation: 'Colour and size options on product pages are small and close together.',
    lang: 'css',
    before: `.hl-swatch {
  width: 18px;
  height: 18px;
  margin-right: 4px;
}`,
    after: `.hl-swatch {
  position: relative;
  width: 32px;
  height: 32px;
  margin: 0 6px 6px 0;
}

.hl-swatch input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}`,
    remediation: 'Swatches are now 32 px. Lug-width options still render at 22 px on mobile because a plugin stylesheet loads after the theme; moving our rule into the plugin override.',
    retests: rt('na', 'na', 'not-run'),
    history: [
      logged('2026-10-13', 'Measured in DevTools at 375 px and 1440 px.'),
      h('2026-11-14', 'Remediation developer', 'in-remediation', 'Swatches done; lug-width options pending.'),
    ],
  },
  {
    id: 'HL-014',
    title: 'Size guide popup traps keyboard focus',
    sc: ['2.1.2'],
    journey: 'product',
    page: '/product/horween-chromexcel-20mm/',
    siteWide: false,
    template: 'Popup builder: "Size guide" popup #4412',
    selector: '#pum-4412',
    severity: 'blocker',
    status: 'in-remediation',
    foundBy: ['keyboard', 'nvda'],
    whyItFails:
      'Opening "Strap size guide" moves focus into the popup, but the close control is a <span> that cannot take focus and Escape is turned off. Tab cycles through the measuring table forever.',
    impact: 'Keyboard users are stuck in the size guide. The only way out is to reload the page, which loses the chosen colour and width.',
    limitation: 'The strap size guide on product pages cannot be closed with a keyboard.',
    lang: 'html',
    before: `<div id="pum-4412" class="pum pum-overlay" data-popmake='{"close_on_esc": false}'>
  <div class="pum-container popmake">
    <div class="pum-title">Strap size guide</div>
    <div class="pum-content"><!-- measuring table --></div>
    <span class="pum-close popmake-close">&times;</span>
  </div>
</div>`,
    after: `<dialog id="hl-size-guide" class="hl-dialog" aria-labelledby="hl-size-guide-title">
  <h2 id="hl-size-guide-title">Strap size guide</h2>
  <div class="hl-dialog__body"><!-- measuring table --></div>
  <button type="button" class="hl-dialog__close" autofocus>
    Close<span class="screen-reader-text"> size guide</span>
  </button>
</dialog>
<script>
  sizeGuideButton.addEventListener('click', () => dialog.showModal());
  dialog.addEventListener('close', () => sizeGuideButton.focus());
</script>`,
    remediation:
      'Moved the size guide into a native <dialog> opened with showModal(). Escape closes it, the close control is a real button, and focus returns to "Strap size guide". VoiceOver on iOS 18 still reaches the page behind with swipe; testing inert on #page.',
    retests: rt('pass', 'fail', 'pass', '2026-11-21', { vo: 'Swipe right past the last cell reaches the page behind the dialog.' }),
    history: [
      logged('2026-10-14', 'Trapped after opening the size guide; only reload escapes.'),
      h('2026-11-05', 'Remediation developer', 'in-remediation', 'Rebuilding as a native dialog.'),
      h('2026-11-21', 'Audit lead', null, 'Keyboard and NVDA pass. VoiceOver on iOS fails, see retest note.'),
    ],
  },
  {
    id: 'HL-015',
    title: 'Image zoom needs hover, pinch or drag',
    sc: ['2.5.7'],
    journey: 'product',
    page: '/product/horween-chromexcel-20mm/',
    siteWide: false,
    template: 'single-product/product-image.php (zoom and lightbox scripts)',
    selector: '.woocommerce-product-gallery__image',
    severity: 'moderate',
    status: 'open',
    foundBy: ['inspection', 'talkback'],
    whyItFails: 'Zooming into the stitching works only by hovering, and in the full-screen gallery only by pinching or dragging to pan. There are no zoom or pan buttons.',
    impact: 'People who use a single pointer, voice control or a switch cannot inspect the stitching and buckle close up, which is the main reason shoppers zoom.',
    limitation: 'Zooming product photos needs a hover, pinch or drag gesture.',
    lang: 'html',
    before: `<div class="woocommerce-product-gallery__image" data-thumb="chromexcel-tan-100x100.jpg">
  <a href="chromexcel-tan-2048.jpg">
    <img src="chromexcel-tan-600x600.jpg" alt="Tan Chromexcel strap, front" class="wp-post-image">
  </a>
</div>`,
    after: `<div class="woocommerce-product-gallery__image" data-thumb="chromexcel-tan-100x100.jpg">
  <a href="chromexcel-tan-2048.jpg">
    <img src="chromexcel-tan-600x600.jpg" alt="Tan Chromexcel strap, front" class="wp-post-image">
  </a>
  <div class="hl-zoom-controls" role="group" aria-label="Image zoom">
    <button type="button" data-zoom="in">Zoom in</button>
    <button type="button" data-zoom="out">Zoom out</button>
    <button type="button" data-zoom="reset">Reset zoom</button>
  </div>
</div>`,
    remediation: 'Plan: zoom buttons that step through 1x, 2x and 3x, plus arrow buttons to pan in the full-screen view. Scheduled after checkout work, as agreed in step 2.',
    retests: rt('not-run', 'not-run', 'not-run'),
    history: [logged('2026-10-14', 'TalkBack on Android 15: pan needs two-finger drag.')],
  },
  {
    id: 'HL-016',
    title: 'Gallery thumbnails use camera file names as alt',
    sc: ['1.1.1'],
    journey: 'product',
    page: '/product/horween-chromexcel-20mm/',
    siteWide: false,
    template: 'Media library',
    selector: '.flex-control-thumbs img',
    severity: 'moderate',
    status: 'fixed-retested',
    foundBy: ['wave', 'nvda'],
    whyItFails: 'Gallery thumbnails use the camera file name as alt text, such as alt="IMG_4471-scaled". WAVE flags it as suspicious alt text.',
    impact: 'Screen reader users hear "IMG 4471 scaled" for each of 6 photos and never learn what the back, keeper or buckle look like.',
    limitation: 'Product photos had meaningless text alternatives.',
    lang: 'html',
    before: `<ol class="flex-control-nav flex-control-thumbs">
  <li><img src="IMG_4471-scaled-100x100.jpg" alt="IMG_4471-scaled" class="flex-active"></li>
  <li><img src="IMG_4472-scaled-100x100.jpg" alt="IMG_4472-scaled"></li>
  <li><img src="IMG_4480-scaled-100x100.jpg" alt="IMG_4480-scaled"></li>
</ol>`,
    after: `<ol class="flex-control-nav flex-control-thumbs">
  <li><img src="IMG_4471-scaled-100x100.jpg" alt="Front, tan leather with cream stitching" class="flex-active"></li>
  <li><img src="IMG_4472-scaled-100x100.jpg" alt="Back, unlined flesh side"></li>
  <li><img src="IMG_4480-scaled-100x100.jpg" alt="Brushed steel tang buckle, 18 mm"></li>
</ol>`,
    remediation: "Rewrote alt text for 212 product images in the media library with the client's product team, and added an alt text step to their product upload checklist.",
    retests: rt('pass', 'pass', 'na', '2026-11-18'),
    history: [
      logged('2026-10-13', 'WAVE suspicious alt text; NVDA reads file names.'),
      h('2026-11-06', 'Client store manager', 'in-remediation', 'Product team writing alt text in batches.'),
      h('2026-11-18', 'Audit lead', 'fixed-retested', 'Spot-checked 40 products.'),
    ],
  },
  {
    id: 'HL-017',
    title: 'Sold-out lug widths shown only in light grey',
    sc: ['1.4.1'],
    journey: 'product',
    page: '/product/horween-chromexcel-20mm/',
    siteWide: false,
    template: 'Variation swatches plugin (disabled style)',
    selector: '.variable-item.disabled',
    severity: 'serious',
    status: 'open',
    foundBy: ['voiceover', 'inspection'],
    whyItFails:
      'Lug widths that are sold out are shown in light grey and can still be selected. Colour is the only signal; screen readers announce them like any other option, and Add to cart then fails silently.',
    impact: 'Colour-blind and screen reader users pick a width that cannot be bought, then cannot tell why nothing reaches the cart.',
    limitation: 'Sold-out strap sizes are shown only by a lighter colour.',
    lang: 'html',
    before: `<li class="variable-item button-variable-item disabled" data-value="22mm" role="button" tabindex="0">
  <span class="variable-item-span">22 mm</span>
</li>`,
    after: `<label class="hl-option is-unavailable">
  <input type="radio" name="attribute_pa_lug-width" value="22mm" aria-describedby="hl-22mm-stock">
  <span>22 mm</span>
  <span id="hl-22mm-stock" class="hl-option__stock">Sold out</span>
</label>`,
    remediation: 'Keep the option selectable so shoppers can join the back-in-stock list, but say "Sold out" in text and add a strike-through, not just grey.',
    retests: rt('not-run', 'not-run', 'na'),
    history: [logged('2026-10-15', 'VoiceOver reads 22 mm as available.')],
  },
  {
    id: 'HL-018',
    title: '"Added to cart" message is not announced',
    sc: ['4.1.3'],
    journey: 'product',
    page: '/product/horween-chromexcel-20mm/',
    siteWide: false,
    template: 'assets/js/ajax-add-to-cart.js',
    selector: '.hl-added-toast',
    severity: 'serious',
    status: 'in-remediation',
    foundBy: ['nvda', 'voiceover'],
    whyItFails: 'After Add to cart, a toast says "Added to your cart" and fades after 3 seconds. It is not a live region and focus stays on the button.',
    impact: 'Screen reader users get no confirmation and often press Add to cart again, ending up with two or three straps in the cart.',
    limitation: 'Screen readers do not announce when a strap is added to the cart.',
    lang: 'js',
    before: `<div class="hl-added-toast" style="display:none">
  <p>Added to your cart. <a href="/cart/">View cart</a></p>
</div>
<script>
  $toast.text( msg ).fadeIn().delay( 3000 ).fadeOut();
</script>`,
    after: `<div class="hl-added-toast" role="status"></div>
<script>
  // The status region is in the page from the start; only its content changes.
  $toast.html( 'Added ' + productName + ' to your cart. <a href="/cart/">View cart (' + count + ')</a>' );
  // No auto-dismiss: the message stays until the next action.
</script>`,
    remediation:
      'role="status" container is rendered on page load and only its content changes, so NVDA and VoiceOver pick it up. Removed the 3-second fade, which was also too fast for slow readers. Waiting on the VoiceOver retest.',
    retests: rt('pass', 'not-run', 'pass', '2026-11-20'),
    history: [
      logged('2026-10-14', 'NVDA silent after Add to cart; cart count went to 3.'),
      h('2026-11-17', 'Remediation developer', 'in-remediation', 'Status region added.'),
      h('2026-11-20', 'Audit lead', null, 'NVDA and keyboard pass. VoiceOver retest booked.'),
    ],
  },
  {
    id: 'HL-019',
    title: 'Sale and original prices fail text contrast',
    sc: ['1.4.3'],
    journey: 'product',
    page: '/product/horween-chromexcel-20mm/',
    siteWide: false,
    template: 'style.css (child theme)',
    selector: '.price ins .amount, .price del',
    severity: 'serious',
    status: 'fixed-retested',
    foundBy: ['axe', 'lighthouse'],
    whyItFails: 'Sale prices use #e8836b on white (2.7:1) and the struck-through original price uses #b5b5b5 (2.0:1). Text this size needs 4.5:1.',
    impact: 'Low-vision shoppers, and anyone in bright light, cannot read the price they will pay.',
    limitation: 'Sale prices had low contrast.',
    lang: 'css',
    before: `.price ins .amount { color: #e8836b; }
.price del,
.price del .amount { color: #b5b5b5; }`,
    after: `.price ins .amount { color: #a63d22; }   /* 6.3:1 on #ffffff */
.price del,
.price del .amount { color: #595959; }   /* 7.0:1 on #ffffff */`,
    remediation: 'Darkened both colours within the brand terracotta range; the client designer approved #a63d22.',
    retests: rt('na', 'na', 'na', '2026-11-08'),
    history: [
      logged('2026-10-13', 'axe color-contrast, also in Lighthouse.'),
      h('2026-11-06', 'Remediation developer', 'in-remediation', 'New colours proposed.'),
      h('2026-11-08', 'Audit lead', 'fixed-retested', 'Rescanned with axe: 0 contrast failures on product templates.'),
    ],
  },

  // ───────────────────────── Cart ─────────────────────────
  {
    id: 'HL-020',
    title: 'Quantity stepper buttons have no names',
    sc: ['4.1.2'],
    journey: 'cart',
    page: '/cart/',
    siteWide: false,
    template: 'woocommerce/global/quantity-input.php (override)',
    selector: '.quantity .qty-btn',
    severity: 'serious',
    status: 'fixed-retested',
    foundBy: ['axe', 'voiceover'],
    whyItFails: 'The plus and minus buttons beside each quantity field contain only icon-font glyphs with no text, so they have no accessible name.',
    impact: 'VoiceOver says "button" twice per line item. Shoppers cannot tell which one adds and which removes, or which strap it applies to.',
    limitation: 'Quantity buttons in the cart had no names for screen readers.',
    lang: 'html',
    before: `<div class="quantity">
  <button type="button" class="qty-btn minus"><i class="fa fa-minus"></i></button>
  <label class="screen-reader-text" for="quantity_6721">Quantity</label>
  <input type="number" id="quantity_6721" class="input-text qty text" name="cart[8f14e45f][qty]" value="1" min="0">
  <button type="button" class="qty-btn plus"><i class="fa fa-plus"></i></button>
</div>`,
    after: `<div class="quantity">
  <button type="button" class="qty-btn minus" aria-controls="quantity_6721">
    <i class="fa fa-minus" aria-hidden="true"></i>
    <span class="screen-reader-text">Decrease quantity of Horween Chromexcel, Tan, 20 mm</span>
  </button>
  <label class="screen-reader-text" for="quantity_6721">Horween Chromexcel, Tan, 20 mm quantity</label>
  <input type="number" id="quantity_6721" class="input-text qty text" name="cart[8f14e45f][qty]" value="1" min="0">
  <button type="button" class="qty-btn plus" aria-controls="quantity_6721">
    <i class="fa fa-plus" aria-hidden="true"></i>
    <span class="screen-reader-text">Increase quantity of Horween Chromexcel, Tan, 20 mm</span>
  </button>
</div>`,
    remediation: 'Each button names the action and the product. The quantity label also names the product, so the three controls make sense out of context in the VoiceOver rotor.',
    retests: rt('pass', 'pass', 'pass', '2026-11-12'),
    history: [
      logged('2026-10-16', 'axe button-name; VoiceOver rotor shows unnamed buttons.'),
      h('2026-11-09', 'Remediation developer', 'in-remediation', 'Override updated.'),
      h('2026-11-12', 'Audit lead', 'fixed-retested', 'Passed with 3 line items in the cart.'),
    ],
  },
  {
    id: 'HL-021',
    title: 'Typing a quantity reloads the cart on each keystroke',
    sc: ['3.2.2'],
    journey: 'cart',
    page: '/cart/',
    siteWide: false,
    template: 'assets/js/cart.js',
    selector: '.woocommerce-cart-form input.qty',
    severity: 'moderate',
    status: 'open',
    foundBy: ['keyboard', 'nvda'],
    whyItFails: 'Changing a quantity triggers "Update cart" on the input event. Typing "12" submits after the "1", reloads the cart and moves focus to the top of the page.',
    impact: 'Keyboard and screen reader users cannot type a quantity. Each keystroke reloads the cart and they have to find their place again.',
    limitation: 'Typing a quantity in the cart reloads the page before you finish.',
    lang: 'js',
    before: `$( document.body ).on( 'input', '.woocommerce-cart-form input.qty', function () {
  $( '[name="update_cart"]' ).prop( 'disabled', false ).trigger( 'click' );
} );`,
    after: `$( document.body ).on( 'change', '.woocommerce-cart-form input.qty', function () {
  // Enable the button; the shopper submits when ready.
  $( '[name="update_cart"]' ).prop( 'disabled', false );
} );

// After WooCommerce re-renders the totals, return focus to the changed row.
$( document.body ).on( 'updated_cart_totals', restoreQuantityFocus );`,
    remediation: 'The client asked for instant updates to stay for mouse users. Agreed approach: update on change (blur or Enter), never on input, and return focus to the edited field.',
    retests: rt('not-run', 'not-run', 'not-run'),
    history: [logged('2026-10-16', 'Typing 12 produced a cart of 1, then reload.')],
  },
  {
    id: 'HL-022',
    title: 'Remove link reads as "times"',
    sc: ['2.4.4'],
    journey: 'cart',
    page: '/cart/',
    siteWide: false,
    template: 'woocommerce/cart/cart.php (override)',
    selector: 'td.product-remove a.remove',
    severity: 'moderate',
    status: 'fixed-retested',
    foundBy: ['nvda'],
    whyItFails: "The remove link's text is a multiplication sign and the theme override dropped WooCommerce's aria-label. In the links list it reads as \"times\", once per line item.",
    impact: 'Screen reader users cannot tell what "times" does or which strap it removes, so some avoid editing the cart.',
    limitation: 'Remove links in the cart did not say what they remove.',
    lang: 'html',
    before: `<td class="product-remove">
  <a href="/cart/?remove_item=8f14e45f&_wpnonce=3b1d9c" class="remove">&times;</a>
</td>`,
    after: `<td class="product-remove">
  <a href="/cart/?remove_item=8f14e45f&_wpnonce=3b1d9c" class="remove"
     aria-label="Remove Horween Chromexcel, Tan, 20 mm from cart"
     data-product_id="6721">&times;</a>
</td>`,
    remediation: "Restored the core aria-label from WooCommerce's own cart.php and merged the other upstream changes the override had missed since WooCommerce 7.8.",
    retests: rt('pass', 'pass', 'pass', '2026-11-12'),
    history: [
      logged('2026-10-16', 'NVDA links list (Insert+F7): "times" x3.'),
      h('2026-11-10', 'Remediation developer', 'in-remediation', 'Override rebased on core template.'),
      h('2026-11-12', 'Audit lead', 'fixed-retested', 'Announced with product name.'),
    ],
  },
  {
    id: 'HL-023',
    title: 'Cart reservation timer empties the cart without warning',
    sc: ['2.2.1'],
    journey: 'cart',
    page: '/cart/',
    siteWide: false,
    template: 'Cart countdown plugin',
    selector: '.hl-cart-timer',
    severity: 'serious',
    status: 'open',
    foundBy: ['nvda', 'inspection'],
    whyItFails: 'A "Your cart is reserved for 10:00" countdown empties the cart when it reaches zero. There is no warning and no way to extend the time.',
    impact: 'Screen reader and switch users, who often need more than 10 minutes to complete checkout, lose their cart and their limited-run strap.',
    limitation: 'The cart is released after 10 minutes with no warning or option to extend.',
    lang: 'html',
    before: `<div class="hl-cart-timer" data-seconds="600">
  Your cart is reserved for <span class="hl-cart-timer__clock">10:00</span>
</div>
<script>
  if ( remaining === 0 ) { emptyCart(); location.reload(); }
</script>`,
    after: `<div class="hl-cart-timer" data-seconds="600">
  Your cart is reserved for <span class="hl-cart-timer__clock">10:00</span>
</div>
<div class="hl-timer-warning" role="alertdialog" aria-labelledby="hl-timer-title" hidden>
  <h2 id="hl-timer-title">Need more time?</h2>
  <p>Your cart will be released in 2 minutes.</p>
  <button type="button" data-extend="600">Keep my cart for 10 more minutes</button>
</div>
<script>
  if ( remaining === 120 ) { showTimerWarning(); }
</script>`,
    remediation: 'Recommended a warning two minutes before release with a one-step extend, repeatable. The visible clock stays out of any live region so it does not talk every second.',
    retests: rt('not-run', 'not-run', 'not-run'),
    history: [
      logged('2026-10-17', 'Cart emptied mid-checkout during the NVDA pass.'),
      h('2026-10-29', 'Client store manager', null, 'Asked whether the timer can be turned off for logged-in customers.'),
    ],
  },
  {
    id: 'HL-024',
    title: 'Pay-later widget text below 4.5:1',
    sc: ['1.4.3'],
    journey: 'cart',
    page: '/cart/',
    siteWide: false,
    template: 'Pay-later messaging (vendor script)',
    selector: 'afterpay-placement',
    severity: 'minor',
    status: 'wont-fix',
    foundBy: ['axe'],
    whyItFails: 'The vendor-hosted "or 4 payments of $14.75" line renders #8a8a8a text on white (3.4:1) inside a shadow root the theme cannot style.',
    impact: 'Low-vision shoppers may miss the instalment option. The same information appears again in readable text at the payment step.',
    limitation: 'A third-party pay-later message in the cart has low contrast. The same information is shown in readable text at checkout.',
    lang: 'html',
    before: `<afterpay-placement data-locale="en_CA" data-currency="CAD" data-amount="59.00"></afterpay-placement>`,
    after: `<afterpay-placement data-locale="en_CA" data-currency="CAD" data-amount="59.00"></afterpay-placement>
<p class="hl-bnpl-note">Pay in 4 instalments of $14.75. Choose this option at checkout.</p>`,
    remediation:
      'Reported to the vendor on 28 Oct 2026. The client accepted the risk until the vendor ships a fix, and it is listed as a known limitation in the accessibility statement. A plain-text line beside the widget carries the same information.',
    retests: rt('na', 'na', 'na'),
    history: [
      logged('2026-10-16', 'axe color-contrast inside the vendor component.'),
      h('2026-10-28', 'Audit lead', null, 'Raised with the vendor; no date for a fix.'),
      h('2026-10-30', 'Client store manager', 'wont-fix', 'Accepted as a known limitation, with a readable text line added.'),
    ],
  },

  // ───────────────────────── Checkout ─────────────────────────
  {
    id: 'HL-025',
    title: 'Checkout field borders at 1.4:1',
    sc: ['1.4.11'],
    journey: 'checkout',
    page: '/checkout/',
    siteWide: false,
    template: 'style.css (child theme)',
    selector: '.woocommerce form .form-row input.input-text',
    severity: 'serious',
    status: 'fixed-retested',
    foundBy: ['inspection'],
    whyItFails: 'Checkout fields have a 1 px #dcdcdc border on white, 1.4:1. The boundary that shows where to type needs 3:1. Scanners do not test non-text contrast.',
    impact: 'Low-vision shoppers cannot find the fields, especially the short postal code and apartment fields.',
    limitation: 'Checkout fields had faint borders.',
    lang: 'css',
    before: `.woocommerce form .form-row input.input-text,
.woocommerce form .form-row select {
  border: 1px solid #dcdcdc;
  background: #ffffff;
}`,
    after: `.woocommerce form .form-row input.input-text,
.woocommerce form .form-row select {
  border: 1px solid #767676;   /* 4.5:1 on #ffffff */
  background: #ffffff;
}

.woocommerce form .form-row.woocommerce-invalid input.input-text {
  border-color: #b3261e;
  border-width: 2px;
}`,
    remediation: 'Darker border on every field, and a thicker border on invalid fields so the error state is not colour alone.',
    retests: rt('na', 'na', 'pass', '2026-11-07'),
    history: [
      logged('2026-10-19', 'Measured with a colour picker: #dcdcdc on #ffffff.'),
      h('2026-11-03', 'Remediation developer', 'in-remediation', 'Checkout first, per the step 2 plan.'),
      h('2026-11-07', 'Audit lead', 'fixed-retested', 'Verified, including Windows high contrast mode.'),
    ],
  },
  {
    id: 'HL-026',
    title: 'Checkout errors are not announced or linked to fields',
    sc: ['3.3.1', '4.1.3'],
    journey: 'checkout',
    page: '/checkout/',
    siteWide: false,
    template: 'woocommerce/checkout/form-checkout.php + checkout.js',
    selector: '.woocommerce-NoticeGroup-checkout',
    severity: 'blocker',
    status: 'in-remediation',
    foundBy: ['nvda', 'voiceover', 'keyboard'],
    whyItFails:
      "When Place order fails validation, WooCommerce inserts an error list at the top of the form, but the theme removed the scroll-and-focus step and the list has no role. Invalid fields get only a red border.",
    impact: 'A blind shopper presses Place order and hears nothing. The order does not go through, and they do not know why or which field to fix. Many give up here.',
    limitation: 'Checkout error messages are not announced to screen readers and are not connected to the fields they describe.',
    lang: 'html',
    before: `<form name="checkout" method="post" class="checkout woocommerce-checkout">
  <div class="woocommerce-NoticeGroup woocommerce-NoticeGroup-checkout">
    <ul class="woocommerce-error">
      <li><strong>Billing Postal code</strong> is not a valid postcode / ZIP.</li>
      <li><strong>Billing Phone</strong> is a required field.</li>
    </ul>
  </div>
  <p class="form-row validate-required woocommerce-invalid" id="billing_postcode_field">
    <label for="billing_postcode">Postal code&nbsp;<abbr class="required" title="required">*</abbr></label>
    <input type="text" class="input-text" name="billing_postcode" id="billing_postcode" value="S7K 1J">
  </p>`,
    after: `<form name="checkout" method="post" class="checkout woocommerce-checkout" novalidate>
  <div class="woocommerce-NoticeGroup woocommerce-NoticeGroup-checkout" tabindex="-1">
    <h2 class="hl-error-summary__title">2 fields need attention</h2>
    <ul class="woocommerce-error" role="alert">
      <li><a href="#billing_postcode">Postal code: enter a Canadian postal code like S7K 1J5</a></li>
      <li><a href="#billing_phone">Phone: add a number so the courier can reach you</a></li>
    </ul>
  </div>
  <p class="form-row validate-required woocommerce-invalid" id="billing_postcode_field">
    <label for="billing_postcode">Postal code&nbsp;<span class="required" aria-hidden="true">*</span></label>
    <input type="text" class="input-text" name="billing_postcode" id="billing_postcode" value="S7K 1J"
           aria-invalid="true" aria-describedby="billing_postcode_error" autocomplete="postal-code">
    <span id="billing_postcode_error" class="hl-field-error">Enter a Canadian postal code like S7K 1J5</span>
  </p>`,
    remediation:
      'On checkout_error, focus moves to the summary (tabindex="-1") and role="alert" makes NVDA read it. Each item links to its field. Inline errors are tied to fields with aria-describedby and aria-invalid, and they suggest a fix with an example. VoiceOver on iOS reads the summary twice; fixing the double announcement before the next retest.',
    retests: rt('pass', 'fail', 'pass', '2026-11-20', { vo: 'Summary announced twice on iOS 18 (alert role plus focus).' }),
    history: [
      logged('2026-10-20', 'NVDA silent after a failed Place order. Highest-impact barrier in the audit.'),
      h('2026-11-03', 'Remediation developer', 'in-remediation', 'First item in sprint 1.'),
      h('2026-11-20', 'Audit lead', null, 'NVDA and keyboard pass. VoiceOver double announcement, see retest note.'),
    ],
  },
  {
    id: 'HL-027',
    title: 'Address fields lost their autocomplete values',
    sc: ['1.3.5'],
    journey: 'checkout',
    page: '/checkout/',
    siteWide: false,
    template: 'functions.php: woocommerce_checkout_fields filter',
    selector: '#billing_address_1, #billing_postcode, #billing_phone',
    severity: 'moderate',
    status: 'fixed-retested',
    foundBy: ['inspection'],
    whyItFails:
      'A custom woocommerce_checkout_fields filter rebuilds the billing and shipping fields and drops the autocomplete values WooCommerce sets by default. axe reports only invalid autocomplete values, not missing ones.',
    impact: 'Browsers and password managers cannot fill name, address, email or phone. People with memory, motor or cognitive disabilities type 11 fields by hand.',
    limitation: 'Checkout fields could not be filled in automatically by the browser.',
    lang: 'php',
    before: `add_filter( 'woocommerce_checkout_fields', function ( $fields ) {
  $fields['billing']['billing_address_1'] = array(
    'label'    => 'Street address',
    'required' => true,
    'class'    => array( 'form-row-wide' ),
  );
  return $fields;
} );`,
    after: `add_filter( 'woocommerce_checkout_fields', function ( $fields ) {
  $fields['billing']['billing_address_1'] = array_merge(
    $fields['billing']['billing_address_1'], // keeps 'autocomplete' => 'address-line1'
    array(
      'label' => 'Street address',
      'class' => array( 'form-row-wide' ),
    )
  );
  return $fields;
} );`,
    remediation: "Merging instead of replacing keeps WooCommerce core's autocomplete tokens (given-name, family-name, address-line1, postal-code, email, tel). Checked all 11 billing and 9 shipping fields with Chrome and Safari autofill.",
    retests: rt('na', 'pass', 'pass', '2026-11-10'),
    history: [
      logged('2026-10-19', 'Code inspection of the checkout form; no autocomplete attributes.'),
      h('2026-11-04', 'Remediation developer', 'in-remediation', 'Filter rewritten.'),
      h('2026-11-10', 'Audit lead', 'fixed-retested', 'Autofill works in Chrome and Safari.'),
    ],
  },
  {
    id: 'HL-028',
    title: 'Shoppers must type the same address twice',
    sc: ['3.3.7'],
    journey: 'checkout',
    page: '/checkout/',
    siteWide: false,
    template: 'functions.php',
    selector: '#ship-to-different-address',
    severity: 'serious',
    status: 'open',
    foundBy: ['inspection'],
    whyItFails: 'The theme forces "Ship to a different address?" on and hides the checkbox, so shoppers type the same address twice. The shipping fields do not offer the billing address they just entered.',
    impact: 'People with cognitive or motor disabilities re-enter 7 fields, and typos in the second copy lead to failed deliveries.',
    limitation: 'Checkout asks for the shipping address even when it is the same as the billing address.',
    lang: 'php',
    before: `add_filter( 'woocommerce_ship_to_different_address_checked', '__return_true' );

add_action( 'wp_head', function () {
  echo '<style>#ship-to-different-address { display: none; }</style>';
} );`,
    after: `// Default: ship to the billing address. Shoppers can opt out for gifts.
add_filter( 'woocommerce_ship_to_different_address_checked', '__return_false' );`,
    remediation: 'The client wanted separate addresses for gift orders. Plan: show the checkbox again, unchecked by default, labelled "Ship to a different address (for gifts)". Waiting on client sign-off.',
    retests: rt('not-run', 'not-run', 'not-run'),
    history: [
      logged('2026-10-20', 'Found during the checkout walkthrough.'),
      h('2026-11-04', 'Client store manager', null, 'Reviewing with the fulfilment team.'),
    ],
  },
  {
    id: 'HL-029',
    title: 'Login at checkout needs an image puzzle and blocks paste',
    sc: ['3.3.8'],
    journey: 'checkout',
    page: '/checkout/',
    siteWide: false,
    template: 'woocommerce/global/form-login.php + CAPTCHA plugin',
    selector: '.woocommerce-form-login .hl-captcha',
    severity: 'blocker',
    status: 'open',
    foundBy: ['voiceover', 'inspection'],
    whyItFails:
      'The returning-customer login asks shoppers to pick every image that contains a wristwatch, and the password field blocks paste with onpaste="return false", which stops password managers from filling it.',
    impact: 'Blind shoppers and people with cognitive disabilities cannot solve the puzzle, so they cannot log in to use saved addresses. Blocking paste forces everyone to type their password from memory.',
    limitation: 'Logging in at checkout requires solving an image puzzle and does not allow pasting a password. Guest checkout is available.',
    lang: 'html',
    before: `<p class="form-row">
  <label for="password">Password&nbsp;<span class="required">*</span></label>
  <input class="input-text" type="password" name="password" id="password"
         onpaste="return false" autocomplete="off">
</p>
<div class="hl-captcha" data-type="image-grid">
  <p>Select all images with a wristwatch</p>
  <!-- 9 image tiles -->
</div>`,
    after: `<p class="form-row">
  <label for="password">Password&nbsp;<span class="required" aria-hidden="true">*</span></label>
  <input class="input-text" type="password" name="password" id="password"
         autocomplete="current-password">
</p>
<!-- Bot check runs without a puzzle (non-interactive mode). -->
<div class="cf-turnstile" data-sitekey="<?php echo esc_attr( HL_TURNSTILE_KEY ); ?>"
     data-appearance="interaction-only"></div>`,
    remediation: 'Recommended a non-interactive bot check, allowing paste, and autocomplete="current-password". The client is checking with their fraud provider. Guest checkout still works, so this blocks returning customers only.',
    retests: rt('not-run', 'not-run', 'not-run'),
    history: [
      logged('2026-10-21', 'VoiceOver cannot complete the image grid.'),
      h('2026-11-05', 'Client store manager', null, 'Asked the fraud provider about removing the image check.'),
    ],
  },
  {
    id: 'HL-030',
    title: 'Shipping options have no group name',
    sc: ['1.3.1'],
    journey: 'checkout',
    page: '/checkout/',
    siteWide: false,
    template: 'woocommerce/cart/cart-shipping.php',
    selector: '#shipping_method',
    severity: 'moderate',
    status: 'in-remediation',
    foundBy: ['nvda'],
    whyItFails: 'Shipping options are radio buttons inside a table cell, with the visible heading "Shipping" in another cell. There is no fieldset or radiogroup, so the group name is not announced.',
    impact: 'Screen reader users hear "Canada Post Expedited: $12.40, radio button, 1 of 3" without knowing it is the shipping method, and miss that it changes the total.',
    limitation: 'Shipping options at checkout are not announced as a group.',
    lang: 'html',
    before: `<tr class="woocommerce-shipping-totals shipping">
  <th>Shipping</th>
  <td data-title="Shipping">
    <ul id="shipping_method" class="woocommerce-shipping-methods">
      <li><input type="radio" name="shipping_method[0]" id="shipping_method_0_flat_rate3" value="flat_rate:3" checked>
        <label for="shipping_method_0_flat_rate3">Canada Post Expedited: $12.40</label></li>
      <li><input type="radio" name="shipping_method[0]" id="shipping_method_0_flat_rate4" value="flat_rate:4">
        <label for="shipping_method_0_flat_rate4">Canada Post Xpresspost: $21.85</label></li>`,
    after: `<tr class="woocommerce-shipping-totals shipping">
  <th id="hl-shipping-label">Shipping</th>
  <td data-title="Shipping">
    <ul id="shipping_method" class="woocommerce-shipping-methods" role="radiogroup" aria-labelledby="hl-shipping-label">
      <li><input type="radio" name="shipping_method[0]" id="shipping_method_0_flat_rate3" value="flat_rate:3" checked>
        <label for="shipping_method_0_flat_rate3">Canada Post Expedited: $12.40</label></li>
      <li><input type="radio" name="shipping_method[0]" id="shipping_method_0_flat_rate4" value="flat_rate:4">
        <label for="shipping_method_0_flat_rate4">Canada Post Xpresspost: $21.85</label></li>`,
    remediation: 'radiogroup with aria-labelledby pointing at the existing "Shipping" header cell, so no visual change. The same template renders on the cart page, so both are fixed together.',
    retests: rt('not-run', 'not-run', 'na'),
    history: [
      logged('2026-10-20', 'NVDA announces options without a group name.'),
      h('2026-11-18', 'Remediation developer', 'in-remediation', 'Template override in review.'),
    ],
  },
]
