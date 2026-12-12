import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  type Group,
  Line,
  LineDashedMaterial,
  MathUtils,
  Matrix4,
  Plane as Cut,
  Quaternion,
  Vector3,
} from 'three'
import { themeColor } from '../ui/theme'
import { Plane } from './Plane'
import { invoiceTexture } from './texture'

/**
 * `rest`: the plane hovers. `open`: it unfolds to catch the file held over the page.
 * `sending`: the invoice folds itself as its bytes arrive. `gone`: it takes off.
 */
export type SceneMode = 'rest' | 'open' | 'sending' | 'gone'

type Props = {
  mode: SceneMode
  progress: number
  still: boolean
  /** The element the plane hovers over, so the page decides about its place and size. */
  anchor: RefObject<HTMLElement | null>
  /** Where the small planes fly. Without it, the whole picture. */
  sky?: RefObject<HTMLElement | null>
  /** Once folded, the plane leaves to the right and flies back in from the right edge, once. */
  arrive?: boolean
  onReady: () => void
}

/** A rectangle of the page, in the scene's units around its centre. */
type Area = { x: number; y: number; width: number; height: number }

const { damp, clamp } = MathUtils

/** Turns a plane so that it flies along `forward` with its upper side towards `up`. */
function heading(forward: Vector3, up: Vector3) {
  const f = forward.clone().normalize()
  const side = new Vector3().crossVectors(f, up).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(side, f, new Vector3().crossVectors(side, f)))
}
const CRUISE = heading(new Vector3(0.78, 0.5, 0.1), new Vector3(-0.28, 0.62, 0.8))
const CLIMB = heading(new Vector3(0.9, 0.62, -0.2), new Vector3(-0.5, 0.5, 0.8))
/** A sheet held towards the reader. */
const SHEET = heading(new Vector3(0.06, 1, -0.16), new Vector3(0.12, 0.1, 1))

const FOLD_SECONDS = 2.6
/** How long the folded plane hovers before it leaves to the right, and how long that takes. */
const HOLD_SECONDS = 0.5
const LEAVE_SECONDS = 1.3
const ARRIVE_SECONDS = 3
/** Points along the route; its dashes are drawn up to the plane. */
const ROUTE_POINTS = 160
// The entrance is shown once per visit, not again when the colours change.
let arrived = false

/**
 * In from beyond the right edge, a glide across the page, a loop above and around its place,
 * and in from below to cruise. The loop keeps to the picture: `view` is its half width and half height.
 */
function flightPath(home: { x: number; y: number; size: number }, view: { x: number; y: number }) {
  const s = home.size
  // Room above and to the left of the plane's place, less half a plane.
  const r = Math.max(s * 0.18, Math.min(s * 0.42, (view.y - home.y - s * 0.3) / 0.8, (home.x + view.x - s * 0.3) / 1.25))
  // High across the page, so it passes over the form's heading rather than through it.
  const high = Math.min(view.y - s * 0.22, home.y + r * 1.1)
  const start = new Vector3(view.x + s * 0.5, high, 1.2)
  return new CatmullRomCurve3(
    [
      start,
      new Vector3((start.x + home.x) / 2 + r, high - r * 0.1, 0.95),
      new Vector3(home.x - r * 0.45, home.y + r * 0.8, 0.7),
      new Vector3(home.x - r * 1.25, home.y + r * 0.05, 0.55),
      new Vector3(home.x - r * 0.8, home.y - r * 0.6, 0.45),
      new Vector3(home.x, home.y, 0.4),
    ],
    false,
    'centripetal',
  )
}

