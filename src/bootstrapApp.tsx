import React, { useEffect, useLayoutEffect } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { capturePrerenderedArticle } from './content/prerenderedArticle'
import { getRouteView, preloadViewsForPath } from './views/deferredViews'

/**
 * The app itself, loaded by src/main.tsx: at once on the playground and the
 * other app routes, on first input over a prerendered content page.
 */

/** Resolves after the tree above it has committed and run its effects. */
const OnCommit: React.FC<{ onCommit: () => void }> = ({ onCommit }) => {
  useLayoutEffect(() => {
    // The sheet is ready, but applying it before the shell swap restyles
    // the entire static catalog in addition to the mounted page.
    for (const link of document.querySelectorAll('link[data-deferred-stylesheet][media="not all"]')) {
      link.removeAttribute('media')
    }
  }, [])
  useEffect(onCommit, [onCommit])
  return null
}

const STYLESHEET_TIMEOUT_MS = 10000

/**
 * The full stylesheet arrives as a preload that public/theme-init.js applies
 * (scripts/critical-css.js); the page's inline CSS covers only its static
 * first frame, so React waits for the full stylesheet to load.
 */
const waitForDeferredStylesheets = (): Promise<void> => {
  const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[data-deferred-stylesheet]'))
  return Promise.all(links.map(link => new Promise<void>((resolve) => {
    const applied = () => link.rel === 'stylesheet' && link.sheet !== null
    if (applied()) {
      resolve()
      return
    }
    // theme-init.js normally applies the preload on arrival. A stale cached copy
    // of that script, or a load event that fired before it listened, would leave
    // the page unstyled until the timeout; applying it here is idempotent, and the
    // browser reuses the preloaded response.
    if (link.rel === 'preload') link.rel = 'stylesheet'
    const timer = window.setTimeout(done, STYLESHEET_TIMEOUT_MS)
    function done() {
      window.clearTimeout(timer)
      link.removeEventListener('load', check)
      link.removeEventListener('error', done)
      resolve()
    }
    function check() {
      if (applied()) done()
    }
    link.addEventListener('load', check)
    link.addEventListener('error', done)
  }))).then(() => undefined)
}

/**
 * Fetches the view chunks the current route renders first and the full
 * stylesheet, then returns the function that mounts. The mount replaces the
 * static HTML with the finished view in one frame rather than a loading
 * fallback. If the route-only catalog/profile data cannot load, preserve the
 * real prerendered page rather than replacing working content with an error.
 * App-only catalog/profile routes still mount their shell and local error view.
 */
export const prepareApp = async (preserveStaticPage = false): Promise<() => Promise<void>> => {
  const rootElement = document.getElementById('root')!
  // The guide body the generator prerendered; LearnArticlePage keeps it rather than rendering the Markdown again.
  capturePrerenderedArticle(rootElement)
  const { pathname, search } = window.location
  const route = getRouteView(pathname, search)
  await Promise.all([
    preloadViewsForPath(pathname, search).catch(error => {
      if (preserveStaticPage && (route === 'catalog' || route === 'server-profile')) throw error
      console.warn('[Startup] View chunk preload failed; mounting anyway.', error)
    }),
    waitForDeferredStylesheets(),
  ])
  return () => new Promise<void>((resolve) => {
    ReactDOM.createRoot(rootElement).render(
      <React.StrictMode>
        <BrowserRouter>
          <AuthProvider>
            <App />
            <OnCommit onCommit={resolve} />
          </AuthProvider>
        </BrowserRouter>
      </React.StrictMode>,
    )
  })
}
