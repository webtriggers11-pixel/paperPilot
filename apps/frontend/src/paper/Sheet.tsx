import { useFrame } from '@react-three/fiber'
import { type RefObject, useEffect, useMemo, useRef } from 'react'
import { AdditiveBlending, DoubleSide, type Group, MathUtils, type Mesh, MeshStandardMaterial, type PlaneGeometry, ShaderMaterial, type Texture } from 'three'

export const SHEET_WIDTH = 2.1
export const SHEET_HEIGHT = SHEET_WIDTH * Math.SQRT2

export type Pose = { position: [number, number, number]; rotation: [number, number, number] }
/** Read on every frame, so changing it draws nothing again in React. */
export type Light = { scan: number; glow: number }

type Props = {
  texture: Texture
  pose: Pose
  seed: number
  still: boolean
  light?: RefObject<Light>
}

/** A moving surface needs its normals recalculated, or the light on it would stay flat. */
const WAVE = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  float wave(vec2 p) {
    return 0.085 * sin(p.x * 1.5 + p.y * 0.6 + uTime * 0.8 + uSeed)
         + 0.05 * sin(p.y * 1.9 - uTime * 0.6 + uSeed * 2.0)
         + 0.045 * p.x * p.x;
  }
`

const { damp } = MathUtils

/** One sheet of paper that bends, drifts and glides to its pose. With a `light`, it can be scanned. */
export function Sheet({ texture, pose, seed, still, light }: Props) {
  const group = useRef<Group>(null)
  const surface = useRef<Mesh<PlaneGeometry, MeshStandardMaterial>>(null)
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uSeed: { value: seed }, uScan: { value: 1.2 }, uGlow: { value: 0 } }),
    [seed],
  )
  const paper = useMemo(() => {
    const material = new MeshStandardMaterial({ map: texture, roughness: 0.78, side: DoubleSide, userData: uniforms })
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${WAVE}`)
        .replace(
          '#include <beginnormal_vertex>',
          `float e = 0.02;
           vec3 objectNormal = normalize(vec3(
             wave(position.xy - vec2(e, 0.0)) - wave(position.xy + vec2(e, 0.0)),
             wave(position.xy - vec2(0.0, e)) - wave(position.xy + vec2(0.0, e)),
             2.0 * e));`,
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = position;\ntransformed.z += wave(position.xy);')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uScan;\nuniform float uGlow;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float above = vMapUv.y - uScan;
           float line = exp(-above * above * 5000.0);
           float trail = step(0.0, above) * smoothstep(0.34, 0.0, above);
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.46, 0.95, 0.87), trail * uGlow);
           totalEmissiveRadiance += uGlow * line * vec3(0.45, 0.95, 0.86);`,
        )
    }
    return material
  }, [texture, uniforms])
  const beam = useMemo(
    () =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uGlow: uniforms.uGlow },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          uniform float uGlow;
          void main() {
            float y = (vUv.y - 0.5) * 2.0;
            float ends = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
            vec3 color = vec3(0.92, 1.0, 0.98) * exp(-y * y * 1400.0) + vec3(0.1, 0.78, 0.68) * exp(-y * y * 14.0) * 0.5;
            color *= ends * uGlow;
            // The page shows through the canvas, so darkness has to be transparent, not black.
            float strength = max(max(color.r, color.g), max(color.b, 0.0001));
            gl_FragColor = vec4(color / strength, min(strength, 1.0));
          }`,
      }),
    [uniforms],
  )
  useEffect(() => () => paper.dispose(), [paper])
  useEffect(() => () => beam.dispose(), [beam])
  const beamGroup = useRef<Group>(null)

  useFrame(({ clock }, delta) => {
    const now = still ? 4 : clock.elapsedTime
    const step = Math.min(delta, 0.05)
    const { uTime, uScan, uGlow } = surface.current!.material.userData
    uTime.value = now
    const { position, rotation } = group.current!
    const drift = still ? 0 : Math.sin(now * 0.55 + seed * 3) * 0.07
    const ease = (from: number, to: number) => (still ? to : damp(from, to, 4.2, step))
    position.set(ease(position.x, pose.position[0]), ease(position.y, pose.position[1] + drift), ease(position.z, pose.position[2]))
    rotation.set(ease(rotation.x, pose.rotation[0]), ease(rotation.y, pose.rotation[1]), ease(rotation.z, pose.rotation[2] + drift * 0.22))
    if (light?.current) {
      uScan.value = light.current.scan
      uGlow.value = light.current.glow
      beamGroup.current!.position.y = (light.current.scan - 0.5) * SHEET_HEIGHT
    }
  })

  return (
    // Starts below the picture and glides up; `seed` spreads the arrivals.
    <group ref={group} position={still ? pose.position : [pose.position[0] * 0.3, -5 - seed * 1.4, pose.position[2]]} rotation={[0.9, 0, pose.rotation[2] * 3]}>
      <mesh ref={surface} material={paper} castShadow receiveShadow>
        <planeGeometry args={[SHEET_WIDTH, SHEET_HEIGHT, 32, 44]} />
      </mesh>
      {light && (
        <group ref={beamGroup}>
          <mesh material={beam} position-z={0.2}>
            <planeGeometry args={[SHEET_WIDTH * 1.34, 1.1]} />
          </mesh>
        </group>
      )}
    </group>
  )
}
