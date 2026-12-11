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
            background: '#0f172a',
            color: '#fff',
            border: '1px solid #33415f',
            borderRadius: '14px',
            fontFamily: 'inherit',
            fontSize: '1rem',
          },
        }}
      />
    </MotionConfig>
  )
}
