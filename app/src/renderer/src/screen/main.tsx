// The player screen's page. It imports nothing from dm/ and never uses window.api: it draws what the
// screen preload hands it and nothing else.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ScreenApp } from './ScreenApp'
import './screen.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ScreenApp />
  </StrictMode>
)
