import { useSyncExternalStore } from 'react'

/** The colour schemes someone can choose. Each one is a block of colours in index.css, in a light and a dark version. */
export const THEMES = [
  { id: 'harbour', name: 'Harbour', note: 'Sea green and slate', swatches: ['#12303a', '#cfeee7', '#0f766e'] },
  { id: 'paper', name: 'Paper', note: 'Soft indigo', swatches: ['#ffffff', '#e3e4fb', '#4f46e5'] },
  { id: 'ember', name: 'Ember', note: 'Warm stone and amber', swatches: ['#241d19', '#fde3cf', '#c2410c'] },
] as const
export const MODES = [
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' },
  { id: 'system', name: 'Same as this device' },
] as const

export type ThemeId = (typeof THEMES)[number]['id']
export type ModeId = (typeof MODES)[number]['id']
const THEME_KEY = 'paperpilot-theme'
const MODE_KEY = 'paperpilot-mode'
const listeners = new Set<() => void>()
const darkDevice = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches

function read<T extends string>(key: string, allowed: readonly { id: string }[], fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return allowed.some(({ id }) => id === value) ? (value as T) : fallback
  } catch {
    return fallback
  }
}

function paint() {
  const root = document.documentElement
  const mode = read<ModeId>(MODE_KEY, MODES, 'system')
  root.dataset.theme = read<ThemeId>(THEME_KEY, THEMES, 'harbour')
  root.dataset.mode = mode === 'system' ? (darkDevice() ? 'dark' : 'light') : mode
  root.dataset.choice = mode
}

/** Called once before the first render, so the page never flashes in the wrong colours. */
export function applyStoredTheme() {
  paint()
  if (typeof matchMedia === 'function')
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      paint()
      listeners.forEach((listener) => listener())
    })
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private windows may refuse; the choice then lasts until the page is reloaded.
  }
  const change = () => {
    paint()
    listeners.forEach((listener) => listener())
  }
  // The new colours fade in over the old ones, unless someone asked for less motion.
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!calm && 'startViewTransition' in document) document.startViewTransition(change)
  else change()
}

export const setTheme = (id: ThemeId) => store(THEME_KEY, id)
export const setMode = (id: ModeId) => store(MODE_KEY, id)

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const snapshot = () => {
  const { theme = 'harbour', mode = 'light', choice = 'system' } = document.documentElement.dataset
  return `${theme} ${mode} ${choice}`
}

/** The scheme, whether the page is dark now, and what was chosen (light, dark or the device's). */
export function useTheme() {
  const [theme, mode, choice] = useSyncExternalStore(subscribe, snapshot).split(' ')
  return { theme: theme as ThemeId, dark: mode === 'dark', choice: choice as ModeId, key: `${theme}-${mode}` }
}

/** Reads a colour of the scheme in use, for the parts drawn outside CSS. */
export const themeColor = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim()