function Invoice({ mode, progress, still, anchor, arrive = false }: Omit<Props, 'onReady' | 'sky'>) {
  const print = useMemo(() => invoiceTexture(), [])
  useEffect(() => () => print.dispose(), [print])
  const plane = useRef<Group>(null)
  const [entrance] = useState(() => arrive && !still && !arrived)
  const arriving = useRef(entrance)
  const fold = useRef(still ? 1 : 0)
  const flight = useRef<{ curve: CatmullRomCurve3; leave: CatmullRomCurve3; start: number; landed?: number } | null>(null)
  const [route] = useState(() => {
    const shape = new BufferGeometry()
    shape.setAttribute('position', new BufferAttribute(new Float32Array(ROUTE_POINTS * 3), 3))
    shape.setDrawRange(0, 0)
    const line = new Line(shape, new LineDashedMaterial({ color: themeColor('teal'), dashSize: 0.07, gapSize: 0.06, transparent: true }))
    line.frustumCulled = false
    return line
  })
  // Changed on every frame, so it is held like the plane.
  const trail = useRef(route)
  useEffect(
    () => () => {
      route.geometry.dispose()
      ;(route.material as LineDashedMaterial).dispose()
    },
    [route],
  )
  const pointer = useRef({ x: 0, y: 0 })
  const roll = useRef(0)
  const born = useRef<number | null>(null)
  const placed = useRef(false)
  const { gl, viewport, invalidate } = useThree()

  useEffect(() => {
    if (still) return
    const follow = ({ clientX, clientY }: PointerEvent) => {
      pointer.current = { x: clientX / innerWidth - 0.5, y: clientY / innerHeight - 0.5 }
    }
    addEventListener('pointermove', follow, { passive: true })
    return () => removeEventListener('pointermove', follow)
  }, [still])
  // Without movement, frames are drawn only on request.
  useEffect(() => invalidate(), [mode, progress, invalidate])

  useFrame(({ clock }, delta) => {
    if (!anchor.current || !plane.current) return
    const step = Math.min(delta, 0.05)
    const now = clock.elapsedTime
    born.current ??= now
    const ease = (from: number, to: number, speed: number) => (still ? to : damp(from, to, speed, step))

    const canvas = gl.domElement.getBoundingClientRect()
    const box = anchor.current.getBoundingClientRect()
    const unit = viewport.width / canvas.width
    const home = {
      x: (box.x + box.width / 2 - canvas.x - canvas.width / 2) * unit,
      y: -(box.y + box.height / 2 - canvas.y - canvas.height / 2) * unit,
      size: Math.min(box.width, box.height * 1.15) * unit,
    }

    const { position, quaternion, scale } = plane.current
    const line = trail.current
    const ink = line.material as LineDashedMaterial
    if (flight.current?.landed !== undefined) {
      // The route fades once the plane is home.
      ink.opacity = 0.6 * (1 - clamp((now - flight.current.landed) / 1.2, 0, 1))
      line.visible = ink.opacity > 0
    }
    // First the sheet folds itself where it is (below); once it is a plane, it leaves to the right and comes back.
    const folding = now - born.current - 0.5 - FOLD_SECONDS
    if (arriving.current && folding > HOLD_SECONDS) {
      const view = { x: viewport.width / 2, y: viewport.height / 2 }
      if (!flight.current) {
        const curve = flightPath(home, view)
        const points = line.geometry.getAttribute('position') as BufferAttribute
        curve.getSpacedPoints(ROUTE_POINTS - 1).forEach((point, index) => points.setXYZ(index, point.x, point.y, point.z))
        points.needsUpdate = true
        line.computeLineDistances()
        const exit = curve.points[0]
        const leave = new CatmullRomCurve3(
          [position.clone(), new Vector3(home.x + home.size * 0.45, Math.min(view.y - home.size * 0.2, home.y + home.size * 0.4), 0.8), exit.clone()],
          false,
          'centripetal',
        )
        flight.current = { curve, leave, start: now }
      }
      const { curve, leave, start } = flight.current
      const out = clamp((now - start) / LEAVE_SECONDS, 0, 1)
      const along = clamp((now - start - LEAVE_SECONDS) / ARRIVE_SECONDS, 0, 1)
      // Out: slow off its place, fast off the edge. Back: fast in from the edge, slow into the last turn.
      const way = out < 1 ? leave : curve
      const at = out < 1 ? out ** 2 : 1 - (1 - along) ** 2.4
      position.copy(way.getPointAt(at))
      scale.setScalar(home.size * 0.52 * (out < 1 ? 1 + 0.12 * at : 1 + 0.12 * (1 - at)))
      const forward = way.getTangentAt(at)
      const bend = way.getTangentAt(Math.min(1, at + 0.02)).sub(forward)
      const banked = heading(forward, new Vector3(0, 0.35, 0.9).addScaledVector(bend, 3))
      if (out < 1) quaternion.slerp(banked, 1 - Math.exp(-9 * step))
      else quaternion.copy(banked.slerp(CRUISE, MathUtils.smootherstep(at, 0.8, 1)))
      plane.current.children.forEach((side) => side.rotation.set(0, 0, 0))
      ink.opacity = 0.6
      line.geometry.setDrawRange(0, out < 1 ? 0 : Math.round(at * ROUTE_POINTS))
      if (along === 1) {
        arriving.current = false
        arrived = true
        flight.current.landed = now
      }
      return
    }

    // The first thing anyone sees: a sheet becomes a plane. After that the page decides.
    const unfolding = mode === 'open' ? 0 : mode === 'sending' ? progress : 1
    const opening = clamp((now - born.current - 0.5) / FOLD_SECONDS, 0, 1)
    fold.current = mode === 'rest' && opening < 1 && !still ? Math.max(fold.current, opening) : ease(fold.current, unfolding, mode === 'sending' ? 7 : 3.4)

    const flying = clamp((fold.current - 0.55) / 0.45, 0, 1)
    const bob = still ? 0 : Math.sin(now * 1.1) * 0.07 * flying
    const gone = mode === 'gone'
    const speed = gone ? 1.7 : 4
    if (!placed.current) {
      placed.current = true
      position.set(home.x, home.y, 0.4)
      scale.setScalar(home.size * 0.55)
      quaternion.copy(still ? CRUISE : SHEET)
    }
    position.x = ease(position.x, gone ? home.x + viewport.width : home.x + pointer.current.x * 0.22, speed)
    position.y = ease(position.y, gone ? home.y + viewport.height * 0.9 : home.y + bob - pointer.current.y * 0.16, speed)
    // A folded plane is long and thin, so it gets a little less room than the flat sheet.
    scale.setScalar(ease(scale.x, home.size * (0.62 - flying * 0.1), 4))

    const aim = SHEET.clone().slerp(gone ? CLIMB : CRUISE, flying)
    // It leans into the direction of the pointer, and rolls over once every eleven seconds.
    const turn = (now - born.current + 3) % 11
    roll.current = mode === 'rest' && flying === 1 && turn > 9.8 ? MathUtils.smootherstep(turn, 9.8, 11) * Math.PI * 2 : 0
    aim.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), pointer.current.x * 0.7 * flying))
    if (still) quaternion.copy(aim)
    else quaternion.slerp(aim, 1 - Math.exp(-5 * step))
    plane.current.children.forEach((side) => side.rotation.set(0, roll.current, 0))
  })
  return (
    <>
      <Plane ref={plane} fold={fold} print={print} />
      {entrance && <primitive object={route} />}
    </>
  )
}

