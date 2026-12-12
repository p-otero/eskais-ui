import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"
import { isRecord } from "@/lib/narrow"

type Gate = string | undefined

type Worded = { refusal?: UnavailableWording | undefined }

type ResourceAgentHandle = Worded & {
  gate(action: string): Gate
  list(args: unknown): Promise<unknown>
  get(args: unknown): Promise<unknown>
  create(args: unknown): Promise<unknown>
  update(args: unknown): Promise<unknown>
  restore(args: unknown): Promise<unknown>
  export(args: unknown): Promise<unknown>
  openRelated(args: unknown): Promise<unknown>
}

type ResourceRemoveHandle = Worded & {
  gate(): Gate
  remove(args: unknown): Promise<unknown>
}

function gated<Result>(action: string, gate: Gate, run: () => Result, wording?: UnavailableWording): Result {
  if (gate !== undefined) return unavailableBecause(action, gate, wording)
  return run()
}

const notReady = "isn't available: the resource isn't ready"
const noPreview = "this action has no preview"

// Security: the agent bridge passes arguments unchecked; each handle parses them and the service validates values.
const resourceAgent = definePrimitive({
  name: "resource",
  options: { handle: "value", resourceKey: "string" },
  state: (options: { handle?: ResourceAgentHandle; resourceKey?: string }) => ({ key: options.resourceKey ?? "" }),
  sync: (options) => ({ key: options.resourceKey ?? "" }),
  api: (context) => {
    const handle = () => context.options().handle
    const call = (action: keyof Omit<ResourceAgentHandle, "gate" | "refusal">, args: unknown) => {
      const current = handle()
      if (!current) return unavailable(action, notReady)
      return gated(action, current.gate(action), () => current[action](args), current.refusal)
    }
    return {
      list: (args?: unknown) => call("list", args),
      get: (args?: unknown) => call("get", args),
      create: (args?: unknown) => call("create", args),
      update: (args?: unknown) => call("update", args),
      restore: (args?: unknown) => call("restore", args),
      export: (args?: unknown) => call("export", args),
      openRelated: (args?: unknown) => call("openRelated", args),
    }
  },
  slots: (slot) => ({
    root: slot({ role: "group", attrs: (state) => ({ "data-resource": state.key }) }),
  }),
  agent: { actions: ["list", "get", "create", "update", "restore", "export", "openRelated"] },
})

const resourceRemove = definePrimitive({
  name: "resource-remove",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceRemoveHandle }) => ({}),
  api: (context) => ({
    remove(args?: unknown) {
      const handle = context.options().handle
      if (!handle) return unavailable("remove", notReady)
      return gated("remove", handle.gate(), () => handle.remove(args), handle.refusal)
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["remove"] },
})

type ResourceViewHandle = Worded & {
  filter(field: unknown, value: unknown): Gate
  search(text: unknown): Gate
  sort(field: unknown, direction: unknown): Gate
  page(page: unknown): Gate
  applyView(id: unknown): Gate
  saveView(label: unknown): Promise<unknown>
  /** Why a saved view can't change (unknown, or a preset from the code), or nothing. */
  checkSaved(id: unknown): Gate
  updateView(id: unknown): Promise<unknown>
  renameView(id: unknown, label: unknown): Promise<unknown>
  setDefaultView(id: unknown): Promise<unknown>
  /** Why the saved view can't be shared with `audience` (the groups' ids or names), or nothing. */
  checkShare(id: unknown, audience: unknown): Gate
  shareView(id: unknown, audience: unknown): Promise<unknown>
  select(ids: unknown): Gate
  selectAllMatching(): Gate
  clearSelection(): Gate
  /** Why `state` has no link (an unknown filter or scope, a page below 1), or nothing. */
  checkLink(state: unknown): Gate
  /** The absolute URL of the view now, or of `state` over the list's initial one. */
  link(state: unknown): string
  /** Why the cell of the row with `id` on this page can't be edited (no such row or editable column, no permission), or nothing. */
  checkCell(id: unknown, column: unknown): Gate
  editCell(id: unknown, column: unknown, value: unknown): Promise<unknown>
}

function settle(action: string, gate: Gate, wording?: UnavailableWording) {
  if (gate !== undefined) return unavailableBecause(action, gate, wording)
  return true
}

