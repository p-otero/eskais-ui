import {
  createChange,
  createInlineEdit,
  definePrimitive,
  type ChangeDetails,
  type InlineEditReason,
} from "@ui-sdk/core"

import { settled, unavailable } from "@/lib/action-refusal"
import { isElementOf } from "@/lib/narrow"

/** What leaving the field does: `commit` saves the text, `cancel` puts it back. */
export const InlineEditBlur = {
  commit: "commit",
  cancel: "cancel",
} as const
export type InlineEditBlur = (typeof InlineEditBlur)[keyof typeof InlineEditBlur]

/** What starts editing: a press of the text, or a double click that leaves a press to the host. */
export const InlineEditStart = {
  press: "press",
  doubleClick: "double-click",
} as const
export type InlineEditStart = (typeof InlineEditStart)[keyof typeof InlineEditStart]

type InlineEditOptions = {
  value?: string
  defaultValue?: string
  /** Fires on Enter, Tab, leaving the field (with `blur="commit"`) or an agent's `rename`. */
  onValueChange?: (value: string, details: ChangeDetails<InlineEditReason>) => void
  /** Return `false` to keep editing, like for an empty name. */
  validate?: (text: string) => boolean
  /** What leaving the field does: `"commit"` (the default) saves it, `"cancel"` puts the text back. */
  blur?: InlineEditBlur
  /** `"press"` (the default) starts editing on a press of the text; `"double-click"` leaves a press to the host, like selecting a row. */
  startOn?: InlineEditStart
  disabled?: boolean
}

const EDITED = "value"

const inlineEdit = definePrimitive({
  name: "inline-edit",
  options: {
    value: "string",
    defaultValue: "string",
    onValueChange: "callback",
    validate: "value",
    blur: "string",
    startOn: "string",
    disabled: "boolean",
  },
  state: (options: InlineEditOptions) => ({
    value: options.value ?? options.defaultValue ?? "",
    editing: null as string | null,
    disabled: options.disabled ?? false,
    blur: options.blur ?? InlineEditBlur.commit,
    startOn: options.startOn ?? InlineEditStart.press,
  }),
  sync: (options) => ({
    ...(options.value === undefined ? {} : { value: options.value }),
    disabled: options.disabled ?? false,
    blur: options.blur ?? InlineEditBlur.commit,
    startOn: options.startOn ?? InlineEditStart.press,
  }),
  api: (context) => {
    const change = createChange(context)
    let focusTextOnceItReplacesField = false
    const edit = createInlineEdit(context, {
      key: "editing",
      value: () => context.store.get().value,
      disabled: () => context.store.get().disabled,
      commit: (_id, text, details) => {
        if (context.options().validate?.(text) === false) return false
        if (text === context.store.get().value) return true
        return change("value", text, details)
      },
    })
    return {
      edit,
      start(event?: Event) {
        return edit.start(EDITED, { reason: "imperative", event })
      },
      /** Saves at once, without opening the field. */
      rename(text: string) {
        if (context.store.get().disabled) return unavailable("rename", "isn't available while disabled")
        if (context.options().validate?.(text) === false) return settled(false, "rename")
        edit.cancel()
        if (text === context.store.get().value) return true
        return settled(change("value", text, { reason: "imperative" }), "rename")
      },
      /** Puts the text back. */
      cancel() {
        if (edit.editing(context.store.get()) === null)
          return unavailable("cancel", "isn't available while not editing")
        edit.cancel()
        return true
      },
      inputKeydown(event: KeyboardEvent) {
        const { key } = event
        if (!edit.inputKeydown(event)) return
        if (key === "Escape") event.stopPropagation()
        if (key === "Enter" || key === "Escape") focusTextOnceItReplacesField = true
      },
      takeReturnFocus() {
        const wanted = focusTextOnceItReplacesField
        focusTextOnceItReplacesField = false
        return wanted
      },
    }
  },
  slots: (slot) => ({
    root: slot<{}, { editing: boolean; value: string }>({
      role: "group",
      state: (state) => ({ editing: state.editing !== null, value: state.value }),
      attrs: (state) => ({
        "data-editing": state.editing === null ? undefined : "",
        "data-disabled": state.disabled ? "" : undefined,
      }),
    }),
    display: slot({
      role: "button",
      focus: "native",
      present: (state) => state.editing === null,
      press: ({ api, store }, event) => {
        if (store.get().startOn === InlineEditStart.press) api.start(event)
      },
      attrs: (state) => ({ type: "button", "aria-disabled": state.disabled ? "true" : undefined }),
      on: {
        keydown: (event, { api }) => {
          if (api.edit.keydown(event, EDITED)) event.preventDefault()
        },
        dblclick: (event, { api }) => api.edit.dblclick(event, EDITED),
      },
      bind: (el, part) => {
        if (part.api.takeReturnFocus()) el.focus()
      },
    }),
    trigger: slot({
      role: "button",
      focus: "native",
      present: (state) => state.editing === null,
      press: ({ api }, event) => api.start(event),
      attrs: (state) => ({ type: "button", disabled: state.disabled ? "" : undefined }),
    }),
    input: slot({
      present: (state) => state.editing !== null,
      attrs: (state) => ({ disabled: state.disabled ? "" : undefined }),
      on: {
        keydown: (event, { api }) => {
          api.inputKeydown(event)
        },
        focusout: (event, { api, store }) => {
          if (store.get().blur === InlineEditBlur.cancel) api.cancel()
          else api.edit.end("focus-out", event)
        },
      },
      bind: (el, part) =>
        isElementOf(el, "HTMLInputElement") || isElementOf(el, "HTMLTextAreaElement")
          ? part.api.edit.bindInput(el)
          : undefined,
    }),
  }),
  agent: { actions: ["rename", "cancel"] },
})

export { inlineEdit }
export type { InlineEditOptions, InlineEditReason }
