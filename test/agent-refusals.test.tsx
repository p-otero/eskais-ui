import { ActionRefusedError as AppActionRefusedError } from "@eskais/app-sdk"
import { dataLabelsEn, dataLabelsEs } from "@eskais/app-sdk/testing"
import { DecisionKind, RefusalKind, ResourceAction } from "@eskais/app-sdk"
import { act, render, screen } from "@testing-library/react"
import { mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, expect, test, vi } from "vitest"

import { activityLog } from "@/components/ui/activity-log-primitive"
import { agentTaskBoard } from "@/components/ui/agent-task-board-primitive"
import { agentTaskMoves } from "@/components/ui/agent-task-moves-primitive"
import { agentTaskProposals } from "@/components/ui/agent-task-proposals-primitive"
import { attachments } from "@/components/ui/attachments-primitive"
import { boardTransfer } from "@/components/ui/board-transfer-primitive"
import { chalkboard } from "@/components/ui/chalkboard-primitive"
import { codeBlock } from "@/components/ui/code-block-primitive"
import { commitHistory, type CommitLookup } from "@/components/ui/commit-history-primitive"
import { confirmButton } from "@/components/ui/confirm-button-primitive"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { connectedAccount } from "@/components/ui/connected-account-primitive"
import { conversation } from "@/components/ui/conversation-primitive"
import { dataTable } from "@/components/ui/data-table-primitive"
import { descriptionValue } from "@/components/ui/description-list-primitive"
import { deviceApprovalItems, deviceApprovalMarkers } from "@/components/ui/device-approval-items-primitive"
import { deviceApproval, deviceApprovalApprove } from "@/components/ui/device-approval-primitive"
import { deviceCodePrompt } from "@/components/ui/device-code-prompt-primitive"
import { dialogWindow } from "@/components/ui/dialog-window-primitive"
import { documentViewer } from "@/components/ui/document-viewer-primitive"
import { formRoot } from "@/components/ui/form-primitive"
import { gitTree, type GitTreeLookup } from "@/components/ui/git-tree-primitive"
import { inlineEdit } from "@/components/ui/inline-edit-primitive"
import { jsonViewer, jsonViewerRemoval } from "@/components/ui/json-viewer-primitive"
import { killSwitch } from "@/components/ui/kill-switch-primitive"
import { toolApproval } from "@/components/ui/tool-approval-primitive"
import { ledMatrix } from "@/components/ui/led-matrix-primitive"
import { lightbox } from "@/components/ui/lightbox-primitive"
import { logViewer } from "@/components/ui/log-viewer-primitive"
import { createLogStore } from "@/components/ui/log-viewer-store"
import { link } from "@/components/ui/link-primitive"
import { liveSky } from "@/components/ui/live-sky-primitive"
import { list } from "@/components/ui/list-primitive"
import { masterDetail } from "@/components/ui/master-detail-primitive"
import { modelScan } from "@/components/ui/model-scan-primitive"
import { nativeSelect } from "@/components/ui/native-select-primitive"
import { mixer } from "@/components/ui/mixer-primitive"
import { neonSign } from "@/components/ui/neon-sign-primitive"
import {
  notificationMatrixAgent,
  type NotificationMatrixHandle,
} from "@/components/ui/nav-notification-matrix-primitive"
import { navTenantSwitcher, type NavTenantSwitcherHandle } from "@/components/ui/nav-tenant-switcher-primitive"
import { pairingCode } from "@/components/ui/pairing-code-primitive"
import { prismPicker } from "@/components/ui/prism-picker-primitive"
import { safeDial } from "@/components/ui/safe-dial-primitive"
import { sunArc } from "@/components/ui/sun-arc-primitive"
import { vinylScrubber } from "@/components/ui/vinyl-scrubber-primitive"
import { rangeHistogram } from "@/components/ui/range-histogram-primitive"
import { retroTv } from "@/components/ui/retro-tv-primitive"
import { searchField } from "@/components/ui/search-field-primitive"
import { secretList } from "@/components/ui/secret-list-primitive"
import { serverFilters } from "@/components/ui/server-filters-primitive"
import { navAgent } from "@/components/ui/nav-primitive"
import { resourceHistory } from "@/components/ui/resource-history-primitive"
import { resourceAction, resourceAgent, resourceDraft, resourceView } from "@/components/ui/resource-primitive"
import { sidebar } from "@/components/ui/sidebar-primitive"
import { sortable } from "@/components/ui/sortable-primitive"
import { teletext } from "@/components/ui/teletext-primitive"
import { terminal, terminalInput } from "@/components/ui/terminal-primitive"
import { ActionRefusedError, parseActionRefusal } from "@/lib/action-refusal"
import { isRecord } from "@/lib/narrow"

import { sampleTasks } from "./fixtures/agent-tasks"
import { ChangeSource } from "@/lib/change-reason"
import { TaskStatus } from "@/lib/agent-task-types"

const agent = createAgent()

const refuseAgent = (_value: unknown, details: { source: string; cancel: () => void }) => {
  if (details.source === ChangeSource.agent) details.cancel()
}

const views: { unmount: () => void }[] = []
function mounted<View extends { unmount: () => void }>(view: View) {
  views.push(view)
  return view
}
afterEach(() => {
  for (const view of views.splice(0)) view.unmount()
  vi.unstubAllGlobals()
})

async function failsWith(ref: string, action: string, message: string, args?: unknown[]) {
  const result = await agent.act({ steps: [{ ref, action, ...(args ? { args } : {}) }] })
  expect(result.ok, `${ref} ${action}`).toBe(false)
  expect(result.error?.message).toContain(message)
}

const commits: CommitLookup = {
  find: (ref) =>
    ref === "c1" || ref === "m1"
      ? { id: ref, hash: `${ref}hash`, subject: ref, ...(ref === "m1" ? { merge: true } : {}) }
      : undefined,
  entries: () => [
    { value: "c1", label: "c1" },
    { value: "m1", label: "m1" },
  ],
} as CommitLookup

const tree: GitTreeLookup = {
  kind: (path) => (path === "src" ? "folder" : path === "src/a.ts" ? "file" : undefined),
  entries: () => [
    { value: "src", label: "src" },
    { value: "src/a.ts", label: "src/a.ts" },
  ],
} as GitTreeLookup

test("activity log: undo and redo with nothing to take back fail the step", async () => {
  const log = {
    getSnapshot: () => ({ entries: [], position: 0, isPending: false }),
    subscribe: () => () => {},
    undo: vi.fn(async () => []),
    redo: vi.fn(async () => []),
    seek: vi.fn(async () => []),
  }
  const view = mounted(mount(activityLog, { log }, `<root aria-label="Activity"></root>`))
  await failsWith("Activity", "undo", "undo has nothing to undo.")
  await failsWith("Activity", "redo", "redo has nothing to redo.")
  expect(log.undo).not.toHaveBeenCalled()
  expect(view.state.value).toBe(0)
})

test("agent task board: a refused view, filter, selection, thread or link fails the step", async () => {
  const attempt = sampleTasks.flatMap((task) => task.attempts ?? []).find((each) => each.thread)
  const withLink = sampleTasks.find((task) => (task.links ?? []).length > 0)
  const view = mounted(
    mount(
      agentTaskBoard,
      {
        tasks: sampleTasks,
        onViewChange: refuseAgent,
        onFiltersChange: refuseAgent,
        onSelectedChange: refuseAgent,
        onOpenThread: refuseAgent,
        onOpenLink: refuseAgent,
      },
      `<root aria-label="Agent tasks"></root>`,
    ),
  )
  await failsWith("Agent tasks", "setView", "setView was refused by the app.", ["table"])
  await failsWith("Agent tasks", "filter", "filter was refused by the app.", [{ query: "login" }])
  await failsWith("Agent tasks", "selectTask", "selectTask was refused by the app.", [sampleTasks[0]?.id])
  if (attempt) await failsWith("Agent tasks", "openThread", "openThread was refused by the app.", [attempt.id])
  if (withLink) {
    const href = withLink.links?.[0]?.href
    await failsWith("Agent tasks", "openLink", "openLink was refused by the app.", [withLink.id, href])
  }
  expect(view.state.view).toBe("board")
  expect(view.state.selected).toBeNull()
})

