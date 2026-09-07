import type { Locale } from '../types'

const preferenceKey = 'ranto-global-lang'
const regionKey = 'ranto-region-language-v1'
const validLocale = (value: unknown): value is Locale => ['en', 'zh', 'th', 'ja'].includes(value as string)

export function countryToLocale(country: unknown): Locale | null {
  if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country)) return null
  if (country === 'TH') return 'th'
  if (country === 'JP') return 'ja'
  return ['CN', 'HK', 'MO', 'TW'].includes(country) ? 'zh' : 'en'
}

export function savedLocale(): Locale | null {
  try {
    const value = localStorage.getItem(preferenceKey)
    return validLocale(value) ? value : null
  } catch { return null }
}

export function saveLocale(locale: Locale) {
  try { localStorage.setItem(preferenceKey, locale) } catch { /* Private browsing. */ }
}

function cachedRegion(): { locale: Locale | null; expires: number } | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(regionKey) || 'null')
    return value && Number.isFinite(value.expires) && value.expires > Date.now()
      && (value.locale === null || validLocale(value.locale)) ? value : null
  } catch { return null }
}

export function detectLocale(): Locale {
  const preferred = savedLocale() || cachedRegion()?.locale
  if (preferred) return preferred
  const language = navigator.language.toLowerCase().split('-')[0]
  return validLocale(language) ? language : 'en'
}

let pending: Promise<Locale | null> | undefined

export function resolveRegionLocale(): Promise<Locale | null> {
  const saved = savedLocale()
  if (saved) return Promise.resolve(saved)
  const cached = cachedRegion()
  if (cached) return Promise.resolve(cached.locale)
  if (pending) return pending
  pending = (async () => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 2500)
    let locale: Locale | null = null
    try {
      const response = await fetch('https://api.country.is/', {
        signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      })
      if (response.ok) locale = countryToLocale((await response.json()).country)
    } catch { /* Browser language remains usable without the country service. */ }
    finally { clearTimeout(timeout) }
    try {
      // Only a language and expiry are cached; never store the returned IP.
      sessionStorage.setItem(regionKey, JSON.stringify({ locale, expires: Date.now() + (locale ? 86400000 : 300000) }))
    } catch { /* Storage is optional. */ }
    return locale
  })().finally(() => { pending = undefined })
  return pending
}
