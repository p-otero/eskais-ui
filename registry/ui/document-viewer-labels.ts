type DocumentViewerLabels = {
  viewer: string
  toolbar: string
  previousPage: string
  nextPage: string
  page: string
  pageLabel: (page: number, count: number) => string
  pageCount: (count: number) => string
  zoomIn: string
  zoomOut: string
  zoom: string
  zoomValue: (percent: number) => string
  fitWidth: string
  search: string
  searchPlaceholder: string
  previousMatch: string
  nextMatch: string
  matches: (current: number, count: number) => string
  noMatches: string
  download: string
  fullscreen: string
  sheets: string
  sheet: string
  untitledSheet: (position: number) => string
  rowNumber: string
  emptySheet: string
  loading: string
  failed: string
  retry: string
  unsupported: string
  unsupportedDescription: string
  document: string
  pages: string
}

const documentViewerLabels: DocumentViewerLabels = {
  viewer: "Document viewer",
  toolbar: "Document",
  previousPage: "Previous page",
  nextPage: "Next page",
  page: "Page",
  pageLabel: (page, count) => `Page ${String(page)} of ${String(count)}`,
  pageCount: (count) => `of ${String(count)}`,
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  zoom: "Zoom",
  zoomValue: (percent) => `${String(percent)}%`,
  fitWidth: "Fit width",
  search: "Find in document",
  searchPlaceholder: "Find",
  previousMatch: "Previous match",
  nextMatch: "Next match",
  matches: (current, count) => `${String(current)} of ${String(count)}`,
  noMatches: "No matches",
  download: "Download",
  fullscreen: "Full screen",
  sheets: "Sheets",
  sheet: "Sheet",
  untitledSheet: (position) => `Sheet ${String(position)}`,
  rowNumber: "Row",
  emptySheet: "This sheet is empty.",
  loading: "Loading document",
  failed: "This document couldn't be opened.",
  retry: "Try again",
  unsupported: "This file can't be previewed",
  unsupportedDescription: "Download it to open it in an app that reads it.",
  document: "Document",
  pages: "Pages",
}

export { documentViewerLabels }
export type { DocumentViewerLabels }
