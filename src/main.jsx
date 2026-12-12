import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles/index.js'
import App from './App.jsx'
import { StoreProvider } from './lib/store.jsx'
import { CloudProvider } from './lib/cloud.jsx'

createRoot(document.getElementById('root')).render(
  <StoreProvider>
    <CloudProvider>
      <App />
    </CloudProvider>
  </StoreProvider>,
)

// Hosted edition only: installable app and offline use. The service worker and the manifest
// are written by the website build one folder above the workspace. The single-file edition
// already works offline from disk and registers nothing.
if (import.meta.env.PROD && import.meta.env.MODE !== 'single' && /^https?:$/.test(window.location.protocol)) {
  const link = document.createElement('link')
  link.rel = 'manifest'
  link.href = '../manifest.webmanifest'
  document.head.appendChild(link)
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => {}) })
  }
}
