import type { createAgent } from "@ui-sdk/react/agent"
import type { ComponentType, ReactNode } from "react"

import { usePerfMounted } from "../hooks/use-perf-mounted"

declare global {
  var perfAgent: ReturnType<typeof createAgent> | undefined
}

type Render = () => ReactNode

// Perf: each scenario loads only its own file, so the vitals of the server fixtures count none of the others.
const collections = () => import("./perf-collections")
const blocks = () => import("./perf-blocks")
const overlays = () => import("./perf-overlays")
const server = () => import("./perf-server")
const resources = () => import("./perf-resources")
const prism = () => import("./perf-prism")
const instruments = () => import("./perf-instruments")
const sky = () => import("./perf-live-sky")
const signs = () => import("./perf-signs")
const retro = () => import("./perf-retro")
const eventCalendar = () => import("./perf-event-calendar")
const marks = () => import("./perf-marks")
const nodeCanvas = () => import("./perf-node-canvas")
const json = () => import("./perf-json")

const scenarios: Record<string, () => Promise<Render>> = {
  "list-1k": () =>
    collections().then(({ ListScenario }) => () => <ListScenario count={1000} virtualize={false} />),
  "list-10k": () =>
    collections().then(({ ListScenario }) => () => <ListScenario count={10_000} virtualize="auto" />),
  table: () =>
    collections().then(({ TableScenario }) => () => <TableScenario />),
  "table-cells": () =>
    collections().then(({ TableScenario }) => () => <TableScenario navigation="cells" />),
  command: () =>
    overlays().then(({ CommandScenario }) => () => <CommandScenario />),
  menu: () =>
    overlays().then(({ MenuScenario }) => () => <MenuScenario />),
  tabs: () =>
    collections().then(({ TabsScenario }) => () => <TabsScenario />),
  sidebar: () =>
    collections().then(({ SidebarScenario }) => () => <SidebarScenario />),
  board: () =>
    collections().then(({ BoardScenario }) => () => <BoardScenario view="board" />),
  "board-table": () =>
    collections().then(({ BoardScenario }) => () => <BoardScenario view="table" />),
  calendar: () =>
    collections().then(({ CalendarScenario }) => () => <CalendarScenario />),
  "event-calendar-week": () =>
    eventCalendar().then(({ EventCalendarScenario }) => () => <EventCalendarScenario view="week" />),
  "event-calendar-month": () =>
    eventCalendar().then(({ EventCalendarScenario }) => () => <EventCalendarScenario view="month" />),
  "node-canvas": () =>
    nodeCanvas().then(({ NodeCanvasScenario }) => () => <NodeCanvasScenario />),
  "log-viewer": () =>
    collections().then(({ LogViewerScenario }) => () => <LogViewerScenario />),
  "json-viewer": () =>
    json().then(({ JsonViewerScenario }) => () => <JsonViewerScenario />),
  overlays: () =>
    overlays().then(({ OverlaysScenario }) => () => <OverlaysScenario />),
  typing: () =>
    overlays().then(({ TypingScenario }) => () => <TypingScenario />),
  shell: () =>
    blocks().then(({ ShellScenario }) => () => <ShellScenario />),
  "master-detail": () =>
    blocks().then(({ MasterDetailScenario }) => () => <MasterDetailScenario />),
  "document-workspace": () =>
    blocks().then(({ DocumentWorkspaceScenario }) => () => <DocumentWorkspaceScenario />),
  "markdown-view": () =>
    blocks().then(({ MarkdownViewScenario }) => () => <MarkdownViewScenario />),
  "server-data-table": () =>
    server().then(({ ServerDataTableScenario }) => () => <ServerDataTableScenario />),
  "resource-board": () =>
    resources().then(({ ResourceBoardScenario }) => () => <ResourceBoardScenario />),
  "prism-picker": () =>
    prism().then(({ PrismPickerScenario }) => () => <PrismPickerScenario />),
  "sun-arc": () =>
    instruments().then(({ SunArcScenario }) => () => <SunArcScenario />),
  "sun-arc-photo": () =>
    instruments().then(({ SunArcPhotoScenario }) => () => <SunArcPhotoScenario />),
  mixer: () =>
    instruments().then(({ MixerScenario }) => () => <MixerScenario />),
  "safe-dial": () =>
    instruments().then(({ SafeDialScenario }) => () => <SafeDialScenario />),
  "safe-vault": () =>
    instruments().then(({ SafeVaultScenario }) => () => <SafeVaultScenario />),
  "vinyl-scrubber": () =>
    instruments().then(({ VinylScrubberScenario }) => () => <VinylScrubberScenario />),
  "live-sky": () =>
    sky().then(({ LiveSkyScenario }) => () => <LiveSkyScenario />),
  teletext: () =>
    signs().then(({ TeletextScenario }) => () => <TeletextScenario />),
  "retro-tv": () =>
    retro().then(({ RetroTvScenario }) => () => <RetroTvScenario />),
  "pill-dialog": () =>
    retro().then(({ PillDialogScenario }) => () => <PillDialogScenario />),
  marks: () =>
    marks().then(({ MarksScenario }) => () => <MarksScenario marked />),
  "marks-none": () =>
    marks().then(({ MarksScenario }) => () => <MarksScenario marked={false} />),
  "server-list": () =>
    server().then(({ ServerListScenario }) => () => <ServerListScenario />),
}

const params = new URLSearchParams(location.search)
const scenario = params.get("scenario") ?? "list-1k"

function PerfPage({ render }: { render: Render | undefined }) {
  usePerfMounted()
  return (
    <main className="flex h-dvh flex-col gap-group p-inset-surface" data-perf-scenario={scenario}>
      {render ? render() : <p>Unknown scenario {scenario}</p>}
    </main>
  )
}

// Perf: loads the scenario's file before the mount clock starts, so the mount time counts the render, not the download.
async function loadPerfPage(): Promise<ComponentType> {
  const render = await scenarios[scenario]?.()
  // Perf: `agent` puts an agent on the page for `tooling/perf/board-agent-bench.mjs`, so the other scenarios load without it.
  if (params.has("agent")) {
    const { createAgent } = await import("@ui-sdk/react/agent")
    globalThis.perfAgent = createAgent({ allow: () => true })
  }
  globalThis.perfFixture = { scenario, start: performance.now() }
  return function PerfScenarioPage() {
    return <PerfPage render={render} />
  }
}

export { loadPerfPage }
