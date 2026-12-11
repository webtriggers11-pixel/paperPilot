import '@fontsource-variable/anybody/wdth.css'
import '@fontsource/b612/400.css'
import '@fontsource/b612/700.css'
import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import App from './App'
import { routes } from './routes'
import { applyStoredTheme } from './ui/theme'

applyStoredTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App createRouter={() => createBrowserRouter(routes)} />
  </StrictMode>,
)
