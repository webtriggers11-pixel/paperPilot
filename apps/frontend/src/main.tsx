import '@fontsource-variable/schibsted-grotesk/wght.css'
import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter } from 'react-router'
import App from './App'
import { routes } from './routes'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App createRouter={() => createBrowserRouter(routes)} />
  </StrictMode>,
)
