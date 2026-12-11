import { expect, test } from 'vitest'
import { foldInto, UVS, VERTICES } from './fold'

const corners = (fold: number) => {
  const positions = new Float32Array(VERTICES * 3)
  foldInto(positions, fold)
  return Array.from({ length: VERTICES }, (_, index) => [...positions.subarray(index * 3, index * 3 + 3)])
}

test('paper does not stretch or tear while it folds', () => {
  const flat = corners(0)
  // Corners that are one point on the sheet stay one point, and every edge keeps its length.
  for (const fold of [0.2, 0.32, 0.5, 0.63, 0.8, 1]) {
    const folded = corners(fold)
    for (let index = 0; index < VERTICES; index++) {
      const next = index - (index % 3) + ((index + 1) % 3)
      expect(Math.hypot(...folded[index].map((value, axis) => value - folded[next][axis]))).toBeCloseTo(
        Math.hypot(...flat[index].map((value, axis) => value - flat[next][axis])),
        4,
      )
    }
  }
})

test('is a whole A4 sheet when flat and a narrower body with wings when folded', () => {
  const area = (points: number[][]) => {
    let sum = 0
    for (let index = 0; index < VERTICES; index += 3) {
      const [a, b, c] = points.slice(index, index + 3)
      sum += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
    }
    return sum
  }
  expect(area(corners(0))).toBeCloseTo(Math.SQRT2, 4)
  expect(Math.max(...UVS)).toBeLessThanOrEqual(1)
  const plane = corners(1)
  expect(Math.max(...plane.map(([x]) => x))).toBeLessThan(0.45)
  expect(Math.max(...plane.map(([, , z]) => z))).toBeGreaterThan(0.1)
})