test("agent task moves and proposals: a refused move or decision fails the step", async () => {
  const task = sampleTasks.find((each) => each.status === TaskStatus.todo) ?? sampleTasks[0]!
  const onMoveTask = vi.fn(refuseAgent)
  mounted(
    mount(
      agentTaskMoves,
      { tasks: sampleTasks, statuses: ["todo", "working", "done"], agentApproval: "allow", onMoveTask },
      `<root aria-label="Task moves"></root>`,
    ),
  )
  await failsWith("Task moves", "moveTask", "moveTask was refused by the app.", [task.id, "done"])
  expect(onMoveTask).toHaveBeenCalledOnce()

  const proposed = sampleTasks.find((each) => each.status === TaskStatus.proposed)!
  const onApproveProposal = vi.fn(refuseAgent)
  mounted(
    mount(
      agentTaskProposals,
      { tasks: sampleTasks, mode: "live", agentApproval: "allow", onApproveProposal },
      `<root aria-label="Proposals"></root>`,
    ),
  )
  await failsWith("Proposals", "approveProposal", "approveProposal was refused by the app.", [proposed.id])
  expect(onApproveProposal).toHaveBeenCalledOnce()
})

test("attachments: a refused open fails the step and opens nothing", async () => {
  const open = vi.fn()
  mounted(
    mount(
      attachments,
      {
        attachments: [{ id: "log", kind: "file", name: "build.log", src: "/build.log", alt: "" }],
        open,
        onOpen: refuseAgent,
      },
      `<root aria-label="Files"></root>`,
    ),
  )
  await failsWith("Files", "openAttachment", "openAttachment was refused by the app.", ["log"])
  expect(open).not.toHaveBeenCalled()
})

test("board: a refused move fails the step and leaves the card where it was", async () => {
  const view = mounted(
    mount(
      boardTransfer,
      { defaultValue: { todo: ["a"], done: [] }, agentMoves: true, onValueChange: refuseAgent },
      `<root aria-label="Board"><list value="todo"><card value="a">a</card></list><list value="done"></list></root>`,
    ),
  )
  await failsWith("Board", "move", "move was refused by the app.", ["a", "done", 0])
  expect(view.state.value).toEqual({ todo: ["a"], done: [] })
})

test("code block and description value: copy without a clipboard or text fails the step", async () => {
  vi.stubGlobal("navigator", { ...navigator, clipboard: undefined })
  const code = mounted(mount(codeBlock, { text: "bun i" }, `<root aria-label="Install"></root>`))
  await failsWith("Install", "copy", "copy isn't available: the page has no clipboard access.")
  const value = mounted(mount(descriptionValue, { text: "" }, `<root aria-label="Commit"></root>`))
  await failsWith("Commit", "copy", "copy has nothing to copy.")
  expect([code.state.copied, value.state.copied]).toEqual([false, false])
})

test("log viewer: a refused filter, search or wrap fails the step and keeps the view; no errors to step to fails", async () => {
  const store = createLogStore({ schedule: (notify) => notify() })
  store.append([
    { text: "ready", source: "api" },
    { text: "connected", source: "db" },
  ])
  const view = mounted(
    mount(
      logViewer,
      { store, onHiddenSourcesChange: refuseAgent, onQueryChange: refuseAgent, onWrapChange: refuseAgent },
      `<root aria-label="Logs"><log aria-label="Logs"></log></root>`,
    ),
  )
  await failsWith("Logs", "filter", "filter was refused by the app.", ["api"])
  await failsWith("Logs", "search", "search was refused by the app.", ["ready"])
  await failsWith("Logs", "setWrap", "setWrap was refused by the app.", [true])
  await failsWith("Logs", "nextError", "nextError has no errors to go to.")
  await failsWith("Logs", "previousError", "previousError has no errors to go to.")
  expect([view.state.hiddenSources, view.state.query, view.state.wrap, view.state.count]).toEqual([[], "", false, 2])
})

test("commit history: a refused selection, expansion or branch fails the step", async () => {
  const view = mounted(
    mount(
      commitHistory,
      {
        lookup: commits,
        onSelectedChange: refuseAgent,
        onExpandedChange: refuseAgent,
        onDetailsChange: refuseAgent,
        onOpenCommit: refuseAgent,
        branches: ["main", "dev"],
        branch: "main",
        onBranchChange: refuseAgent,
      },
      `<root aria-label="History"></root>`,
    ),
  )
  await failsWith("History", "select", "select was refused by the app.", ["c1"])
  await failsWith("History", "expand", "expand was refused by the app.", ["m1"])
  await failsWith("History", "expandDetails", "expandDetails was refused by the app.", ["c1"])
  await failsWith("History", "openCommit", "openCommit was refused by the app.", ["c1"])
  await failsWith("History", "selectBranch", "selectBranch was refused by the app.", ["dev"])
  expect(view.state).toMatchObject({ selected: null, expanded: [], details: [] })
})

test("confirm button: confirm from code while its confirmation runs throws", () => {
  const onConfirm = vi.fn(() => new Promise<void>(() => {}))
  const view = mounted(mount(confirmButton, { onConfirm }, `<root aria-label="Delete"></root>`))
  expect(view.api.confirm()).toBe(true)
  expect(() => view.api.confirm()).toThrow("confirm isn't available while its confirmation runs.")
  expect(view.api.confirm(new MouseEvent("click"), "trigger-press")).toBe(false)
  expect(onConfirm).toHaveBeenCalledOnce()
})

test("confirm dialog: pressing a pending trigger fails the step with why, and the dialog stays closed", async () => {
  const onConfirm = vi.fn()
  mounted(
    render(
      <ConfirmDialog
        trigger="Delete project"
        pending
        title="Delete Apollo?"
        labels={{ confirm: "Delete forever" }}
        tone="destructive"
        agentConfirm="Deletes the project and its files"
        onConfirm={onConfirm}
      />,
    ),
  )
  for (const args of [undefined, ["Delete forever"]]) {
    const result = await act(() =>
      agent.act({ steps: [{ ref: "Delete project", action: "press", ...(args ? { args } : {}) }] }),
    )
    expect(result.ok).toBe(false)
    expect(result.error?.message).toContain("setOpen isn't available while the trigger is pending.")
    expect(parseActionRefusal(result.error)).toMatchObject({ action: "setOpen", kind: "unavailable" })
  }
  expect(screen.queryByRole("alertdialog")).toBeNull()
  expect(onConfirm).not.toHaveBeenCalled()
})

test("conversation: loading older messages with none to load fails the step", async () => {
  const onLoadOlder = vi.fn()
  mounted(mount(conversation, { hasOlder: false, onLoadOlder }, `<root aria-label="Chat"><log></log></root>`))
  await failsWith("Chat", "loadOlder", "loadOlder has nothing older to load.")
  expect(onLoadOlder).not.toHaveBeenCalled()
})

test("kill switch: withdrawing with no unsent order throws, and the state stays", () => {
  const onStop = vi.fn()
  const view = mounted(mount(killSwitch, { state: "running", onStop }, `<root aria-label="Agent"></root>`))
  expect(() => view.api.withdraw()).toThrow("withdraw has no unsent order to take back.")
  expect(view.api.withdraw(new MouseEvent("click"))).toBe(false)
  expect(view.state.order).toBeNull()
})

test("tool approval: deciding a request that changed or was decided throws with why", () => {
  const onApprove = vi.fn()
  const target = { id: "r1", revision: "a" }
  const view = mounted(
    mount(toolApproval, { requestKey: "a", target, state: "approved", onApprove }, `<root aria-label="Send"></root>`),
  )
  expect(() => view.api.approve()).toThrow("approve isn't available: the request is approved.")
  expect(onApprove).not.toHaveBeenCalled()
})

test("data table: a refused sort, selection or page fails the step", async () => {
  const view = mounted(
    mount(
      dataTable,
      {
        sortableColumns: ["name"],
        rowItems: [{ value: "r1", label: "Row 1" }],
        pageCount: 3,
        onSortChange: refuseAgent,
        onSelectedChange: refuseAgent,
        onPageChange: refuseAgent,
      },
      `<root aria-label="Users"></root>`,
    ),
  )
  await failsWith("Users", "sortBy", "sortBy was refused by the app.", ["name"])
  await failsWith("Users", "setSelection", "setSelection was refused by the app.", [["r1"]])
  await failsWith("Users", "setPage", "setPage was refused by the app.", [2])
  expect(view.state).toMatchObject({ sort: null, selected: [], page: 1 })
})

test("form: reset without onResetRequest fails the step", async () => {
  mounted(mount(formRoot, { named: true }, `<root aria-label="Profile"></root>`))
  await failsWith("Profile", "reset", "reset isn't offered: there is no onResetRequest.")
  const onResetRequest = vi.fn()
  mounted(mount(formRoot, { named: true, onResetRequest }, `<root aria-label="Address"></root>`))
  expect((await agent.act({ steps: [{ ref: "Address", action: "reset" }] })).ok).toBe(true)
  expect(onResetRequest).toHaveBeenCalledOnce()
})

