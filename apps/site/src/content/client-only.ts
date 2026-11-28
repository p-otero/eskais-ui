/**
 * Examples left out of the prerendered page, by item name, with the height each takes in CSS pixels so nothing moves
 * when it appears: their first render depends on the reader's clock, on work done before hydration, or on the
 * viewport (a sidebar that becomes a drawer).
 */
const clientOnlyExamples: Record<string, { wide: number; narrow: number }> = {
  "docs-layout": { wide: 480, narrow: 480 },
  "invitation-panel": { wide: 403, narrow: 617 },
  "log-viewer": { wide: 384, narrow: 384 },
  shell: { wide: 646, narrow: 646 },
  sidebar: { wide: 320, narrow: 320 },
}

export { clientOnlyExamples }
