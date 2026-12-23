import { announce, bindRepeat, definePrimitive, dispatch, sourceOf } from "@ui-sdk/core"

import {
  cellKey,
  formatCell,
  hasPrevious,
  inBounds,
  missingColumns,
  parseCell,
  placeOf,
  removedFrom,
  repeated,
  stepCell,
  unreadableAnnouncement,
  unreadableCell,
  withDraft,
  withValue,
  type SetTableColumn,
  type SetTableSet,
} from "@/components/ui/set-table-model"
import { SetTableChangeReason, SetTableFocusSlot, type SetTableOptions } from "@/components/ui/set-table-types"
import {
  currentRow,
  openOffer,
  rowName,
  steppedCell,
  synced,
  withoutCell,
  type SetTableCell,
  type SetTableState,
  type SetTableView,
} from "@/components/ui/set-table-state"
import { settled, unavailable } from "@/lib/action-refusal"
import { isElementOf } from "@/lib/narrow"
import { ChangeSource } from "@/lib/change-reason"

type Call = { event?: Event; after?: Partial<SetTableState> }

const PARENT_ANSWERS_WITHIN_MS = 100

const none: readonly never[] = []

const preventDefault = (event: Event) => {
  event.preventDefault()
}

const unknownSet = (action: string, ref: unknown, call: Call) =>
  unavailable(action, `has no set ${JSON.stringify(ref)}`, call)