test("git tree: a refused expansion or open fails the step", async () => {
  const onOpenFile = vi.fn(refuseAgent)
  const view = mounted(
    mount(
      gitTree,
      { lookup: tree, defaultExpanded: ["src"], onExpandedChange: refuseAgent, onOpenFile },
      `<root aria-label="Files"></root>`,
    ),
  )
  await failsWith("Files", "collapse", "collapse was refused by the app.", ["src"])
  await failsWith("Files", "open", "open was refused by the app.", ["src/a.ts"])
  expect(view.state.expanded).toEqual(["src"])
})

test("inline edit: a refused rename fails the step and keeps the text", async () => {
  const view = mounted(
    mount(
      inlineEdit,
      { defaultValue: "Apollo", onValueChange: refuseAgent },
      `<root aria-label="Name"><display>Apollo</display><trigger aria-label="Rename"></trigger></root>`,
    ),
  )
  await failsWith("Name", "rename", "rename was refused by the app.", ["Atlas"])
  await failsWith("Name", "cancel", "cancel isn't available while not editing.")
  expect(view.state.value).toBe("Apollo")
})

test("json viewer: an edit the app refuses, a read-only or broken text, a taken key or nothing to undo fails the step", async () => {
  const doc = { id: 7, tags: ["a", "b"], user: { name: "Ada", city: "Lugo" } }
  const view = mounted(
    mount(
      jsonViewer,
      { defaultValue: doc, readOnly: false, onValueChange: refuseAgent },
      `<root aria-label="Doc"></root>`,
    ),
  )
  await failsWith("Doc", "set", "set was refused by the app.", ["$.id", 8])
  await failsWith("Doc", "insert", "insert was refused by the app.", ["$.tags", 0, "z"])
  await failsWith("Doc", "rename", "rename was refused by the app.", ["$.user.name", "first"])
  await failsWith("Doc", "convert", "convert was refused by the app.", ["$.id", "string"])
  await failsWith("Doc", "move", "move was refused by the app.", ["$.tags[0]", 1])
  await failsWith("Doc", "rename", 'rename can\'t use "city": the object already has it.', ["$.user.name", "city"])
  await failsWith("Doc", "insert", "can't use index 5: the array has 2 items", ["$.tags", 5, "z"])
  await failsWith("Doc", "set", 'found no path "$.nope"', ["$.nope", 1])
  await failsWith("Doc", "undo", "undo has nothing to undo.")
  await failsWith("Doc", "redo", "redo has nothing to redo.")
  mounted(
    mount(
      jsonViewerRemoval,
      { onRemove: (path: unknown) => view.api.remove(path) },
      `<root aria-label="Removal"></root>`,
    ),
  )
  await failsWith("Removal", "remove", "remove was refused by the app.", ["$.id"])
  await failsWith("Removal", "remove", 'found no path "$.gone"', ["$.gone"])
  expect(view.state.value).toBe(doc)
  view.api.setMode("text")
  view.api.setText("{")
  await failsWith("Doc", "setMode", "can't show the tree: the text isn't JSON (line 1, column 2)", ["tree"])
  await failsWith("Doc", "set", "isn't available while the text isn't JSON", ["$.id", 8])
  const readOnly = mounted(mount(jsonViewer, { defaultValue: doc }, `<root aria-label="Read only"></root>`))
  await failsWith("Read only", "insert", "insert isn't available: the JSON is read-only.", ["$.tags", 0, "z"])
  await failsWith("Read only", "setMode", "can't show the text: the JSON is read-only", ["text"])
  expect(readOnly.state.value).toBe(doc)
})

test("lightbox: stepping past the last image or a refused step fails the step", async () => {
  const view = mounted(
    mount(lightbox, { index: 2, count: 3, onIndexChange: refuseAgent }, `<root aria-label="Screens"></root>`),
  )
  await failsWith("Screens", "next", "next isn't available on the last item.")
  await failsWith("Screens", "previous", "previous was refused by the app.")
  expect(view.state.index).toBe(2)
})

test("document-viewer: a step the document doesn't offer or the app refuses fails with why", async () => {
  const onZoomChange = vi.fn(refuseAgent)
  const sheet = mounted(
    mount(
      documentViewer,
      { status: "ready", kind: "csv", downloadable: false, onZoomChange },
      `<root aria-label="Sales"></root>`,
    ),
  )
  await failsWith("Sales", "nextPage", "nextPage isn't available for a CSV file, which has no pages.")
  await failsWith("Sales", "selectSheet", "selectSheet isn't available: a CSV file has one sheet.", [1])
  await failsWith("Sales", "download", "download isn't offered here.")
  await failsWith("Sales", "nextMatch", "nextMatch isn't available with nothing searched.")
  await failsWith("Sales", "setZoom", "setZoom was refused by the app.", ["150%"])
  expect(sheet.state.zoom).toBe("fit-width")
  sheet.unmount()

  const loading = mounted(mount(documentViewer, { kind: "pdf" }, `<root aria-label="Report"></root>`))
  await failsWith("Report", "goToPage", "goToPage isn't available while the document loads.", [2])
  loading.unmount()

  const pdf = mounted(mount(documentViewer, { status: "ready", kind: "pdf" }, `<root aria-label="Report"></root>`))
  pdf.api.report({ pageCount: 3 })
  await failsWith("Report", "previousPage", "previousPage isn't available on the first page.")
  await failsWith("Report", "selectSheet", "selectSheet isn't available for a PDF, which has no sheets.", [0])
  expect(pdf.state.page).toBe(1)
})

test("link: a refused follow fails the step", async () => {
  const onFollow = vi.fn(refuseAgent)
  mounted(mount(link, { href: "/settings", onFollow }, `<root aria-label="Settings"></root>`))
  await failsWith("Settings", "follow", "follow was refused by the app.")
  expect(onFollow).toHaveBeenCalledWith("/settings", expect.objectContaining({ source: "agent" }))
})

test("list: a refused select fails the step and activates nothing", async () => {
  const activate = vi.fn(() => true)
  mounted(
    mount(
      list,
      { entries: [{ value: "a", label: "Alpha" }], activate, onSelect: refuseAgent },
      `<root aria-label="Rows"></root>`,
    ),
  )
  await failsWith("Rows", "select", "select was refused by the app.", ["a"])
  expect(activate).not.toHaveBeenCalled()
})

test("master detail: a refused open fails the step and keeps the detail closed", async () => {
  const view = mounted(
    mount(
      masterDetail,
      { entries: [{ id: "a", label: "Alpha" }], onSelectedChange: refuseAgent },
      `<root aria-label="Inbox"></root>`,
    ),
  )
  await failsWith("Inbox", "open", "open was refused by the app.", ["a"])
  expect(view.state.selected).toBeNull()
})

test("model scan: a refused start, cancel, retry, restart or download fails the step; a stage that forbids one says so", async () => {
  const callbacks = {
    onStart: vi.fn(refuseAgent),
    onCancel: vi.fn(refuseAgent),
    onRetry: vi.fn(refuseAgent),
    onStartOver: vi.fn(refuseAgent),
    onDownload: vi.fn(refuseAgent),
  }
  const markup = `<root aria-label="Scan"><photo></photo><effect></effect><points></points></root>`
  const photo = mounted(mount(modelScan, { stage: "photo", ...callbacks }, markup))
  await failsWith("Scan", "start", "start was refused by the app.")
  await failsWith("Scan", "download", "download isn't available before a scan starts.")
  expect(photo.state.stage).toBe("photo")
  photo.unmount()
  const running = mounted(mount(modelScan, { stage: "building", ...callbacks }, markup))
  await failsWith("Scan", "cancel", "cancel was refused by the app.")
  await failsWith("Scan", "retry", "retry isn't available while the scan runs.")
  expect(running.state.stage).toBe("building")
  running.unmount()
  const ready = mounted(mount(modelScan, { stage: "ready", ...callbacks }, markup))
  await failsWith("Scan", "download", "download was refused by the app.")
  await failsWith("Scan", "restart", "restart was refused by the app.")
  await failsWith("Scan", "cancel", "cancel isn't available once the model is ready.")
  ready.unmount()
  const failed = mounted(mount(modelScan, { stage: "error", ...callbacks }, markup))
  await failsWith("Scan", "retry", "retry was refused by the app.")
  failed.unmount()
  const bare = mounted(mount(modelScan, { stage: "ready" }, markup))
  await failsWith("Scan", "download", "download isn't offered by the app.")
  expect(bare.state.stage).toBe("ready")
  for (const callback of Object.values(callbacks)) expect(callback).toHaveBeenCalledOnce()
})

