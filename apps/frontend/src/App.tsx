import { MotionConfig } from 'motion/react'
import { useState } from 'react'
import { RouterProvider } from 'react-router/dom'
import { Toaster } from 'sonner'
import type { createBrowserRouter } from 'react-router'

export default function App({ createRouter }: { createRouter: () => ReturnType<typeof createBrowserRouter> }) {
  const [router] = useState(createRouter)
  return (
    // "user": people who asked their system for less motion get the end state at once.
    <MotionConfig reducedMotion="user">
      <RouterProvider router={router} />
      <Toaster
        position="bottom-right"
        toastOptions={{
          style: {
            background: 'var(--color-board)',
            color: '#fff',
            border: '1px solid rgb(255 255 255 / 0.12)',
            borderRadius: 0,
            fontFamily: 'inherit',
            fontSize: '1rem',
          },
        }}
      />
    </MotionConfig>
  )
}
