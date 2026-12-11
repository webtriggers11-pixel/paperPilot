import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { CatmullRomCurve3, type Group, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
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
  onReady: () => void
}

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

function Invoice({ mode, progress, still, anchor }: Omit<Props, 'onReady'>) {
  const print = useMemo(() => invoiceTexture(), [])
  useEffect(() => () => print.dispose(), [print])
  const plane = useRef<Group>(null)
  const fold = useRef(still ? 1 : 0)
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

    // The first thing anyone sees: a sheet becomes a plane. After that the page decides.
    const unfolding = mode === 'open' ? 0 : mode === 'sending' ? progress : 1
    const opening = clamp((now - born.current - 0.5) / FOLD_SECONDS, 0, 1)
    fold.current = mode === 'rest' && opening < 1 && !still ? Math.max(fold.current, opening) : ease(fold.current, unfolding, mode === 'sending' ? 7 : 3.4)

    const flying = clamp((fold.current - 0.55) / 0.45, 0, 1)
    const { position, quaternion, scale } = plane.current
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
  return <Plane ref={plane} fold={fold} print={print} />
}

/** Circuits of the small planes, in shares of the picture's half width and half height. Colours are names in the scheme. */
const CIRCUITS: { points: [number, number, number][]; seconds: number; start: number; size: number; color: string }[] = [
  { points: [[-1.3, -0.5, 0], [-0.3, -0.1, 0.5], [0.5, 0.75, 0.2], [1.4, 0.5, 0], [1.5, 1.5, -0.4], [-1.4, 1.5, -0.4]], seconds: 17, start: 0.02, size: 0.5, color: 'hero-ink' },
  { points: [[1.35, -0.2, 0], [0.75, -0.75, 0.4], [0.1, -0.55, 0.2], [-0.5, -1.5, 0], [1.5, -1.6, 0]], seconds: 14, start: 0.12, size: 0.42, color: 'teal' },
  { points: [[-1.4, 0.9, 0], [-0.4, 0.78, 0.2], [0.3, 0.3, 0.1], [1.4, -0.65, 0], [1.6, -1.6, 0], [-1.6, -1.6, 0]], seconds: 21, start: 0.2, size: 0.36, color: 'accent' },
]

function Traffic({ points, seconds, start, size, color }: (typeof CIRCUITS)[number]) {
  const plane = useRef<Group>(null)
  const fold = useRef(1)
  const { width, height } = useThree(({ viewport }) => viewport)
  const way = useMemo(
    () => new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3((x * width) / 2, (y * height) / 2, z)), true, 'centripetal'),
    [points, width, height],
  )
  useFrame(({ clock }) => {
    const at = (start + clock.elapsedTime / seconds) % 1
    const forward = way.getTangentAt(at)
    // Planes lean into a curve.
    const bend = way.getTangentAt((at + 0.02) % 1).sub(forward)
    plane.current!.position.copy(way.getPointAt(at))
    plane.current!.quaternion.copy(heading(forward, new Vector3(0, 0.45, 0.9).addScaledVector(bend, 3)))
  })
  return <Plane ref={plane} fold={fold} color={themeColor(color)} scale={size * Math.min(1, width / 5)} />
}

export default function PaperScene({ onReady, ...props }: Props) {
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
        onCreated={onReady}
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
          <shadowMaterial color="#000" opacity={0.22} />
        </mesh>
        <Invoice {...props} />
        {/* Standing still, the small planes would only cover the page. */}
        {!props.still && CIRCUITS.map((circuit) => <Traffic key={circuit.color} {...circuit} />)}
      </Canvas>
    </div>
  )
}