test("native select: a refused value fails the step and keeps the value", async () => {
  const view = mounted(
    mount(
      nativeSelect,
      {
        items: [
          { value: "eu", label: "Europe" },
          { value: "us", label: "United States" },
        ],
        defaultValue: "eu",
        onValueChange: refuseAgent,
      },
      `<root aria-label="Region"></root>`,
    ),
  )
  await failsWith("Region", "setValue", "setValue was refused by the app.", ["us"])
  expect(view.state.value).toBe("eu")
})

test("prism picker: a refused turn, a wavelength outside the spectrum, a purple or a disabled picker fail the step", async () => {
  let value = 520
  const slider = { getValue: () => value, setValue: vi.fn((_next: number): boolean => false) }
  mounted(mount(prismPicker, { slider }, `<root aria-label="Prism colour"></root>`))
  await failsWith("Prism colour", "setWavelength", "setWavelength was refused by the app.", [470])
  await failsWith("Prism colour", "setHue", "setHue was refused by the app.", [200])
  await failsWith("Prism colour", "setWavelength", "takes 380 to 700 nm, the visible spectrum, not 900", [900])
  await failsWith("Prism colour", "setHue", "can't reach 330°: magentas and purples", [330])
  expect(value).toBe(520)
  slider.setValue.mockImplementation((next: number) => {
    value = next
    return true
  })
  mounted(mount(prismPicker, { slider, disabled: true }, `<root aria-label="Disabled prism"></root>`))
  await failsWith(
    "Disabled prism",
    "setWavelength",
    "setWavelength isn't available while the picker is disabled",
    [470],
  )
  expect(value).toBe(520)
})

test("sun arc: a refused move, a time off the clock, a polar sunrise or a disabled arc fail the step", async () => {
  const slider = { getValue: () => 600, setValue: vi.fn((_next: number): boolean => false) }
  const day = { kind: "day" as const, sunrise: 519, sunset: 1083, noon: 801 }
  mounted(mount(sunArc, { slider, day }, `<root aria-label="Meeting time"></root>`))
  await failsWith("Meeting time", "setTime", "setTime was refused by the app.", ["17:45"])
  await failsWith("Meeting time", "sunrise", "sunrise was refused by the app.")
  await failsWith("Meeting time", "setTime", 'takes minutes from 0 to 1439 or "HH:MM"', ["24:10"])
  const night = { kind: "polar-night" as const, sunrise: undefined, sunset: undefined, noon: 715 }
  mounted(mount(sunArc, { slider, day: night }, `<root aria-label="Arctic time"></root>`))
  await failsWith("Arctic time", "sunset", "the sun doesn't rise on this day here (polar night)")
  const calibrate = vi.fn((): boolean => false)
  mounted(mount(sunArc, { slider, day, calibrate }, `<root aria-label="Photo arc"></root>`))
  await failsWith("Photo arc", "calibrate", "calibrate was refused by the app.", [200])
  await failsWith("Photo arc", "calibrate", "takes a field of view from 20 to 130°, not 170", [200, 170])
  await failsWith("Meeting time", "calibrate", "calibrate isn't available without a photo", [200])
  expect(calibrate).toHaveBeenCalledOnce()
  mounted(mount(sunArc, { slider, day, disabled: true }, `<root aria-label="Disabled arc"></root>`))
  await failsWith("Disabled arc", "solarNoon", "solarNoon isn't available while the picker is disabled")
  expect(slider.setValue).toHaveBeenCalledTimes(2)
})

test("mixer: a refused change, a locked channel, room the locks don't leave or a wrong split fail the step", async () => {
  const channels = [
    { id: "a", label: "Alpha" },
    { id: "b", label: "Beta" },
    { id: "c", label: "Gamma" },
  ]
  const values = { a: 50, b: 30, c: 20 }
  const commit = vi.fn((): boolean => false)
  const commitLock = vi.fn((): boolean => false)
  mounted(mount(mixer, { channels, values, locked: ["c"], commit, commitLock }, `<root aria-label="Split"></root>`))
  await failsWith("Split", "setChannel", "setChannel was refused by the app.", ["a", 60])
  await failsWith("Split", "lock", "lock was refused by the app.", ["a"])
  await failsWith("Split", "setChannel", "can't move Gamma: it is locked", ["c", 10])
  await failsWith("Split", "setChannel", "locked channels hold 20 of 100, so it can take at most 80", ["a", 90])
  await failsWith("Split", "setAll", "needs values that sum to 100, not 90", [[50, 20, 20]])
  await failsWith("Split", "setAll", "can't move Gamma: it is locked at 20", [{ a: 40, b: 30, c: 30 }])
  await failsWith("Split", "setChannel", 'has no channel "z"', ["z", 10])
  mounted(mount(mixer, { channels, values, locked: ["b", "c"], commit, commitLock }, `<root aria-label="Held"></root>`))
  await failsWith("Held", "setChannel", "every other channel is locked", ["a", 40])
  expect(commit).toHaveBeenCalledOnce()
})

test("notification matrix: an unknown kind or column, a value that isn't on or off, or locked preferences fail the step", async () => {
  const set = vi.fn()
  const mention = { value: "mention", label: "Mentions" }
  const sound = { value: "sound", label: "Sound" }
  const handle = (locked: string | undefined): NotificationMatrixHandle => ({
    kinds: [mention, { value: "orderDue", label: "Order due" }],
    columns: [sound, { value: "muted", label: "Muted" }],
    rows: () => [],
    isOn: (kind, column) => kind === mention.value && column === sound.value,
    locked: () => locked,
    set,
  })
  mounted(mount(notificationMatrixAgent, { handle: handle(undefined) }, `<root aria-label="Delivery"></root>`))
  await failsWith("Delivery", "setCell", 'has no kind "Digest"; the kinds are "mention", "orderDue"', [
    "Digest",
    "Sound",
  ])
  await failsWith("Delivery", "setCell", 'has no column "Email"; the columns are "sound", "muted"', [
    "Mentions",
    "Email",
  ])
  await failsWith("Delivery", "setCell", 'takes true or false to check or clear the box, not "yes"', [
    "Mentions",
    "Sound",
    "yes",
  ])
  mounted(mount(notificationMatrixAgent, { handle: handle("Only admins.") }, `<root aria-label="Held"></root>`))
  await failsWith("Held", "setCell", "setCell isn't available: Only admins.", ["Order due", "Sound"])
  const already = await agent.act({ steps: [{ ref: "Held", action: "setCell", args: ["mention", "sound", true] }] })
  expect(already.ok, already.error?.message).toBe(true)
  expect(set).not.toHaveBeenCalled()
})

test("safe dial: a refused code, a wrong count, a number off the dial or a disabled dial fail the step", async () => {
  const code = { getValue: () => "", setValue: vi.fn((_next: string): boolean => false) }
  mounted(mount(safeDial, { code, length: 3, numbers: 40 }, `<root aria-label="Vault"></root>`))
  await failsWith("Vault", "enter", "enter was refused by the app.", ["12-07-39"])
  await failsWith("Vault", "enter", "takes 3 numbers, not 2", ["12-07"])
  await failsWith("Vault", "enter", "can't dial 45: the dial runs from 0 to 39", [[12, 45, 7]])
  mounted(mount(safeDial, { code, disabled: true }, `<root aria-label="Locked vault"></root>`))
  await failsWith("Locked vault", "enter", "enter isn't available while the dial is disabled", ["1234"])
  expect(code.setValue).toHaveBeenCalledOnce()
})

test("vinyl scrubber: a refused seek or play, a time past the end or an unknown duration fail the step", async () => {
  const seek = vi.fn((): boolean => false)
  const setPlaying = vi.fn((): boolean => false)
  mounted(mount(vinylScrubber, { duration: 240, seek, setPlaying }, `<root aria-label="Track"></root>`))
  await failsWith("Track", "seek", "seek was refused by the app.", [30])
  await failsWith("Track", "play", "play was refused by the app.")
  await failsWith("Track", "seek", 'takes 0 to 240 seconds or "m:ss", not 900', [900])
  mounted(mount(vinylScrubber, { duration: 0, seek, setPlaying }, `<root aria-label="Loading"></root>`))
  await failsWith("Loading", "seek", "seek isn't available until the media's duration is known", [30])
  expect(seek).toHaveBeenCalledOnce()
  expect(setPlaying).toHaveBeenCalledOnce()
})

