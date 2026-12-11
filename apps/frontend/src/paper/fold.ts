/**
 * A sheet that folds into a dart. The creases are the real ones: both corners to the middle (45°),
 * the new edges to the middle again (22.5°), then the body up and the wings down.
 */
type Point = [number, number]
type Face = { flat: Point[]; moved: [boolean, boolean, boolean] }

const HALF = 0.5
const TOP = Math.SQRT2 / 2
const RAD = Math.PI / 180
/** Angle of each crease from the middle line. All of them start at the nose. */
const CREASES = [45 * RAD, 22.5 * RAD, 6.5 * RAD]

/** Distance from a crease; positive is the side away from the middle. */
const beyond = ([x, y]: Point, angle: number) => x * Math.cos(angle) + (y - TOP) * Math.sin(angle)

const mirror = ([x, y]: Point, angle: number): Point => {
  const distance = beyond([x, y], angle)
  return [x - 2 * distance * Math.cos(angle), y - 2 * distance * Math.sin(angle)]
}

function creased() {
  // `now` is where a face lies after the folds so far, which is where the next crease runs through it.
  let faces: (Face & { now: Point[] })[] = [
    {
      flat: [[0, -TOP], [HALF, -TOP], [HALF, TOP], [0, TOP]],
      now: [[0, -TOP], [HALF, -TOP], [HALF, TOP], [0, TOP]],
      moved: [false, false, false],
    },
  ]
  CREASES.forEach((angle, fold) => {
    faces = faces.flatMap((face) =>
      [false, true].flatMap((outer) => {
        const flat: Point[] = []
        const now: Point[] = []
        face.now.forEach((point, index) => {
          const next = (index + 1) % face.now.length
          const [from, to] = [beyond(point, angle), beyond(face.now[next], angle)]
          if (outer ? from >= -1e-6 : from <= 1e-6) {
            flat.push(face.flat[index])
            now.push(point)
          }
          if (from * to < -1e-9) {
            const share = from / (from - to)
            const between = (a: Point, b: Point): Point => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]
            flat.push(between(face.flat[index], face.flat[next]))
            now.push(between(point, face.now[next]))
          }
        })
        if (flat.length < 3 || !now.some((point) => Math.abs(beyond(point, angle)) > 1e-5)) return []
        const moved = face.moved.with(fold, outer) as Face['moved']
        return [{ flat, now: outer && fold < 2 ? now.map((point) => mirror(point, angle)) : now, moved }]
      }),
    )
  })
  return faces
}

/** Corners of all triangles, right half first, then the left half as its mirror image. */
const CORNERS = creased().flatMap(({ flat, moved }) =>
  flat.slice(2).flatMap((_, index) => [flat[0], flat[index + 1], flat[index + 2]].map((point) => ({ point, moved }))),
)
export const VERTICES = CORNERS.length * 2

export const UVS = new Float32Array(VERTICES * 2)
const order = (index: number) => index - (index % 3) + [0, 2, 1][index % 3]
CORNERS.forEach(({ point: [x, y] }, index) => {
  UVS.set([0.5 + x, (y + TOP) / (2 * TOP)], index * 2)
  UVS.set([0.5 - x, (y + TOP) / (2 * TOP)], (CORNERS.length + order(index)) * 2)
})

const ease = (value: number) => {
  const t = Math.min(1, Math.max(0, value))
  return t * t * (3 - 2 * t)
}

/** Writes the corners of a sheet that is folded from 0 (flat) to 1 (a plane): nose to +y, upper side to +z. */
export function foldInto(positions: Float32Array, fold: number) {
  const wings = ease((fold - 0.62) / 0.38)
  // Not quite flat, as paper never is. It also keeps the layers apart.
  const angles = [ease(fold / 0.32) * 174 * RAD, ease((fold - 0.31) / 0.32) * 174 * RAD, -wings * 74 * RAD]
  const body = wings * 84 * RAD
  CORNERS.forEach(({ point, moved }, index) => {
    let [x, y, z] = [point[0], point[1] - TOP, 0]
    moved.forEach((moves, fold) => {
      if (!moves) return
      // Rodrigues' rotation around the crease.
      const [ax, ay] = [Math.sin(CREASES[fold]), -Math.cos(CREASES[fold])]
      const [cos, sin] = [Math.cos(angles[fold]), Math.sin(angles[fold])]
      const along = (ax * x + ay * y) * (1 - cos)
      ;[x, y, z] = [x * cos + ay * z * sin + ax * along, y * cos - ax * z * sin + ay * along, z * cos + (ax * y - ay * x) * sin]
    })
    const side = x * Math.cos(body) - z * Math.sin(body)
    const up = x * Math.sin(body) + z * Math.cos(body)
    positions.set([side, y + TOP, up], index * 3)
    positions.set([-side, y + TOP, up], (CORNERS.length + order(index)) * 3)
  })
}
