import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { startAppUpdates } from './lib/appUpdate'
import { installSecretDebug } from './lib/secretDebug'
import './index.css'
import App from './App.tsx'

startAppUpdates()
installSecretDebug()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