const resourceView = definePrimitive({
  name: "resource-view",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceViewHandle }) => ({}),
  api: (context) => {
    const handle = () => context.options().handle
    const run = (action: string, step: (current: ResourceViewHandle) => Gate) => {
      const current = handle()
      if (!current) return unavailable(action, notReady)
      return settle(action, step(current), current.refusal)
    }
    return {
      filter: (field?: unknown, value?: unknown) => run("filter", (current) => current.filter(field, value)),
      search: (text?: unknown) => run("search", (current) => current.search(text)),
      sort: (field?: unknown, direction?: unknown) => run("sort", (current) => current.sort(field, direction)),
      page: (page?: unknown) => run("page", (current) => current.page(page)),
      applyView: (id?: unknown) => run("applyView", (current) => current.applyView(id)),
      saveView(label?: unknown) {
        const current = handle()
        if (!current) return unavailable("saveView", notReady)
        return current.saveView(label)
      },
      updateView(id?: unknown) {
        const current = handle()
        if (!current) return unavailable("updateView", notReady)
        return gated("updateView", current.checkSaved(id), () => current.updateView(id), current.refusal)
      },
      renameView(id?: unknown, label?: unknown) {
        const current = handle()
        if (!current) return unavailable("renameView", notReady)
        if (typeof label !== "string" || label.trim() === "")
          return unavailable("renameView", "isn't available: a view needs a name")
        return gated("renameView", current.checkSaved(id), () => current.renameView(id, label), current.refusal)
      },
      setDefaultView(id?: unknown) {
        const current = handle()
        if (!current) return unavailable("setDefaultView", notReady)
        const gate = id === undefined || id === null ? undefined : current.checkSaved(id)
        return gated("setDefaultView", gate, () => current.setDefaultView(id), current.refusal)
      },
      shareView(id?: unknown, audience?: unknown) {
        const current = handle()
        if (!current) return unavailable("shareView", notReady)
        return gated(
          "shareView",
          current.checkShare(id, audience),
          () => current.shareView(id, audience),
          current.refusal,
        )
      },
      select: (ids?: unknown) => run("select", (current) => current.select(ids)),
      selectAllMatching: () => run("selectAllMatching", (current) => current.selectAllMatching()),
      clearSelection: () => run("clearSelection", (current) => current.clearSelection()),
      link(state?: unknown) {
        const current = handle()
        if (!current) return unavailable("link", notReady)
        return gated("link", current.checkLink(state), () => current.link(state), current.refusal)
      },
      editCell(id?: unknown, column?: unknown, value?: unknown) {
        const current = handle()
        if (!current) return unavailable("editCell", notReady)
        const gate = current.checkCell(id, column)
        return gated("editCell", gate, () => current.editCell(id, column, value), current.refusal)
      },
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: {
    actions: [
      "filter",
      "search",
      "sort",
      "page",
      "applyView",
      "saveView",
      "updateView",
      "renameView",
      "setDefaultView",
      "shareView",
      "select",
      "selectAllMatching",
      "clearSelection",
      "link",
      "editCell",
    ],
  },
})

type ResourceViewRemoveHandle = Worded & {
  gate(id: unknown): Gate
  removeView(id: unknown): Promise<unknown>
}

const resourceViewRemove = definePrimitive({
  name: "resource-view-remove",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceViewRemoveHandle }) => ({}),
  api: (context) => ({
    removeView(id?: unknown) {
      const handle = context.options().handle
      if (!handle) return unavailable("removeView", notReady)
      return gated("removeView", handle.gate(id), () => handle.removeView(id), handle.refusal)
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["removeView"] },
})

type ResourceQuickCreateHandle = Worded & {
  gate(): Gate
  create(args: unknown): Promise<unknown>
}

const resourceQuickCreate = definePrimitive({
  name: "resource-quick-create",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceQuickCreateHandle }) => ({}),
  api: (context) => ({
    create(args?: unknown) {
      const handle = context.options().handle
      if (!handle) return unavailable("create", notReady)
      return gated("create", handle.gate(), () => handle.create(args), handle.refusal)
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["create"] },
})

type ResourceActionHandle = Worded & {
  /** Why the action can't run on this target (its shape, a missing row, a refusal), or nothing. */
  gate(target: unknown): Gate
  run(target: unknown, input: unknown): Promise<unknown>
  /** Whether the action declares a `preview`. */
  previews?: boolean
  preview?: (target: unknown, input: unknown) => Promise<unknown>
}

const runArguments = new Set(["target", "input"])

function argumentsProblem(args: unknown): Gate {
  if (args === undefined || args === null) return undefined
  const example = "pass run({ target: { id }, input })"
  if (!isRecord(args)) return `its argument is an object; ${example}`
  const unknown = Object.keys(args).filter((key) => !runArguments.has(key))
  if (unknown.length === 0) return undefined
  return `${unknown.map((key) => `"${key}"`).join(", ")} isn't an argument of run; ${example}`
}

