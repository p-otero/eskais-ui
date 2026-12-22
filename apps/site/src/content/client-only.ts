/**
 * Examples left out of the prerendered page, by item name, with the height each takes in CSS pixels so nothing moves
 * when it appears: their first render depends on the reader's clock, on work done before hydration, or on the
 * viewport (a sidebar that becomes a drawer).
 */
const clientOnlyExamples: Record<string, { wide: number; narrow: number }> = {
  "docs-layout": { wide: 480, narrow: 480 },
  "nav-breadcrumb": { wide: 20, narrow: 20 },
  "nav-screen": { wide: 420, narrow: 560 },
  "nav-shell": { wide: 578, narrow: 578 },
  "resource-combobox": { wide: 64, narrow: 64 },
  "resource-detail": { wide: 420, narrow: 560 },
  "resource-form": { wide: 360, narrow: 420 },
  "resource-import": { wide: 32, narrow: 32 },
  "resource-upload": { wide: 138, narrow: 138 },
  "resource-lines": { wide: 420, narrow: 520 },
  "resource-schedule": { wide: 420, narrow: 420 },
  "resource-calendar": { wide: 640, narrow: 640 },
  "resource-thread": { wide: 520, narrow: 600 },
  "resource-history": { wide: 344, narrow: 368 },
  "resource-audit-log": { wide: 293, narrow: 581 },
  "resource-list": { wide: 384, narrow: 384 },
  "resource-board": { wide: 384, narrow: 384 },
  "resource-dashboard": { wide: 838, narrow: 962 },
  "resource-page": { wide: 900, narrow: 900 },
  "resource-summary": { wide: 564, narrow: 715 },
  "resource-table": { wide: 820, narrow: 900 },
  "invitation-panel": { wide: 403, narrow: 617 },
  "process-recorder": { wide: 560, narrow: 640 },
  "page-guide": { wide: 540, narrow: 640 },
  "page-copilot": { wide: 560, narrow: 640 },
  "log-viewer": { wide: 384, narrow: 384 },
  shell: { wide: 646, narrow: 646 },
  sidebar: { wide: 320, narrow: 320 },
}

export { clientOnlyExamples }
