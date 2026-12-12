import { describe, expect, it } from 'vitest'
import { duration, money } from './format'

describe('duration', () => {
  it.each([
    [0.2, '1 second'],
    [12, '12 seconds'],
    [89, '89 seconds'],
    [90, '2 minutes'],
    [59 * 60, '59 minutes'],
    [89 * 60, '89 minutes'],
    [345 * 60, '6 hours'],
    [47 * 3600, '47 hours'],
    [50 * 3600, '2 days'],
  ])('says %s seconds as "%s"', (seconds, words) => {
    expect(duration(seconds)).toBe(words)
  })
})

describe('money', () => {
  it.each([
    [0.010392, '$0.0104'],
    [0.000465, '$0.0005'],
    [0, '$0.00'],
    [0.5, '$0.50'],
    [12.3456, '$12.35'],
    [1234.5, '$1,234.50'],
  ])('says %s US dollars as "%s"', (usd, words) => {
    expect(money(usd)).toBe(words)
  })
})