const resourceAction = definePrimitive({
  name: "resource-action",
  options: { handle: "value", actionId: "string" },
  state: (options: {
    handle?: ResourceActionHandle
    actionId?: string
  }): { id: string; pending: boolean; error: unknown; preview: unknown } => ({
    id: options.actionId ?? "",
    pending: false,
    error: null,
    preview: null,
  }),
  sync: (options) => ({ id: options.actionId ?? "" }),
  api: (context) => {
    let destroyed = false
    context.onDestroy(() => {
      destroyed = true
    })
    const track = (running: Promise<unknown>) => {
      context.store.set({ pending: true, error: null })
      running.then(
        () => {
          if (!destroyed) context.store.set({ pending: false })
        },
        (error: unknown) => {
          if (!destroyed) context.store.set({ pending: false, error })
        },
      )
      return running
    }
    return {
      /** Settles before an agent's step ends: the step fails with why the action didn't run. */
      run(args?: unknown) {
        const { handle, actionId: id = "run" } = context.options()
        if (!handle) return unavailable(id, notReady)
        const problem = argumentsProblem(args)
        if (problem !== undefined) return unavailableBecause(id, problem, handle.refusal)
        const target = isRecord(args) ? args.target : undefined
        const input = isRecord(args) ? args.input : undefined
        return gated(id, handle.gate(target), () => track(handle.run(target, input)), handle.refusal)
      },
      /** What `run` with the same arguments would change, without changing it: read it from the state's `preview`. */
      preview(args?: unknown) {
        const { handle } = context.options()
        if (!handle) return unavailable("preview", notReady)
        const problem = argumentsProblem(args)
        if (problem !== undefined) return unavailableBecause("preview", problem, handle.refusal)
        const { preview } = handle
        if (handle.previews !== true || !preview) return unavailableBecause("preview", noPreview, handle.refusal)
        const target = isRecord(args) ? args.target : undefined
        const input = isRecord(args) ? args.input : undefined
        return gated(
          "preview",
          handle.gate(target),
          async () => {
            context.store.set({ preview: null })
            const result = await preview(target, input)
            if (!destroyed) context.store.set({ preview: result })
            return result
          },
          handle.refusal,
        )
      },
    }
  },
  slots: (slot) => ({ root: slot({ role: "group", attrs: (state) => ({ "data-action": state.id }) }) }),
  controlled: ["preview"],
  agent: { actions: ["run", "preview"] },
})

/**
 * A menu item that runs an action, so an agent's press on it waits for the run and fails with why it didn't run.
 * Workaround: UI SDK's bridge (0.1.0-beta.25) waits after a press only for a component whose root is the pressed
 * element, and a menu item is a part of its menu; this root, on the item's element, carries the run's state. Agents
 * don't see it as a component of its own: they press the item in its menu.
 */
const resourceActionPress = definePrimitive({
  name: "resource-action-press",
  options: {},
  state: (): { pending: boolean; error: unknown } => ({ pending: false, error: null }),
  api: (context) => {
    let destroyed = false
    context.onDestroy(() => {
      destroyed = true
    })
    return {
      track<Result>(running: Promise<Result>) {
        context.store.set({ pending: true, error: null })
        running.then(
          () => {
            if (!destroyed) context.store.set({ pending: false })
          },
          (error: unknown) => {
            if (!destroyed) context.store.set({ pending: false, error })
          },
        )
        return running
      },
    }
  },
  slots: (slot) => ({ root: slot({}) }),
  agent: { actions: [], shown: () => false },
})

type ResourceDraftHandle = Worded & {
  discard(): Gate
  restore(): Gate
}

const resourceDraft = definePrimitive({
  name: "resource-draft",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceDraftHandle }) => ({}),
  api: (context) => {
    const run = (action: string, step: (handle: ResourceDraftHandle) => Gate) => {
      const handle = context.options().handle
      if (!handle) return unavailable(action, notReady)
      return settle(action, step(handle), handle.refusal)
    }
    return {
      discard: () => run("discard", (handle) => handle.discard()),
      restore: () => run("restore", (handle) => handle.restore()),
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["discard", "restore"] },
})

export {
  resourceAction,
  resourceActionPress,
  resourceAgent,
  resourceDraft,
  resourceQuickCreate,
  resourceRemove,
  resourceView,
  resourceViewRemove,
}
export type {
  Gate,
  ResourceActionHandle,
  ResourceDraftHandle,
  ResourceAgentHandle,
  ResourceQuickCreateHandle,
  ResourceRemoveHandle,
  ResourceViewHandle,
  ResourceViewRemoveHandle,
}