/** Circuits of the small planes, in shares of the picture's half width and half height. Colours are names in the scheme. */
const CIRCUITS: { points: [number, number, number][]; seconds: number; start: number; size: number; color: string }[] = [
  { points: [[-1.3, -0.5, 0], [-0.3, -0.1, 0.5], [0.5, 0.75, 0.2], [1.4, 0.5, 0], [1.5, 1.5, -0.4], [-1.4, 1.5, -0.4]], seconds: 17, start: 0.02, size: 0.5, color: 'hero-ink' },
  { points: [[1.35, -0.2, 0], [0.75, -0.75, 0.4], [0.1, -0.55, 0.2], [-0.5, -1.5, 0], [1.5, -1.6, 0]], seconds: 14, start: 0.12, size: 0.42, color: 'teal' },
  { points: [[-1.4, 0.9, 0], [-0.4, 0.78, 0.2], [0.3, 0.3, 0.1], [1.4, -0.65, 0], [1.6, -1.6, 0], [-1.6, -1.6, 0]], seconds: 21, start: 0.2, size: 0.36, color: 'accent' },
]

function Traffic({ points, seconds, start, size, color, area }: (typeof CIRCUITS)[number] & { area: Area }) {
  const plane = useRef<Group>(null)
  const fold = useRef(1)
  const way = useMemo(
    () =>
      new CatmullRomCurve3(
        points.map(([x, y, z]) => new Vector3(area.x + (x * area.width) / 2, area.y + (y * area.height) / 2, z)),
        true,
        'centripetal',
      ),
    [points, area],
  )
  // Outside their area the small planes are cut off, so they never cross the form.
  const clip = useMemo(
    () => [
      new Cut(new Vector3(-1, 0, 0), area.x + area.width / 2),
      new Cut(new Vector3(1, 0, 0), -(area.x - area.width / 2)),
      new Cut(new Vector3(0, -1, 0), area.y + area.height / 2),
      new Cut(new Vector3(0, 1, 0), -(area.y - area.height / 2)),
    ],
    [area],
  )
  useFrame(({ clock }) => {
    const at = (start + clock.elapsedTime / seconds) % 1
    const forward = way.getTangentAt(at)
    // Planes lean into a curve.
    const bend = way.getTangentAt((at + 0.02) % 1).sub(forward)
    plane.current!.position.copy(way.getPointAt(at))
    plane.current!.quaternion.copy(heading(forward, new Vector3(0, 0.45, 0.9).addScaledVector(bend, 3)))
  })
  return <Plane ref={plane} fold={fold} color={themeColor(color)} clip={clip} scale={size * Math.min(1, area.width / 5)} />
}

