// Page URL -> journey, by configurable URL rules. First matching rule wins.

import type { Journey } from '../../types'

export interface JourneyRule {
  journey: Journey
  /** Tested against the lower-cased path plus query string, for example "/shop/blue-strap/?size=20". */
  pattern: RegExp
}

export interface JourneyConfig {
  rules: JourneyRule[]
  /** Journey for pages no rule matches. */
  fallback: Journey
}

/**
 * Store rules for WooCommerce, Shopify, Magento and most custom stores. Checkout is tested before cart
 * so "/cart/checkout" counts as checkout. Category and paginated listing URLs stay in browse.
 */
export const STORE_JOURNEYS: JourneyConfig = {
  rules: [
    { journey: 'checkout', pattern: /(^|\/)(checkout|checkouts|check-out|order-pay|payment|billing)(\/|$|\?)/ },
    { journey: 'checkout', pattern: /[?&](wc-ajax=checkout|step=(contact|shipping|payment)_information)/ },
    { journey: 'cart', pattern: /(^|\/)(cart|basket|bag|shopping-cart|shopping-bag|panier|warenkorb)(\/|$|\?|\.)/ },
    { journey: 'product', pattern: /\/products?\/[^/?]+/ },
    { journey: 'product', pattern: /\/shop\/(?!page\/|category\/|tag\/)[^/?]+/ },
    { journey: 'product', pattern: /\/(item|items|p|dp)\/[^/?]+/ },
  ],
  fallback: 'browse',
}

/** For sites that are not stores: every page goes to "Other pages". */
export const SITE_JOURNEYS: JourneyConfig = { rules: [], fallback: 'other' }

export function journeyForUrl(url: string, config: JourneyConfig = STORE_JOURNEYS): Journey {
  let key: string
  try {
    const u = new URL(url)
    key = `${u.pathname}${u.search}`.toLowerCase()
  } catch {
    key = url.toLowerCase()
  }
  for (const rule of config.rules) if (rule.pattern.test(key)) return rule.journey
  return config.fallback
}

/** True when any page falls in a store journey other than browse. */
export function looksLikeStore(urls: string[], config: JourneyConfig = STORE_JOURNEYS): boolean {
  return urls.some((u) => {
    const j = journeyForUrl(u, config)
    return j === 'product' || j === 'cart' || j === 'checkout'
  })
}