const setTable = definePrimitive({
  name: "set-table",
  options: {
    sets: "value",
    columns: "value",
    onSetsChange: "callback",
    createSet: "action",
    kinds: "value",
    locale: "string",
    text: "value",
  },
  controlled: ["sets"],
  state: (options: SetTableOptions): SetTableState => ({
    ...synced(options),
    draft: null,
    active: null,
    removed: null,
    missing: null,
    unreadable: none,
  }),
  sync: (options) => synced(options),
  api: (context) => {
    let awaitingParent: { shown: SetTableOptions["sets"]; next: readonly SetTableSet[]; until: number } | null = null
    let press: AbortController | undefined
    let focusNext: { slot: SetTableFocusSlot; id: string } | null = null

    const shown = () => context.options().sets ?? none
    const latest = () => {
      const waiting = awaitingParent
      const current = waiting !== null && waiting.shown === context.options().sets && Date.now() < waiting.until
      return current ? waiting.next : shown()
    }
    const columns = () => context.store.get().columns
    const locale = () => context.store.get().locale
    const text = () => context.options().text
    const nameOf = (id: string, sets: readonly SetTableSet[] = latest()) => rowName(sets, id, context.options())
    const drafted = () => withDraft(latest(), context.store.get().draft, columns(), locale())

    const emit = (next: readonly SetTableSet[], reason: SetTableChangeReason, id: string, { event, after }: Call) => {
      const before = context.options().sets
      if (dispatch(context, "onSetsChange", [...next], { reason, id, event })) return false
      awaitingParent = { shown: before, next, until: Date.now() + PARENT_ANSWERS_WITHIN_MS }
      context.store.set({ draft: null, removed: null, missing: null, ...after })
      return true
    }

    const findSet = (ref: unknown) => {
      const sets = latest()
      const byId = sets.find((set) => set.id === ref)
      if (byId) return byId
      if (typeof ref === "number") return sets[ref - 1]
      const name = typeof ref === "string" ? ref.toLocaleLowerCase() : undefined
      return sets.find((set) => nameOf(set.id, sets).toLocaleLowerCase() === name)
    }
    const findColumn = (ref: unknown) => {
      const name = typeof ref === "string" ? ref.toLocaleLowerCase() : undefined
      return columns().find((column) => column.id === ref || column.label.toLocaleLowerCase() === name)
    }
    const cellValue = ({ id, column }: SetTableCell) => drafted().find((set) => set.id === id)?.values[column] ?? null

    const inputOf = (cell: SetTableCell) => context.element("cell", cellKey(cell.id, cell.column))

    const askForMissing = (set: SetTableSet, missing: readonly SetTableColumn[], { event }: Call) => {
      context.store.set({ missing: { id: set.id, columns: missing.map((column) => column.id) } })
      const first = missing[0]
      if (event && first) inputOf({ id: set.id, column: first.id })?.focus()
      const labels = missing.map((column) => column.label)
      announce(text()?.missing(nameOf(set.id), labels) ?? "")
    }

    const unreadableBut = (cell: SetTableCell) => withoutCell(context.store.get().unreadable, cell)
    const keptUnreadable = () => {
      const { draft } = context.store.get()
      const column = draft && findColumn(draft.column)
      if (!draft || !column || !unreadableCell(draft.text, column, locale())) return false
      context.store.set({ draft: null, unreadable: [...unreadableBut(draft), draft] })
      const message = unreadableAnnouncement(text(), nameOf(draft.id), column, locale())
      if (message) announce(message, { priority: "assertive" })
      return true
    }

    const api = {
      /** Ends the edit: the draft, if it changes anything, goes out as `edit`. Text that isn't one number stays, invalid. */
      commit(event?: Event) {
        const { draft } = context.store.get()
        if (!draft) return true
        if (keptUnreadable()) return false
        const next = drafted()
        const accepted = next === latest() || emit(next, SetTableChangeReason.edit, draft.id, { event })
        context.store.set({ draft: null })
        return accepted
      },
      type(id: string, column: string, typed: string) {
        const { draft, missing } = context.store.get()
        if (draft && (draft.id !== id || draft.column !== column)) api.commit()
        const typing = { draft: { id, column, text: typed }, unreadable: unreadableBut({ id, column }) }
        context.store.set({ ...typing, missing: missing?.id === id ? null : missing })
      },
      discard() {
        if (!context.store.get().draft) return false
        context.store.set({ draft: null })
        return true
      },
      enter(id: string, column: string, event?: Event) {
        const { draft, active } = context.store.get()
        if (draft && (draft.id !== id || draft.column !== column)) api.commit(event)
        if (active?.id !== id || active.column !== column) context.store.set({ active: { id, column } })
      },
      /** Moves the current row's cell by its step, as a draft. */
      step(direction: 1 | -1) {
        const cell = steppedCell(context.store.get())
        const set = latest().find((candidate) => candidate.id === cell?.id)
        const column = columns().find((candidate) => candidate.id === cell?.column)
        if (!set || !column) return false
        const value = cellValue({ id: set.id, column: column.id }) ?? set.previous?.[column.id] ?? column.min ?? 0
        const next = stepCell(value, direction, column)
        context.store.set({ active: { id: set.id, column: column.id } })
        api.type(set.id, column.id, formatCell(next, column, locale()))
        return next !== value
      },
      /** Sets a cell: `setValue("Set 2", "Weight", 80)`, or `null` to empty it. */
      setValue(set: unknown, column: unknown, value: unknown) {
        const call: Call = {}
        const target = findSet(set)
        if (!target) return unknownSet("setValue", set, call)
        const cell = findColumn(column)
        if (!cell) return unavailable("setValue", `has no column ${JSON.stringify(column)}`, call)
        const parsed = typeof value === "string" ? parseCell(value, cell, locale()) : value
        if (parsed !== null && (typeof parsed !== "number" || !Number.isFinite(parsed))) {
          return unavailable("setValue", "takes a number, or null to empty the cell", call)
        }
        if (parsed !== null && inBounds(parsed, cell) !== parsed) {
          const bounds = [cell.min, cell.max].map((bound) => (bound === undefined ? "any" : String(bound))).join(" to ")
          return unavailable("setValue", `takes ${bounds} for ${cell.label}`, call)
        }
        const next = withValue(drafted(), target.id, cell.id, parsed)
        const after = { unreadable: withoutCell(context.store.get().unreadable, { id: target.id, column: cell.id }) }
        return settled(emit(next, SetTableChangeReason.edit, target.id, { ...call, after }), "setValue", call)
      },
      /** Marks a set done, or not with `false`. A set that still needs a value stays as it was. */
      complete(set: unknown, done: unknown = true, event?: Event) {
        const call: Call = { event }
        const target = findSet(set)
        if (!target) return unknownSet("complete", set, call)
        if (typeof done !== "boolean") return unavailable("complete", "takes true for done and false to undo it", call)
        if (context.store.get().draft?.id === target.id) keptUnreadable()
        const sets = drafted()
        const row = sets.find((candidate) => candidate.id === target.id) ?? target
        if (row.done === done) return true
        const missing = done ? missingColumns(row, columns(), context.store.get().unreadable) : []
        if (missing.length > 0) {
          api.commit(event)
          askForMissing(row, missing, call)
          const labels = missing.map((column) => column.label).join(", ")
          return unavailable("complete", `isn't available: ${nameOf(row.id)} needs ${labels}`, call)
        }
        const next = sets.map((candidate) => (candidate.id === row.id ? { ...candidate, done } : candidate))
        if (!settled(emit(next, SetTableChangeReason.done, row.id, call), "complete", call)) return false
        context.store.set({ active: done ? null : { id: row.id, column: columns()[0]?.id ?? "" } })
        return true
      },
      add(event?: Event) {
        const call: Call = { event }
        const { createSet } = context.options()
        if (!createSet) return unavailable("add", "isn't offered: the table has no createSet", call)
        const sets = drafted()
        const set = createSet(sets.at(-1))
        if (sets.some((candidate) => candidate.id === set.id)) {
          throw new Error(`createSet returned an id the table already has: ${set.id}`)
        }
        const next = [...sets, set]
        const source = event && sourceOf(event)
        const opensKeyboard = source === undefined || source === ChangeSource.touch || source === ChangeSource.virtual
        focusNext = opensKeyboard ? null : { slot: "cell", id: set.id }
        if (!settled(emit(next, SetTableChangeReason.add, set.id, call), "add", call)) {
          focusNext = null
          return false
        }
        announce(text()?.added(nameOf(set.id, next)) ?? "")
        return true
      },
      /** Removes a set; `undo` brings it back until the next change. */
      remove(set: unknown, event?: Event) {
        const call: Call = { event }
        const target = findSet(set)
        const sets = drafted()
        const removed = target && removedFrom(sets, target.id)
        if (!removed) return unknownSet("remove", set, call)
        const name = nameOf(removed.set.id)
        const next = sets.filter((candidate) => candidate.id !== removed.set.id)
        focusNext = event ? { slot: "offer", id: removed.set.id } : null
        if (!settled(emit(next, SetTableChangeReason.remove, removed.set.id, call), "remove", call)) {
          focusNext = null
          return false
        }
        context.store.set({ removed, active: null })
        announce(text()?.removed(name) ?? "")
        return true
      },
      /** Puts the removed set back beside its former neighbour, in the list as it is now. */
      undo(event?: Event) {
        const call: Call = { event }
        const { removed } = context.store.get()
        const sets = drafted()
        if (!removed || sets.some((set) => set.id === removed.set.id)) {
          context.store.set({ removed: null })
          return unavailable("undo", "isn't available: no removed set to bring back", call)
        }
        const place = placeOf(sets, removed)
        const next = [...sets.slice(0, place), removed.set, ...sets.slice(place)]
        focusNext = event ? { slot: "done", id: removed.set.id } : null
        if (!settled(emit(next, SetTableChangeReason.undo, removed.set.id, call), "undo", call)) {
          focusNext = null
          return false
        }
        announce(text()?.restored(nameOf(removed.set.id, next)) ?? "")
        return true
      },
      /** Fills a set with last time's values. */
      repeat(set: unknown, event?: Event) {
        const call: Call = { event }
        const target = findSet(set)
        if (!target) return unknownSet("repeat", set, call)
        if (!hasPrevious(target, columns())) {
          return unavailable("repeat", `isn't available: ${nameOf(target.id)} has no previous values`, call)
        }
        const sets = drafted()
        const next = sets.map((candidate) => (candidate.id === target.id ? repeated(candidate, columns()) : candidate))
        if (next.every((candidate, index) => candidate === sets[index]) && sets === latest()) return true
        return settled(emit(next, SetTableChangeReason.repeat, target.id, call), "repeat", call)
      },
      pressControl(root: HTMLElement, event: Event) {
        const { target } = event
        if (!isElementOf(target, "Element") || !target.closest("button, [role='checkbox']")) return
        const current = (press = new AbortController())
        const end = () => {
          current.abort()
          setTimeout(() => {
            press = undefined
            if (!root.contains(root.ownerDocument.activeElement)) api.commit()
          }, 0)
        }
        for (const type of ["pointerup", "pointercancel"])
          document.addEventListener(type, end, { signal: current.signal })
      },
      leave(root: HTMLElement, next: unknown, event: Event) {
        if (press || (isElementOf(next, "Element") && root.contains(next))) return
        api.commit(event)
      },
      /** Moves focus into a row that has just appeared, if a press asked for it. */
      claimFocus(slot: SetTableFocusSlot, id: string, row: HTMLElement) {
        if (focusNext?.slot !== slot || focusNext.id !== id) return
        focusNext = null
        const selector = slot === SetTableFocusSlot.cell ? "input" : "button, [role='checkbox']"
        row.querySelector<HTMLElement>(selector)?.focus()
      },
    }
    context.onDestroy(() => press?.abort())
    context.onOptions((options) => {
      const { removed } = context.store.get()
      if (!removed || awaitingParent?.shown === options.sets) return
      if (options.sets?.some((set) => set.id === removed.set.id)) context.store.set({ removed: null })
    })
    return api
  },
  slots: (slot) => ({
    root: slot<{}, SetTableView>({
      role: "group",
      state: (state) => ({
        sets: state.sets,
        columns: state.columns,
        locale: state.locale,
        active: state.active,
        removed: openOffer(state),
        current: currentRow(state),
      }),
      on: {
        pointerdown: (event, { api, el }) => {
          if (el) api.pressControl(el, event)
        },
        focusout: (event, { api, el }) => {
          if (el && "relatedTarget" in event) api.leave(el, event.relatedTarget, event)
        },
      },
      bind: (_el, { api }) => {
        const onHide = () => {
          if (document.hidden) api.commit()
        }
        const onPageHide = () => api.commit()
        document.addEventListener("visibilitychange", onHide)
        window.addEventListener("pagehide", onPageHide)
        return () => {
          document.removeEventListener("visibilitychange", onHide)
          window.removeEventListener("pagehide", onPageHide)
          api.commit()
        }
      },
    }),
    row: slot<{ value: string }>({
      props: { value: "string" },
      attrs: (state, part) => ({
        "data-done": state.sets.find((set) => set.id === part.props.value)?.done ? "" : undefined,
        "data-current": currentRow(state) === part.props.value ? "" : undefined,
      }),
      bind: (el, { api, props }) => {
        api.claimFocus("done", props.value, el)
        api.claimFocus("cell", props.value, el)
      },
    }),
    offer: slot<{ value: string }>({
      props: { value: "string" },
      bind: (el, { api, props }) => {
        api.claimFocus("offer", props.value, el)
      },
    }),
    cell: slot<{ value: string; set: string; column: string }>({
      props: { value: "string", set: "string", column: "string" },
      attrs: (state, { props }) => {
        const column = state.columns.find((candidate) => candidate.id === props.column)
        const { draft, missing } = state
        const stepped = steppedCell(state)
        const editing = draft?.id === props.set && draft.column === props.column
        const stored = state.sets.find((set) => set.id === props.set)?.values[props.column]
        const kept = state.unreadable.find((cell) => cell.id === props.set && cell.column === props.column)
        const invalid = kept !== undefined || (missing?.id === props.set && missing.columns.includes(props.column))
        const shown = kept?.text ?? (column ? formatCell(stored, column, state.locale) : "")
        return {
          value: editing ? draft.text : shown,
          "aria-invalid": invalid ? "true" : undefined,
          "aria-required": column?.optional ? undefined : "true",
          "data-active": stepped?.id === props.set && stepped.column === props.column ? "" : undefined,
        }
      },
      on: {
        focus: (event, { api, props, el }) => {
          api.enter(props.set, props.column, event)
          if (isElementOf(el, "HTMLInputElement")) el.select()
        },
        input: (_event, { api, props, el }) => {
          if (isElementOf(el, "HTMLInputElement")) api.type(props.set, props.column, el.value)
        },
        keydown: (event, { api }) => {
          const keyboard = event
          if (keyboard.isComposing) return
          if (keyboard.key === "Enter") {
            keyboard.preventDefault()
            api.commit(keyboard)
          } else if (keyboard.key === "Escape") {
            if (api.discard()) keyboard.stopPropagation()
          } else if (keyboard.key === "ArrowUp" || keyboard.key === "ArrowDown") {
            keyboard.preventDefault()
            api.step(keyboard.key === "ArrowUp" ? 1 : -1)
          }
        },
      },
    }),
    step: slot<{ value: string }>({
      props: { value: "string" },
      role: "button",
      focus: "native",
      press: { none: "bindRepeat steps on a press, a hold and a click" },
      attrs: () => ({ type: "button" }),
      on: { mousedown: preventDefault },
      bind: (el, { api, props }) =>
        bindRepeat(el, {
          onStep: () => api.step(props.value === "increase" ? 1 : -1),
          onEnd: ({ event }) => api.commit(event),
        }),
    }),
  }),
  agent: { actions: ["setValue", "complete", "add", "undo", "repeat"] },
})

export { setTable }
