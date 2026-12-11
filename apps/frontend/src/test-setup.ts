import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { MotionGlobalConfig } from 'motion/react'
import { toast } from 'sonner'
import { afterEach } from 'vitest'

// happy-dom has no layout and an incomplete Web Animations API: jump to the end of every animation.
MotionGlobalConfig.skipAnimations = true

afterEach(() => {
  cleanup()
  toast.dismiss() // messages live outside React and would show up in the next test
})
