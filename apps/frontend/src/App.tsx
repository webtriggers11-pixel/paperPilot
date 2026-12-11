import { useEffect, useState } from 'react'
import { get } from './api/client'

type ApiState = 'checking' | 'connected' | 'unreachable'

const LABELS: Record<ApiState, string> = {
  checking: 'Checking the API…',
  connected: 'API connected',
  unreachable: 'API unreachable',
}

export default function App() {
  const [api, setApi] = useState<ApiState>('checking')

  useEffect(() => {
    const controller = new AbortController()
    get('/health/live', controller.signal).then(
      () => setApi('connected'),
      () => {
        if (!controller.signal.aborted) setApi('unreachable')
      },
    )
    return () => controller.abort()
  }, [])

  return (
    <main>
      <h1>PaperPilot</h1>
      <p role="status">{LABELS[api]}</p>
    </main>
  )
}
