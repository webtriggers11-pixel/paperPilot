import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { AdditiveBlending, type BufferAttribute, type Group, MathUtils, type Points } from 'three'
import { type Light, type Pose, Sheet, SHEET_HEIGHT, SHEET_WIDTH } from './Sheet'
import { invoiceTexture, SAMPLES } from './texture'

/** `rest`: drifting sheets. `open`: they part for a file held over them. `sending`: the light shows the progress. `sample`: one sheet to look at, the others far behind it. `backdrop`: all of them at the sides, behind a form. */
export type SceneMode = 'rest' | 'open' | 'sending' | 'sample' | 'backdrop'
type Props = { mode: SceneMode; progress: number; still: boolean; onReady: () => void }

const pose = (x: number, y: number, z: number, tiltX: number, tiltY: number, turn: number): Pose => ({
  position: [x, y, z],
  rotation: [tiltX, tiltY, turn],
})
/** The first sheet is the one in front. */
const POSES: Record<SceneMode, Pose[]> = {
  rest: [
    pose(0, 0, 0.7, -0.16, -0.36, 0.07),
    pose(-1.5, 0.35, -0.9, -0.1, 0.5, 0.24),
    pose(1.65, -0.2, -0.8, -0.2, -0.62, -0.2),
    pose(-2.5, -0.9, -2.6, 0.2, 0.7, -0.3),
    pose(2.7, 1.2, -2.8, 0.1, -0.5, 0.35),
  ],
  sample: [
    pose(-0.62, -0.1, 0.9, -0.1, 0.3, 0.06),
    pose(1.9, -0.2, -3.4, -0.1, -0.5, -0.3),
    pose(2.3, -1.9, -2.6, -0.2, -0.6, 0.25),
    pose(-2.9, -1.4, -3.6, 0.2, 0.7, -0.3),
    pose(0.6, -2.2, -4.4, 0.1, -0.5, 0.35),
  ],
  backdrop: [
    pose(-2.75, -0.15, -0.4, -0.12, 0.5, 0.12),
    pose(2.8, 0.45, -0.9, -0.1, -0.55, -0.16),
    pose(3.5, -1.7, -2.6, -0.2, -0.6, 0.3),
    pose(-3.7, 1.7, -3.2, 0.1, 0.6, -0.3),
    pose(-3.3, -2.5, -3.4, 0.2, 0.6, 0.35),
  ],
  open: [
    pose(0, -0.65, 1, -0.75, 0, 0),
    pose(-1.95, 0.35, -1, -0.1, 0.75, 0.38),
    pose(2.0, 0.2, -1, -0.1, -0.75, -0.38),
    pose(-2.6, -0.9, -2.8, 0.2, 0.9, -0.2),
    pose(2.7, 1.1, -3, 0.1, -0.8, 0.2),
  ],
  sending: [
    pose(0, 0, 1.3, -0.04, -0.1, 0),
    pose(-2.3, 0.4, -2.4, -0.1, 0.6, 0.3),
    pose(2.3, -0.2, -2.4, -0.2, -0.6, -0.3),
    pose(-3, -1, -3.8, 0.2, 0.7, -0.3),
    pose(3, 1.3, -3.8, 0.1, -0.5, 0.35),
  ],
}

const { damp, clamp } = MathUtils
const SPARKS = 90