test("live sky: denied location, a missing place, a bad coordinate or simulated weather fail the step", async () => {
  const handlers = {
    setLocation: vi.fn(),
    geolocate: vi.fn(() => Promise.resolve({ latitude: 0, longitude: 0 })),
    refresh: vi.fn(() => Promise.resolve()),
  }
  mounted(mount(liveSky, { handlers, geolocation: "denied", hasLocation: false }, `<root aria-label="Sky"></root>`))
  await failsWith("Sky", "geolocate", "geolocate isn't available: the person denied location access in the browser")
  await failsWith("Sky", "refresh", "refresh isn't available before the sky has a place")
  await failsWith("Sky", "setLocation", "can't look a place up by name here", ["Vigo"])
  await failsWith("Sky", "setLocation", "takes a latitude from -90 to 90", [95, 0])
  expect(handlers.geolocate).not.toHaveBeenCalled()
  expect(handlers.setLocation).not.toHaveBeenCalled()
  mounted(mount(liveSky, { handlers, geolocation: "unsupported" }, `<root aria-label="Old browser sky"></root>`))
  await failsWith("Old browser sky", "geolocate", "geolocate isn't available: this browser can't tell where it is")
  mounted(mount(liveSky, { handlers, simulated: true, hasLocation: true }, `<root aria-label="Demo sky"></root>`))
  await failsWith("Demo sky", "refresh", "refresh isn't available while the sky shows simulated weather")
  expect(handlers.refresh).not.toHaveBeenCalled()
  await failsWith("Demo sky", "calibrate", "calibrate isn't available without a photo", [200])
  const calibrate = vi.fn(() => true)
  mounted(mount(liveSky, { handlers: { ...handlers, calibrate } }, `<root aria-label="Photo sky"></root>`))
  await failsWith("Photo sky", "calibrate", "takes a field of view from 20 to 130°, not 200", [180, 200])
  await failsWith("Photo sky", "calibrate", "takes a horizon from 0 to 1 down the photo, not 1.5", [180, 70, 1.5])
  expect(calibrate).not.toHaveBeenCalled()
})

test("range histogram: a refused range, an end that isn't a number or a disabled range fail the step", async () => {
  const view = mounted(
    mount(
      rangeHistogram,
      { defaultValue: { min: 10, max: 20 }, domain: { min: 0, max: 100 }, onValueChange: refuseAgent },
      `<root aria-label="Price"></root>`,
    ),
  )
  await failsWith("Price", "setRange", "setRange was refused by the app.", [30, 40])
  await failsWith("Price", "clear", "clear was refused by the app.")
  await failsWith("Price", "setRange", '`setRange` takes a number for max, not "lots".', [30, "lots"])
  expect(view.state.value).toEqual({ min: 10, max: 20 })
  mounted(mount(rangeHistogram, { disabled: true }, `<root aria-label="Weight"></root>`))
  await failsWith("Weight", "setRange", "takes no setRange now", [1, 2])
})

test("retro tv: a refused switch or a disabled set fails the step", async () => {
  let on = true
  const power = { isPressed: () => on, setPressed: vi.fn((_next: boolean): boolean => false) }
  mounted(mount(retroTv, { power }, `<root aria-label="Sales monitor"></root>`))
  await failsWith("Sales monitor", "powerOff", "powerOff was refused by the app.")
  expect(on).toBe(true)
  power.setPressed.mockImplementation((next: boolean) => {
    on = next
    return true
  })
  mounted(mount(retroTv, { power, disabled: true }, `<root aria-label="Disabled monitor"></root>`))
  await failsWith("Disabled monitor", "powerOff", "powerOff isn't available while the set is disabled")
  expect(on).toBe(true)
})

test("resource history: a refused history, nothing older or an unknown entry fail the step", async () => {
  const loadMore = vi.fn()
  const show = vi.fn()
  let refused: string | undefined = "You can't see this record's history."
  const handle = {
    gate: () => refused,
    refuseMore: () => "there are no older entries",
    loadMore,
    refuseEntry: (entry: string) => `there's no entry ${entry}`,
    show,
    entries: () => [],
  }
  mounted(mount(resourceHistory, { handle }, `<root aria-label="History"></root>`))
  await failsWith("History", "loadMore", "loadMore isn't available: You can't see this record's history.")
  refused = undefined
  await failsWith("History", "loadMore", "loadMore isn't available: there are no older entries.")
  await failsWith("History", "show", "show isn't available: there's no entry r9.", ["r9"])
  expect(loadMore).not.toHaveBeenCalled()
  expect(show).not.toHaveBeenCalled()
})

test("search field: a refused search fails the step", async () => {
  const input = { getValue: () => "login", clear: () => true, focus: () => {} }
  const onSearch = vi.fn(refuseAgent)
  mounted(mount(searchField, { input, onSearch }, `<root aria-label="Search"><input aria-label="Query" /></root>`))
  await failsWith("Search", "submit", "submit was refused by the app.")
  expect(onSearch).toHaveBeenCalledOnce()
})

test("terminal: keystrokes the app refuses, a read-only terminal or one still loading fail the step", async () => {
  const onData = vi.fn(refuseAgent)
  mounted(mount(terminalInput, { onData }, `<root aria-label="Shell keys"></root>`))
  mounted(mount(terminalInput, { onData, readOnly: true }, `<root aria-label="Log keys"></root>`))
  mounted(mount(terminal, {}, `<root aria-label="Shell screen"></root>`))
  await failsWith("Shell keys", "sendInput", "sendInput was refused by the app.", ["ls\r"])
  await failsWith("Shell keys", "run", "run was refused by the app.", ["npm test"])
  expect(onData).toHaveBeenCalledTimes(2)
  const readOnly = await agent.act({ steps: [{ ref: "Log keys", action: "run", args: ["ls"] }] })
  expect(readOnly.ok).toBe(false)
  await failsWith(
    "Shell screen",
    "readScreen",
    "readScreen isn't available until the terminal has loaded (status: idle).",
  )
  await failsWith("Shell screen", "clear", "clear isn't available until the terminal has loaded (status: idle).")
})

test("server filters: filters without apply or clear fail the step", async () => {
  mounted(
    mount(serverFilters, { fields: [{ value: "status", label: "Status" }] }, `<root aria-label="Filters"></root>`),
  )
  await failsWith("Filters", "filter", "filter isn't offered: there is no apply.", ["status", "open"])
  await failsWith("Filters", "clearFilters", "clearFilters isn't offered: there is no clear.")
  const apply = vi.fn()
  mounted(mount(serverFilters, { apply, fields: [] }, `<root aria-label="Other filters"></root>`))
  expect((await agent.act({ steps: [{ ref: "Other filters", action: "filter", args: ["status", "open"] }] })).ok).toBe(
    true,
  )
  expect(apply).toHaveBeenCalledWith("status", "open")
})

test("sidebar: a refused collapse fails the step and keeps it open", async () => {
  const view = mounted(mount(sidebar, { onCollapsedChange: refuseAgent }, `<root aria-label="Navigation"></root>`))
  await failsWith("Navigation", "collapse", "collapse was refused by the app.")
  expect(view.state.collapsed).toBe(false)
  expect((await agent.act({ steps: [{ ref: "Navigation", action: "expand" }] })).ok).toBe(true)
})

test("dialog window: a refused maximize fails the step and keeps the size; a narrow screen has none", async () => {
  const view = mounted(
    mount(dialogWindow, { onMaximizedChange: refuseAgent }, `<root aria-label="Dialog size"></root>`),
  )
  await failsWith("Dialog size", "maximize", "maximize was refused by the app.")
  expect(view.state.maximized).toBe(false)
  expect((await agent.act({ steps: [{ ref: "Dialog size", action: "restore" }] })).ok).toBe(true)
  const narrow = mounted(mount(dialogWindow, { available: false }, `<root aria-label="Phone size"></root>`))
  await failsWith("Phone size", "maximize", "maximize isn't available while the dialog fills the screen.")
  expect(narrow.state.maximized).toBe(false)
})

test("sortable: a refused reorder fails the step and keeps the order", async () => {
  const view = mounted(
    mount(
      sortable,
      { defaultValue: ["apple", "banana"], agentMoves: true, onValueChange: refuseAgent },
      `<root aria-label="Fruits"><entry value="apple">apple</entry><entry value="banana">banana</entry></root>`,
    ),
  )
  await failsWith("Fruits", "reorder", "reorder was refused by the app.", [["banana", "apple"]])
  await failsWith("Fruits", "move", "move was refused by the app.", ["banana", 0])
  expect(view.state.value).toEqual(["apple", "banana"])
})

