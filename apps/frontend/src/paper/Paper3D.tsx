import { useReducedMotion } from 'motion/react'
import { Component, lazy, type ReactNode, type RefObject, Suspense, useState } from 'react'
import { useTheme } from '../ui/theme'
import type { SceneMode } from './PaperScene'

// The sheets carry text, so their font has to be there before they are drawn.
const PaperScene = lazy(async () => {
  const scene = import('./PaperScene')
  await document.fonts.load('700 58px B612').catch(() => {})
  return scene
})

let supported: boolean | undefined
function canDraw3D() {
  try {
    supported ??= !!document.createElement('canvas').getContext('webgl2')
  } catch {
    supported = false
  }
  return supported
}

/** A picture is never worth a broken page. */
class OrFlat extends Component<{ flat: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.flat : this.props.children
  }
}

type Props = {
  mode?: SceneMode
  progress?: number
  /** What the plane hovers over. */
  anchor: RefObject<HTMLElement | null>
  /** Where the small planes fly; the whole picture without it. */
  sky?: RefObject<HTMLElement | null>
  /** Once folded, leave to the right and fly back in from the right edge, once. */
  arrive?: boolean
  className?: string
  flat?: ReactNode
}

/** The invoice that folds into a plane. Where that cannot be drawn, `flat` is shown instead. */
export function Paper3D({ mode = 'rest', progress = 0, anchor, sky, arrive = false, className = '', flat = null }: Props) {
  const still = useReducedMotion() ?? false
  const { key } = useTheme()
  const [ready, setReady] = useState(false)
  if (!canDraw3D()) return flat
  return (
    <OrFlat flat={flat}>
      <div aria-hidden className={`pointer-events-none transition-opacity duration-300 ${ready ? '' : 'opacity-0'} ${className}`}>
        <Suspense>
          <PaperScene key={key} mode={mode} progress={progress} anchor={anchor} sky={sky} arrive={arrive} still={still} onReady={() => setReady(true)} />
        </Suspense>
      </div>
    </OrFlat>
  )
}
