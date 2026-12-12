import { describe, expect, it } from 'vitest'
import { duration } from './format'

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