/** Points of light that rise off the paper where it is being read. */
function Sparks({ light, still }: { light: RefObject<Light>; still: boolean }) {
  const points = useRef<Points>(null)
  const { positions, speeds } = useMemo(() => {
    const random = MathUtils.seededRandom
    return {
      positions: new Float32Array(SPARKS * 3).fill(-99),
      speeds: Array.from({ length: SPARKS }, () => ({ life: random() * 2.4, up: 0.25 + random() * 0.6, out: 0.5 + random() * 1.1, side: random() - 0.5 })),
    }
  }, [])
  useFrame((_, delta) => {
    if (still) return
    const place = points.current!.geometry.getAttribute('position') as BufferAttribute
    const step = Math.min(delta, 0.05)
    speeds.forEach((spark, index) => {
      spark.life -= step
      if (spark.life <= 0) {
        if (light.current.glow < 0.4) return
        spark.life = 1.2 + (index % 7) * 0.2
        place.setXYZ(index, (MathUtils.seededRandom() - 0.5) * SHEET_WIDTH, (light.current.scan - 0.5) * SHEET_HEIGHT, 0.25)
        return
      }
      place.setXYZ(index, place.getX(index) + spark.side * step * 0.6, place.getY(index) + spark.up * step, place.getZ(index) + spark.out * step)
    })
    place.needsUpdate = true
  })
  return (
    <points ref={points} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.035} color="#5eead4" transparent opacity={0.85} depthWrite={false} blending={AdditiveBlending} />
    </points>
  )
}

function Stage({ mode, progress, still, onReady }: Props) {
  const textures = useMemo(() => SAMPLES.map(invoiceTexture), [])
  useEffect(() => () => textures.forEach((texture) => texture.dispose()), [textures])
  const all = useRef<Group>(null)
  const light = useRef<Light>({ scan: 1.2, glow: 0 })
  const pointer = useRef({ x: 0, y: 0 })
  const { size, invalidate } = useThree()
  const ready = useRef(false)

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
    if (!ready.current) {
      ready.current = true
      onReady()
    }
    const step = Math.min(delta, 0.05)
    const { rotation } = all.current!
    rotation.y = damp(rotation.y, pointer.current.x * 0.42, 3, step)
    rotation.x = damp(rotation.x, pointer.current.y * 0.24, 3, step)

    const now = light.current
    if (mode === 'sending') {
      now.glow = still ? 1 : damp(now.glow, 1, 6, step)
      now.scan = still ? 1 - progress : damp(now.scan, 1 - progress, 6, step)
    } else if (mode === 'open' || still) {
      now.glow = still ? 0.9 : damp(now.glow, 0, 6, step)
      if (still) now.scan = 0.42
    } else {
      // Every seven seconds the light passes once, from top to bottom.
      const pass = clamp(((clock.elapsedTime + 4.4) % 7) / 3.2, 0, 1)
      now.scan = 1.06 - pass * 1.12
      now.glow = Math.sin(pass * Math.PI) ** 0.35 || 0
    }
  })

  return (
    <group ref={all} scale={Math.min(1, (size.width / size.height) * 0.78)}>
      {POSES[mode].map((pose, index) => (
        <Sheet
          key={index}
          texture={textures[index % textures.length]}
          pose={pose}
          seed={index}
          still={still}
          light={index === 0 ? light : undefined}
        />
      ))}
      <Sparks light={light} still={still} />
    </group>
  )
}

export default function PaperScene(props: Props) {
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
        shadows="variance"
        dpr={[1, 1.75]}
        frameloop={props.still ? 'demand' : visible ? 'always' : 'never'}
        camera={{ fov: 30, position: [0, 0, 8.6] }}
        gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
        // The page scrolls and drops files; the scene only listens to the window.
        style={{ pointerEvents: 'none' }}
      >
        <fog attach="fog" args={['#0f2230', 8.4, 13.5]} />
        <ambientLight intensity={1.5} color="#dbe7f5" />
        <directionalLight
          position={[-2.5, 4, 6]}
          intensity={2}
          castShadow
          shadow-intensity={0.45}
          shadow-mapSize={[1024, 1024]}
          shadow-radius={9}
          shadow-blurSamples={16}
          shadow-bias={-0.002}
          shadow-normalBias={0.04}
          shadow-camera-left={-5}
          shadow-camera-right={5}
          shadow-camera-top={5}
          shadow-camera-bottom={-5}
        />
        <pointLight position={[3, -2, 3]} intensity={14} color="#2dd4bf" />
        <Stage {...props} />
      </Canvas>
    </div>
  )
}
