/**
 * Why a component's state changed, in UI SDK's words: what the person did (`item-press`, `escape-key`…), or
 * `imperative` for a call with no press behind it (an agent's step, a controller, app code).
 */
export const ChangeReason = {
  copy: "copy",
  submit: "submit",
  paste: "paste",
  drop: "drop",
  pinch: "pinch",
  imperative: "imperative",
  press: "press",
  itemPress: "item-press",
  triggerPress: "trigger-press",
  closePress: "close-press",
  clearPress: "clear-press",
  linkPress: "link-press",
  togglePress: "toggle-press",
  outsidePress: "outside-press",
  firstPress: "first-press",
  previousPress: "previous-press",
  nextPress: "next-press",
  lastPress: "last-press",
  fastextPress: "fastext-press",
  selectAll: "select-all",
  escapeKey: "escape-key",
  moveKey: "move-key",
  stepKey: "step-key",
  accessibilityAdjust: "accessibility-adjust",
  digitKey: "digit-key",
  keyboard: "keyboard",
  listNavigation: "list-navigation",
  inputChange: "input-change",
  inputCommit: "input-commit",
  input: "input",
  drag: "drag",
  scroll: "scroll",
  focusIn: "focus-in",
  focusOut: "focus-out",
  findInPage: "find-in-page",
  hold: "hold",
  timeout: "timeout",
  confirm: "confirm",
  reset: "reset",
  restore: "restore",
} as const
export type ChangeReason = (typeof ChangeReason)[keyof typeof ChangeReason]

/** The kind of pointer behind a pointer event, as `PointerEvent.pointerType` names it. */
export const PointerType = {
  mouse: "mouse",
  pen: "pen",
  touch: "touch",
} as const
export type PointerType = (typeof PointerType)[keyof typeof PointerType]

/** Who or what made a change, in UI SDK's words: the pointer or key a person used, app code, or an agent. */
export const ChangeSource = {
  ...PointerType,
  keyboard: "keyboard",
  virtual: "virtual",
  programmatic: "programmatic",
  agent: "agent",
} as const
export type ChangeSource = (typeof ChangeSource)[keyof typeof ChangeSource]