/** The small planes, inside the element given as their sky, or the whole picture. */
function Skyway({ sky }: { sky?: RefObject<HTMLElement | null> }) {
  const { gl, viewport, size } = useThree()
  const whole = useMemo(() => ({ x: 0, y: 0, width: viewport.width, height: viewport.height }), [viewport.width, viewport.height])
  const [inside, setInside] = useState<Area | null>(null)
  useEffect(() => {
    const element = sky?.current
    if (!element) return
    const measure = () => {
      const canvas = gl.domElement.getBoundingClientRect()
      const box = element.getBoundingClientRect()
      if (!canvas.width) return
      const unit = viewport.width / canvas.width
      setInside({
        x: (box.x + box.width / 2 - canvas.x - canvas.width / 2) * unit,
        y: -(box.y + box.height / 2 - canvas.y - canvas.height / 2) * unit,
        width: box.width * unit,
        height: box.height * unit,
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [sky, gl, viewport.width, size.width, size.height])
  const area = sky ? inside : whole
  if (!area) return null
  return CIRCUITS.map((circuit) => <Traffic key={circuit.color} {...circuit} area={area} />)
}

export default function PaperScene({ onReady, sky, ...props }: Props) {
  // Off the screen there is nothing to draw.
  const box = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={box} className="absolute inset-0">
      <Canvas
        flat
        shadows="percentage"
        dpr={[1, 1.75]}
        frameloop={props.still ? 'demand' : visible ? 'always' : 'never'}
        camera={{ fov: 24, position: [0, 0, 11] }}
        gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
        onCreated={({ gl }) => {
          gl.localClippingEnabled = true
          onReady()
        }}
        // The page scrolls and takes files; the scene only listens to the window.
        style={{ pointerEvents: 'none' }}
      >
        <ambientLight intensity={1.7} color="#e8f6ff" />
        <directionalLight
          position={[-3.2, 5, 7]}
          intensity={2.1}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0006}
          shadow-normalBias={0.012}
          shadow-camera-left={-7}
          shadow-camera-right={7}
          shadow-camera-top={5}
          shadow-camera-bottom={-5}
        />
        {/* The page itself: it only shows the shadows that fall on it. */}
        <mesh position-z={-1.1} receiveShadow>
          <planeGeometry args={[40, 24]} />
          <shadowMaterial color="#000" opacity={props.arrive ? 0.1 : 0.22} />
        </mesh>
        <Invoice {...props} />
        {/* Standing still, the small planes would only cover the page. */}
        {!props.still && <Skyway sky={sky} />}
      </Canvas>
    </div>
  )
}
