import { useFrame } from '@react-three/fiber'
import { type ComponentProps, type RefObject, useEffect, useMemo, useRef } from 'react'
import { BackSide, BufferAttribute, BufferGeometry, FrontSide, type Group, type Plane as Cut, type Texture } from 'three'
import { foldInto, UVS, VERTICES } from './fold'

type Props = Omit<ComponentProps<'group'>, 'ref'> & {
  ref: RefObject<Group | null>
  /** 0 is a flat sheet, 1 a plane. Read on every frame. */
  fold: RefObject<number>
  /** Print on the upper side of the paper. */
  print?: Texture
  color?: string
  /** Planes beyond which the paper is not drawn. */
  clip?: Cut[]
}

/** One sheet of paper. Its nose points to +y and its upper side to +z. */
export function Plane({ ref, fold, print, color = '#fff', clip, ...group }: Props) {
  const geometry = useMemo(() => {
    const shape = new BufferGeometry()
    shape.setAttribute('position', new BufferAttribute(new Float32Array(VERTICES * 3), 3))
    shape.setAttribute('uv', new BufferAttribute(UVS, 2))
    return shape
  }, [])
  useEffect(() => () => geometry.dispose(), [geometry])

  const shown = useRef(-1)
  useFrame(() => {
    if (Math.abs(shown.current - fold.current) < 1e-4) return
    shown.current = fold.current
    const position = geometry.getAttribute('position') as BufferAttribute
    foldInto(position.array as Float32Array, fold.current)
    position.needsUpdate = true
    // No shared corners, so every face keeps its own flat shade and the creases stay sharp.
    geometry.computeVertexNormals()
  })

  return (
    <group ref={ref} {...group}>
      <mesh geometry={geometry} castShadow receiveShadow frustumCulled={false}>
        <meshStandardMaterial key={print?.uuid} map={print} color={print ? '#fff' : color} roughness={0.9} side={FrontSide} clippingPlanes={clip} clipShadows />
      </mesh>
      <mesh geometry={geometry} receiveShadow frustumCulled={false}>
        <meshStandardMaterial color={color} roughness={0.9} side={BackSide} clippingPlanes={clip} clipShadows />
      </mesh>
    </group>
  )
}
