import { describe, expect, it } from 'vitest'
import css from '../index.css?raw'

const block = (start: string) => {
  const from = css.indexOf(start)
  return Object.fromEntries([...css.slice(from, css.indexOf('\n}', from)).matchAll(/(--color-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]))
}

describe('colour schemes', () => {
  it('spells out the light colours exactly as the defaults', () => {
    const theme = block('@theme {')
    const light = block("[data-mode='light'] {")
    expect(Object.keys(light).length).toBeGreaterThan(20)
    for (const [name, value] of Object.entries(light)) expect([name, value]).toEqual([name, theme[name]])
  })
  it('gives dark mode every colour that light mode sets', () => {
    expect(Object.keys(block("[data-mode='dark'] {")).sort()).toEqual(Object.keys(block("[data-mode='light'] {")).sort())
  })
})
