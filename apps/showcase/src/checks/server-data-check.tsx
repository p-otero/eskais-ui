import { useState } from "react"

import { Badge } from "@/components/ui/badge"
import { DataTable, type DataTableColumn } from "@/components/ui/data-table"
import { ListItem } from "@/components/ui/list-item"
import { PageHeader } from "@/components/ui/page-header"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { ServerDataTable, type ServerDataTableFilterUi } from "@/components/ui/server-data-table"
import { ServerList } from "@/components/ui/server-list"
import { hashUrlState } from "@/lib/url-state"

import { serverTaskFilters, serverTasks, taskSource, type ServerTask } from "../../../../test/fixtures/server-tasks"
import type { DataTableNavigation } from "@/components/ui/data-table-parts"

const statusTone = { open: "info", in_progress: "violet", blocked: "warning", done: "success" } as const
const statusLabel = { open: "Open", in_progress: "In progress", blocked: "Blocked", done: "Done" } as const

const columns: DataTableColumn<ServerTask>[] = [
  {
    id: "id",
    header: "Task",
    cell: (task) => <span className="font-mono text-caption">{task.id}</span>,
    sortField: "id",
  },
  { id: "title", header: "Title", cell: (task) => task.title, sortField: "title" },
  {
    id: "status",
    header: "Status",
    cell: (task) => <Badge tone={statusTone[task.status]}>{statusLabel[task.status]}</Badge>,
  },
  { id: "assignee", header: "Assignee", cell: (task) => task.assignee, sortField: "assignee" },
  { id: "points", header: "Points", cell: (task) => task.points, sortField: "points", align: "end" },
]

const uis: ServerDataTableFilterUi[] = ["search", "chips", "panel"]

const labels = { errorTitle: "Couldn't load tasks", retry: "Try again", emptyTitle: "No tasks match" }

function ServerListCheck({ source }: { source: ReturnType<typeof taskSource> }) {
  return (
    <ServerList<ServerTask, typeof serverTaskFilters>
      aria-label="Task list"
      source={source}
      filters={serverTaskFilters}
      pageSize={20}
      itemText={(task) => `${task.id} ${task.title}`}
      renderItem={(task) => <ListItem id={task.id} title={task.title} subtitle={task.id} onSelect={() => {}} />}
      labels={labels}
    />
  )
}

function ServerListInScrollArea({ source }: { source: ReturnType<typeof taskSource> }) {
  return (
    <main data-testid="list-page" className="p-section">
      <h1 className="text-title">Tasks</h1>
      <ScrollArea data-testid="list-scroll" className="h-96 w-full max-w-xl">
        <ScrollAreaViewport>
          <ServerListCheck source={source} />
        </ScrollAreaViewport>
        <ScrollAreaScrollbar data-agent-hidden="" />
      </ScrollArea>
    </main>
  )
}

const ID_COLUMN = "id"
const LIST_UI = "list"
const pinnedColumns = columns.map((column) =>
  column.id === ID_COLUMN
    ? { ...column, cellClassName: "sticky start-0 bg-background" }
    : { ...column, cellClassName: "min-w-60" },
)

function FocusTable({ navigation, pinned = false }: { navigation: DataTableNavigation; pinned?: boolean }) {
  return (
    <div data-testid={`focus-${navigation}${pinned ? "-pinned" : ""}`} className={pinned ? "max-w-md" : undefined}>
      <DataTable
        label={`${navigation}${pinned ? ", first column pinned" : ""}`}
        rows={serverTasks.slice(0, 5)}
        columns={pinned ? pinnedColumns : columns}
        getRowId={(task) => task.id}
        getRowLabel={(task) => task.id}
        navigation={navigation}
        selectable={!pinned}
        defaultSelected={serverTasks.slice(2, 3).map((task) => task.id)}
      />
    </div>
  )
}

function FocusTables() {
  return (
    <main className="flex flex-col gap-section p-section">
      <h1 className="text-title">Focused rows and cells</h1>
      <FocusTable navigation="rows" />
      <FocusTable navigation="cells" />
      <FocusTable navigation="rows" pinned />
      <FocusTable navigation="cells" pinned />
    </main>
  )
}

function ServerDataCheck() {
  const params = new URLSearchParams(location.search)
  const list = params.get("ui") === LIST_UI
  const ui = uis.find((name) => name === params.get("ui")) ?? "search"
  const delay = Number(params.get("delay") ?? "500")
  const [source] = useState(() => taskSource({ key: ["check", ui], delay }))
  const [urlState] = useState(() => hashUrlState())
  if (params.get("ui") === "focus") return <FocusTables />
  if (params.get("ui") === "scroll-area") return <ServerListInScrollArea source={source} />
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-section p-section narrow:p-group">
      <PageHeader title="Tasks" description="Every task across the workspace, filtered and paged on the server." />
      {list ? <ServerListCheck source={source} /> : null}
      <ServerDataTable
        label="Tasks"
        source={source}
        columns={columns}
        filters={serverTaskFilters}
        filterUi={ui}
        urlState={urlState}
        pageSize={10}
        getRowLabel={(task) => `${task.id} ${task.title}`}
        labels={labels}
      />
    </main>
  )
}

export { ServerDataCheck }
