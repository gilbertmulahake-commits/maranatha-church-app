import type { ReactElement } from 'react'

/**
 * Renders a React element to a static HTML string suitable for email delivery.
 *
 * Uses a dynamic import of `react-dom/server` to avoid Next.js 16's
 * Turbopack restriction on statically importing it from API routes.
 *
 * Email clients do not support external CSS or <style> blocks reliably, so
 * templates must use inline styles exclusively.
 */
export async function renderEmail(element: ReactElement): Promise<string> {
  const { renderToStaticMarkup } = await import('react-dom/server')
  return renderToStaticMarkup(element)
}