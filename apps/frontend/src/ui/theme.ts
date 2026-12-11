import { useSyncExternalStore } from 'react'

/** The colour schemes someone can choose. Each one is a block of colours in index.css. */
export const THEMES = [
  { id: 'harbour', name: 'Harbour', note: 'Deep teal and night blue', swatches: ['#0b1b2b', '#0f3d3e', '#2dd4bf'] },
  { id: 'paper', name: 'Paper', note: 'Light, with indigo', swatches: ['#ffffff', '#e0e7ff', '#4338ca'] },
  { id: 'ember', name: 'Ember', note: 'Warm stone and orange', swatches: ['#1c1917', '#fed7aa', '#c2410c'] },
] as const

export type ThemeId = (typeof THEMES)[number]['id']
const KEY = 'paperpilot-theme'
const listeners = new Set<() => void>()

function stored(): ThemeId {
  try {
    const value = localStorage.getItem(KEY)
    return THEMES.some(({ id }) => id === value) ? (value as ThemeId) : 'harbour'
  } catch {
    return 'harbour'
  }
}

/** Called once before the first render, so the page never flashes in the wrong colours. */
export function applyStoredTheme() {
  document.documentElement.dataset.theme = stored()
}

export function setTheme(id: ThemeId) {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // Private windows may refuse; the choice then lasts until the page is reloaded.
  }
  document.documentElement.dataset.theme = id
  listeners.forEach((listener) => listener())
}

export function useTheme() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => (document.documentElement.dataset.theme as ThemeId | undefined) ?? 'harbour',
  )
}

/** Reads a colour of the scheme in use, for the parts drawn outside CSS. */
export const themeColor = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim()
