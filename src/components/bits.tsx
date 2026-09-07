import { useEffect, useRef, useState } from 'react'
import { copy } from '../content'
import { detectLocale, savedLocale, saveLocale, resolveRegionLocale } from '../lib/locale'
import type { Locale, PageId } from '../types'

export function useCopy(page: PageId = 'home') {
  const [locale, updateLocale] = useState<Locale>(detectLocale)
  const manualChoice = useRef(false)
  const setLocale = (value: Locale) => {
    manualChoice.current = true
    saveLocale(value)
    updateLocale(value)
  }
  useEffect(() => {
    let active = true
    void resolveRegionLocale().then(value => {
      if (active && value && !manualChoice.current && !savedLocale()) updateLocale(value)
    })
    return () => { active = false }
  }, [])
  const t = copy[locale]
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      // Static HTML mounts before its section targets exist.
      const target = document.getElementById(location.hash.slice(1))
      target?.scrollIntoView({ behavior: 'instant', block: 'start' })
    })
    return () => cancelAnimationFrame(frame)
  }, [page])
  useEffect(() => {
    document.documentElement.lang = locale
    document.title = t.meta[page].title
    const values = [
      ['meta[name="description"]', t.meta[page].description],
      ['meta[property="og:title"]', t.meta[page].title],
      ['meta[property="og:description"]', t.meta[page].description],
    ]
    values.forEach(([selector, value]) => document.querySelector(selector)?.setAttribute('content', value))
  }, [locale, page, t])
  return { locale, setLocale, t }
}
