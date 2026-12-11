import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { MotionGlobalConfig } from 'motion/react'
import { toast } from 'sonner'
import { afterEach, beforeAll, vi } from 'vitest'

// happy-dom has no layout and an incomplete Web Animations API: jump to the end of every animation.
MotionGlobalConfig.skipAnimations = true

// The rolling digits are a custom element that happy-dom cannot run. Screen readers get plain text beside them.
vi.mock('@number-flow/react', () => ({ default: () => null }))

// Pages that ship separately are compiled on first use, which on a busy machine outlasts a test's patience.
beforeAll(() => Promise.all([import('./admin/Admin'), import('./client/InvoicePage')]), 30_000)

afterEach(() => {
  cleanup()
  toast.dismiss() // messages live outside React and would show up in the next test
})