test("a refusal from app code is an ActionRefusedError with its kind; a press gets false", () => {
  const view = mounted(mount(sidebar, { onCollapsedChange: refuseAgent }, `<root aria-label="Navigation"></root>`))
  expect(view.api.collapse({ reason: "trigger-press" })).toBe(true)
  const refusing = mounted(
    mount(sidebar, { onCollapsedChange: (_value, details) => details.cancel() }, `<root aria-label="Other"></root>`),
  )
  expect(refusing.api.collapse({ reason: "trigger-press" })).toBe(false)
  let caught: unknown
  try {
    refusing.api.collapse()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(ActionRefusedError)
  expect(caught).toMatchObject({ action: "collapse", kind: "refused" })
})

test("parseActionRefusal tells a refusal from another failure in agent.act()'s step error", async () => {
  mounted(
    mount(
      gitTree,
      { lookup: tree, defaultExpanded: ["src"], onExpandedChange: refuseAgent },
      `<root aria-label="Files"></root>`,
    ),
  )
  const refused = await agent.act({ steps: [{ ref: "Files", action: "collapse", args: ["src"] }] })
  expect(refused.error?.message).toBe("collapse was refused by the app. [refused:collapse]")
  expect(parseActionRefusal(refused.error)).toEqual({
    action: "collapse",
    kind: "refused",
    text: "collapse was refused by the app.",
  })
  const other = await agent.act({ steps: [{ ref: "Files", action: "open", args: ["src/a.ts"] }] })
  expect(other.ok).toBe(false)
  expect(parseActionRefusal(other.error)).toBeNull()
  const missing = await agent.act({ steps: [{ ref: "Nothing by this name", action: "open" }] })
  expect(parseActionRefusal(missing.error?.message)).toBeNull()

  mounted(mount(conversation, { hasOlder: false, onLoadOlder: vi.fn() }, `<root aria-label="Chat"><log></log></root>`))
  const unavailableStep = await agent.act({ steps: [{ ref: "Chat", action: "loadOlder" }] })
  expect(parseActionRefusal(unavailableStep.error)).toMatchObject({ action: "loadOlder", kind: "unavailable" })
})

test("parseActionRefusal reads the error, a message the bridge prefixed, and leaves redacted ones alone", () => {
  const error = new ActionRefusedError("start", "unavailable", "start isn't available while listening.")
  expect(error.message).toBe("start isn't available while listening. [unavailable:start]")
  expect(error.text).toBe("start isn't available while listening.")
  expect(parseActionRefusal(error)).toEqual({ action: "start", kind: "unavailable", text: error.text })
  expect(parseActionRefusal(`start on Voice (c2) failed: ${error.message}`)).toMatchObject({ action: "start" })
  expect(parseActionRefusal("start on Voice (c2) failed: [redacted]")).toBeNull()
  expect(parseActionRefusal(new Error('Card "a" can\'t be moved.'))).toBeNull()
  expect(parseActionRefusal(undefined)).toBeNull()
})

test("led matrix: refused messages or pause, and messages with no text, fail the step and the sign keeps going", async () => {
  const view = mounted(
    mount(
      ledMatrix,
      { defaultMessages: ["Open"], onMessagesChange: refuseAgent, onPausedChange: refuseAgent },
      `<root aria-label="Shop sign"></root>`,
    ),
  )
  await failsWith("Shop sign", "setMessages", "setMessages was refused by the app.", [["Closed"]])
  await failsWith("Shop sign", "pause", "pause was refused by the app.")
  await failsWith("Shop sign", "setMessages", "setMessages takes a list of messages with text", [["  "]])
  expect(view.state.messages).toEqual(["Open"])
  expect(view.state.paused).toBe(false)
})

test("neon sign: a refused switch fails the step and the tubes stay as they were", async () => {
  const view = mounted(mount(neonSign, { onOnChange: refuseAgent }, `<root aria-label="Studio"></root>`))
  await failsWith("Studio", "turnOff", "turnOff was refused by the app.")
  expect(view.state.on).toBe(true)
})

test("chalkboard: a refused write, or content that isn't text or blocks, fails the step and the board keeps its words", async () => {
  const view = mounted(
    mount(chalkboard, { defaultContent: "# Soup", onContentChange: refuseAgent }, `<root aria-label="Menu"></root>`),
  )
  await failsWith("Menu", "write", "write was refused by the app.", ["# Stew"])
  await failsWith("Menu", "write", "write takes text, a line each", [[{ type: "poster" }]])
  expect(view.state.content).toBe("# Soup")
})

test("teletext: a missing page, a page out of range, a colour key with no link or a refused tune fail the step", async () => {
  const pages = {
    100: {
      title: "Index",
      rows: [],
      fastext: { red: { page: 101, label: "News" }, green: { page: 300, label: "Sport" } },
    },
    101: { title: "News", rows: [] },
  }
  const view = mounted(mount(teletext, { pages }, `<root aria-label="Teletext"></root>`))
  await failsWith("Teletext", "goToPage", "goToPage can't find page 555: this service has 100, 101", [555])
  await failsWith("Teletext", "goToPage", "goToPage takes a page from 100 to 899, not 42", [42])
  await failsWith("Teletext", "fastext", "fastext has no blue link on page 100", ["blue"])
  await failsWith("Teletext", "fastext", "fastext can't find page 300", ["green"])
  await failsWith("Teletext", "fastext", "fastext takes red, green, yellow or blue, not purple", ["purple"])
  expect(view.state.page).toBe(100)
  const refused = mounted(
    mount(teletext, { pages, onPageChange: refuseAgent }, `<root aria-label="Refusing set"></root>`),
  )
  await failsWith("Refusing set", "goToPage", "goToPage was refused by the app.", [101])
  expect(refused.state.page).toBe(100)
})

test("pairing code: copy and confirm of a hidden code, confirm outside its mode or without a boolean fail the step", async () => {
  const hidden = mounted(
    mount(
      pairingCode,
      { copyText: "BCDF-GHJK", agentHidden: true, compare: "confirm" },
      `<root aria-label="Hidden code"></root>`,
    ),
  )
  await failsWith("Hidden code", "copy", "copy isn't available: the code is hidden from agents")
  await failsWith("Hidden code", "confirm", "confirm isn't available: the code is hidden from agents", [true])
  expect(hidden.state.matches).toBe(null)
  mounted(mount(pairingCode, { copyText: "BCDF-GHJK" }, `<root aria-label="Shown code"></root>`))
  await failsWith("Shown code", "confirm", "confirm isn't available: this code isn't compared by confirmation", [true])
  mounted(mount(pairingCode, { copyText: "BCDF-GHJK", compare: "confirm" }, `<root aria-label="Compared code"></root>`))
  await failsWith("Compared code", "confirm", "confirm takes true when the codes match and false when they don't", [
    "yes",
  ])
})

test("device approval: deny after expiry, approve while the codes differ, and a second decision fail the step", async () => {
  const onApprove = vi.fn()
  const onDeny = vi.fn()
  const view = mounted(
    mount(
      deviceApproval,
      { onApprove, onDeny, approveBlocked: "the typed code doesn't match the device's code" },
      `<root aria-label="Studio laptop"></root>`,
    ),
  )
  expect(() => view.api.approve()).toThrow("approve isn't available: the typed code doesn't match the device's code")
  mounted(
    mount(
      deviceApprovalApprove,
      { approve: (event?: Event) => view.api.approve(event) },
      `<root aria-label="Approve"></root>`,
    ),
  )
  const step = await createAgent({ allow: () => true }).act({ steps: [{ ref: "Approve", action: "approve" }] })
  expect(step.error?.message).toContain("approve isn't available: the typed code doesn't match")
  expect(onApprove).not.toHaveBeenCalled()
  await agent.act({ steps: [{ ref: "Studio laptop", action: "deny" }] })
  expect(onDeny).toHaveBeenCalledTimes(1)
  await failsWith("Studio laptop", "deny", "deny isn't available: the device was already denied")
  const expiring = mounted(mount(deviceApproval, { onApprove, onDeny }, `<root aria-label="Old tablet"></root>`))
  expiring.api.expire()
  await failsWith("Old tablet", "deny", "deny isn't available: the request has expired")
  expect(expiring.state.expired).toBe(true)
  expect(onDeny).toHaveBeenCalledTimes(1)
})

test("device approval: an approve the app blocks fails with the app's reason, and the state stays", async () => {
  const onApprove = vi.fn()
  const reason = "Your role can't grant any of these permissions."
  const view = mounted(
    mount(deviceApproval, { onApprove, approveBlocked: reason }, `<root aria-label="Build agent"></root>`),
  )
  expect(() => view.api.approve()).toThrow(`approve isn't available: ${reason}`)
  mounted(
    mount(
      deviceApprovalApprove,
      { approve: (event?: Event) => view.api.approve(event) },
      `<root aria-label="Approve"></root>`,
    ),
  )
  const step = await createAgent({ allow: () => true }).act({ steps: [{ ref: "Approve", action: "approve" }] })
  expect(step.ok).toBe(false)
  expect(parseActionRefusal(step.error)).toMatchObject({ action: "approve", kind: "unavailable" })
  expect(step.error?.message).toContain(reason)
  expect(onApprove).not.toHaveBeenCalled()
  expect(view.state).toMatchObject({ pending: null, decided: null, error: null })
})

test("connected account: an action its status doesn't offer, without its callback or while another runs fails the step", async () => {
  const onConnect = vi.fn()
  const onCancel = vi.fn(() => new Promise(() => undefined))
  const linked = mounted(
    mount(connectedAccount, { status: "connected", onConnect, onCancel }, `<root aria-label="Linked"></root>`),
  )
  await failsWith("Linked", "connect", "connect isn't available: the account is connected")
  await failsWith("Linked", "cancel", "cancel isn't available: the account is connected")
  await failsWith("Linked", "disconnect", "disconnect isn't available: the panel has no onDisconnect")
  expect(linked.state.confirmingDisconnect).toBe(false)
  const waiting = mounted(
    mount(connectedAccount, { status: "pending", onCancel }, `<root aria-label="Waiting"></root>`),
  )
  await agent.act({ steps: [{ ref: "Waiting", action: "cancel" }] })
  await failsWith("Waiting", "cancel", "cancel isn't available while cancel is running")
  expect(onCancel).toHaveBeenCalledTimes(1)
  expect(waiting.state.status).toBe("pending")
  expect(onConnect).not.toHaveBeenCalled()
})

test("device code prompt: open and copyLink of a hidden or expired code fail the step", async () => {
  const opened = vi.fn()
  vi.stubGlobal("open", opened)
  mounted(
    mount(
      deviceCodePrompt,
      { verificationUri: "https://provider.example/device", agentHidden: true },
      `<root aria-label="Hidden prompt"></root>`,
    ),
  )
  await failsWith("Hidden prompt", "open", "open isn't available: the code and its link are hidden from agents")
  await failsWith("Hidden prompt", "copyLink", "copyLink isn't available: the code and its link are hidden from agents")
  const expired = mounted(
    mount(
      deviceCodePrompt,
      { verificationUri: "https://provider.example/device" },
      `<root aria-label="Old prompt"></root>`,
    ),
  )
  expired.api.expire()
  await failsWith("Old prompt", "open", "open isn't available: the code has expired")
  expect(expired.state.expired).toBe(true)
  expect(opened).not.toHaveBeenCalled()
})

test("secret list: select or selectAll on a list that isn't selectable, an unknown or disabled secret, or a refused change fail the step", async () => {
  const secrets = [
    { value: "openai", label: "OpenAI key" },
    { value: "stripe", label: "Stripe key" },
  ]
  mounted(mount(secretList, { secrets }, `<root aria-label="Plain keys"></root>`))
  await failsWith("Plain keys", "select", "select isn't available: the list isn't selectable", ["openai"])
  await failsWith("Plain keys", "selectAll", "selectAll isn't available: the list isn't selectable", [true])
  const onSelectedIdsChange = vi.fn(refuseAgent)
  const view = mounted(
    mount(
      secretList,
      {
        secrets,
        selectable: true,
        unselectable: [{ id: "stripe", reason: "Already on your account" }],
        onSelectedIdsChange,
      },
      `<root aria-label="Local keys"></root>`,
    ),
  )
  await failsWith("Local keys", "select", `select has no secret named "AWS key"`, ["AWS key"])
  await failsWith(
    "Local keys",
    "select",
    "select isn't available: Stripe key can't be selected: Already on your account",
    ["stripe"],
  )
  await failsWith("Local keys", "select", "select takes true to select and false to deselect", ["openai", "yes"])
  await failsWith("Local keys", "select", "select was refused by the app.", ["openai key"])
  await failsWith("Local keys", "selectAll", "selectAll was refused by the app.", [true])
  expect(view.state.selectedIds).toEqual([])
  expect(view.state.selected).toEqual([])
  expect(onSelectedIdsChange).toHaveBeenCalledTimes(2)
  const locked = mounted(
    mount(
      secretList,
      { secrets: [secrets[1]!], selectable: true, unselectable: [{ id: "stripe", reason: null }] },
      `<root aria-label="Locked keys"></root>`,
    ),
  )
  await failsWith("Locked keys", "select", "select isn't available: Stripe key can't be selected.", ["stripe"])
  await failsWith("Locked keys", "selectAll", "selectAll isn't available: no secret can be selected", [true])
  expect(locked.state.selectedIds).toEqual([])
})

test("secret list: replace and delete on a list without onReplace or onDelete fail the step with why", async () => {
  const view = mounted(
    mount(
      secretList,
      { secrets: [{ value: "openai", label: "OpenAI key" }], selectable: true },
      `<root aria-label="Chooser"></root>`,
    ),
  )
  await failsWith("Chooser", "replace", "replace isn't offered: the list has no onReplace.", ["openai"])
  await failsWith("Chooser", "delete", "delete isn't offered: the list has no onDelete.", ["openai"])
  expect(view.state.deleting).toBeNull()
})

test("device approval items: an unknown or disabled item, a locked block or a refused change fail select; confirmMarker needs a selected, marked item", async () => {
  const items = [
    { value: "openai", label: "OpenAI key" },
    { value: "github", label: "GitHub token" },
    { value: "stripe", label: "Stripe key" },
  ]
  const onSelectedIdsChange = vi.fn(refuseAgent)
  const view = mounted(
    mount(
      deviceApprovalItems,
      { items, unselectable: [{ id: "stripe", reason: "Your role can't upload payment keys" }], onSelectedIdsChange },
      `<root aria-label="Keys to upload"></root>`,
    ),
  )
  await failsWith("Keys to upload", "select", `select has no item named "AWS key"`, ["AWS key"])
  await failsWith(
    "Keys to upload",
    "select",
    "select isn't available: Stripe key can't be selected: Your role can't upload payment keys",
    ["stripe"],
  )
  await failsWith("Keys to upload", "select", "select was refused by the app.", ["OPENAI KEY"])
  expect(view.state.selectedIds).toEqual([])
  mounted(
    mount(
      deviceApprovalItems,
      { items, locked: "the device was already approved" },
      `<root aria-label="Sent keys"></root>`,
    ),
  )
  await failsWith("Sent keys", "select", "select isn't available: the device was already approved", ["openai"])
  const markers = mounted(
    mount(
      deviceApprovalMarkers,
      { items, marked: [{ id: "openai", confirmations: ["Replace the existing key"] }], selectedIds: ["github"] },
      `<root aria-label="Confirmations"></root>`,
    ),
  )
  await failsWith("Confirmations", "confirmMarker", `confirmMarker has no item named "AWS key"`, ["AWS key"])
  await failsWith(
    "Confirmations",
    "confirmMarker",
    "confirmMarker isn't available: GitHub token has nothing to confirm",
    ["github"],
  )
  await failsWith("Confirmations", "confirmMarker", "confirmMarker isn't available: OpenAI key isn't selected", [
    "openai",
  ])
  expect(markers.state.confirmedIds).toEqual([])
})

test("device approval markers: an item with several confirmations needs which one, by an index in range or its text", async () => {
  const items = [{ value: "openai", label: "OpenAI key" }]
  const onTickedChange = vi.fn(refuseAgent)
  const markers = mounted(
    mount(
      deviceApprovalMarkers,
      {
        items,
        marked: [{ id: "openai", confirmations: ["Replace the existing key", null] }],
        selectedIds: ["openai"],
        onTickedChange,
      },
      `<root aria-label="Confirmations"></root>`,
    ),
  )
  await failsWith(
    "Confirmations",
    "confirmMarker",
    "confirmMarker needs which confirmation of OpenAI key: it has 2, by index from 0 to 1 or by its text",
    ["openai"],
  )
  await failsWith(
    "Confirmations",
    "confirmMarker",
    "confirmMarker has no confirmation 2 for OpenAI key: its indexes run from 0 to 1",
    ["openai", true, 2],
  )
  await failsWith(
    "Confirmations",
    "confirmMarker",
    `confirmMarker has no confirmation "Revoke the old key" for OpenAI key`,
    ["openai", true, "Revoke the old key"],
  )
  await failsWith("Confirmations", "confirmMarker", "confirmMarker takes the confirmation's index or its text", [
    "openai",
    true,
    { index: 1 },
  ])
  expect(onTickedChange).not.toHaveBeenCalled()
  await failsWith("Confirmations", "confirmMarker", "confirmMarker was refused by the app.", [
    "openai",
    true,
    "REPLACE THE EXISTING KEY",
  ])
  expect(markers.state.ticked).toEqual([])
  expect(markers.state.missing).toEqual(["OpenAI key: Replace the existing key", "OpenAI key: confirmation 1"])
})

test("App SDK resource: an action the resource's can refuses fails with why, and nothing runs", async () => {
  const listed = vi.fn(async () => [])
  const handle = {
    gate: (action: string) => (action === ResourceAction.create ? "Read only." : undefined),
    list: listed,
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    restore: vi.fn(),
    export: vi.fn(),
    openRelated: vi.fn(),
  }
  mounted(mount(resourceAgent, { handle }, `<root aria-label="Customer records"></root>`))
  await failsWith("Customer records", "create", "create isn't available: Read only.", [{ values: {} }])
  expect(handle.create).not.toHaveBeenCalled()
  expect((await agent.act({ steps: [{ ref: "Customer records", action: "list" }] })).ok).toBe(true)
  expect(listed).toHaveBeenCalledOnce()
})

function later<Value>(ms: number, settle: () => Value) {
  return new Promise<Value>((resolve, reject) =>
    setTimeout(() => {
      try {
        resolve(settle())
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    }, ms),
  )
}

test("App SDK action: run with its row outside target fails with the shape, and the step waits for the run", async () => {
  const ran: unknown[] = []
  const handle = {
    gate: (target: unknown) => (target === undefined ? "it needs a row" : undefined),
    run: (target: unknown) =>
      later(120, () => {
        if (isRecord(target) && target.id === 9) throw new ActionRefusedError("orders.ship", "unavailable", "no row 9.")
        ran.push(target)
        return "shipped"
      }),
  }
  mounted(mount(resourceAction, { handle, actionId: "orders.ship" }, `<root aria-label="orders.ship"></root>`))
  await failsWith("orders.ship", "run", `"id" isn't an argument of run; pass run({ target: { id }, input })`, [
    { id: 1 },
  ])
  await failsWith("orders.ship", "run", "orders.ship isn't available: it needs a row.")
  await failsWith("orders.ship", "run", "no row 9.", [{ target: { id: 9 } }])
  expect(ran).toEqual([])
  const done = await agent.act({ steps: [{ ref: "orders.ship", action: "run", args: [{ target: { id: 1 } }] }] })
  expect(done.ok).toBe(true)
  expect(ran).toEqual([{ id: 1 }])
})

test("App SDK action: a refusal is worded in the layer's language and carries its parts in fields", async () => {
  const run = vi.fn(async () => "paid")
  const handle = { refusal: dataLabelsEs.refusal, gate: () => "Tu rol solo puede consultar.", run }
  const view = mounted(
    mount(resourceAction, { handle, actionId: "orders.markPaid" }, `<root aria-label="orders.markPaid"></root>`),
  )
  const result = await agent.act({
    steps: [{ ref: "orders.markPaid", action: "run", args: [{ target: { id: 7 } }] }],
  })
  expect(result.ok).toBe(false)
  expect(result.error?.message).toBe(
    "orders.markPaid no está disponible: Tu rol solo puede consultar. [unavailable:orders.markPaid]",
  )
  expect(parseActionRefusal(result.error)).toEqual({
    action: "orders.markPaid",
    kind: "unavailable",
    text: "orders.markPaid no está disponible: Tu rol solo puede consultar.",
    reason: undefined,
  })
  expect(run).not.toHaveBeenCalled()
  let thrown: unknown
  try {
    view.api.run({ target: { id: 7 } })
  } catch (error) {
    thrown = error
  }
  expect(thrown).toBeInstanceOf(ActionRefusedError)
  const refused = thrown instanceof ActionRefusedError ? thrown : undefined
  expect(refused?.refusal).toEqual({
    action: "orders.markPaid",
    code: "unavailable",
    reason: "Tu rol solo puede consultar",
  })
  expect(JSON.parse(JSON.stringify(refused))).toMatchObject({
    code: "unavailable",
    reason: "Tu rol solo puede consultar",
  })
  expect(parseActionRefusal(thrown)?.reason).toBe("Tu rol solo puede consultar")
})

test("App SDK refusals: the sentence comes from the given wording, and parseActionRefusal reads their fields", () => {
  const spanish = new AppActionRefusedError(
    "orders.markPaid",
    { kind: DecisionKind.denied, code: RefusalKind.unavailable, reason: "Tu rol solo puede consultar." },
    dataLabelsEs.refusal,
  )
  expect(spanish).toBeInstanceOf(AppActionRefusedError)
  expect(spanish.message).toBe(
    "orders.markPaid no está disponible: Tu rol solo puede consultar. [unavailable:orders.markPaid]",
  )
  expect(spanish.decision).toEqual({
    kind: DecisionKind.denied,
    code: RefusalKind.unavailable,
    reason: "Tu rol solo puede consultar.",
  })
  expect(parseActionRefusal(spanish)).toEqual({
    action: "orders.markPaid",
    kind: "unavailable",
    text: "orders.markPaid no está disponible: Tu rol solo puede consultar.",
    reason: "Tu rol solo puede consultar",
  })
  expect(
    new AppActionRefusedError(
      "archive",
      { kind: DecisionKind.denied, code: RefusalKind.unavailable, reason: "read only" },
      dataLabelsEn.refusal,
    ).message,
  ).toBe("archive isn't available: read only. [unavailable:archive]")
})

test("App SDK list, draft and navigation: an unknown filter, a missing draft and a forbidden page fail with why", async () => {
  const filterable = "status"
  const view = {
    filter: (field: unknown) => (field === filterable ? undefined : `no filter named "${String(field)}"`),
    search: () => undefined,
    sort: () => undefined,
    page: () => "there are 4 pages",
    applyView: () => undefined,
    saveView: async () => undefined,
    checkSaved: (id: unknown) => (id === "es" ? '"es" is a preset from the code' : undefined),
    updateView: async () => undefined,
    renameView: async () => undefined,
    setDefaultView: async () => undefined,
    checkShare: (_id: unknown, audience: unknown) =>
      audience === "support" ? "you can't share with support" : undefined,
    shareView: vi.fn(async () => undefined),
    select: () => undefined,
    selectAllMatching: () => undefined,
    clearSelection: () => undefined,
    checkLink: () => 'no filter named "color"',
    link: () => "https://example.test/customers",
    checkCell: () => "You don't have permission",
    editCell: async () => undefined,
  }
  mounted(mount(resourceView, { handle: view }, `<root aria-label="Customers list"></root>`))
  await failsWith("Customers list", "filter", `filter isn't available: no filter named "color".`, ["color", "red"])
  await failsWith("Customers list", "page", "page isn't available: there are 4 pages.", [9])
  await failsWith("Customers list", "updateView", `updateView isn't available: "es" is a preset from the code.`, ["es"])
  await failsWith("Customers list", "shareView", "shareView isn't available: you can't share with support.", [
    "v1",
    "support",
  ])
  expect(view.shareView).not.toHaveBeenCalled()
  await failsWith("Customers list", "link", `link isn't available: no filter named "color".`, [
    { filter: { color: "red" } },
  ])
  await failsWith("Customers list", "editCell", "editCell isn't available: You don't have permission.", [
    "7",
    "name",
    "Ada",
  ])
  mounted(
    mount(
      resourceDraft,
      { handle: { discard: () => undefined, restore: () => "there is no draft" } },
      `<root aria-label="Customer draft"></root>`,
    ),
  )
  await failsWith("Customer draft", "restore", "restore isn't available: there is no draft.")
  const navigate = vi.fn(() => "Admins only.")
  mounted(
    mount(
      navAgent,
      { handle: { navigate, pin: () => undefined, unpin: () => undefined, pages: () => [] } },
      `<root aria-label="Pages"></root>`,
    ),
  )
  await failsWith("Pages", "navigate", "navigate isn't available: Admins only.", ["settings"])
  expect(navigate).toHaveBeenCalledWith("settings")
})

test("nav tenant switcher: a tenant the user can't reach, or creating where the app doesn't allow it, fails the step", async () => {
  const switched = vi.fn()
  const handle: NavTenantSwitcherHandle = {
    tenants: () => [
      { value: "acme", label: "Acme", active: true },
      { value: "initech", label: "Initech", active: false },
    ],
    refuse: (tenant) => (tenant === "acme" ? undefined : "you can't switch to Initech."),
    switch: switched,
    refuseCreate: () => "this app doesn't create workspaces",
    create: vi.fn(),
  }
  mounted(mount(navTenantSwitcher, { handle, active: "acme" }, `<root aria-label="Workspace"></root>`))
  await failsWith("Workspace", "switch", "switch isn't available: you can't switch to Initech", ["Initech"])
  await failsWith("Workspace", "create", "create isn't available: this app doesn't create workspaces", ["Hooli"])
  expect(switched).not.toHaveBeenCalled()
  const already = await agent.act({ steps: [{ ref: "Workspace", action: "switch", args: ["acme"] }] })
  expect(already.ok, already.error?.message).toBe(true)
})
