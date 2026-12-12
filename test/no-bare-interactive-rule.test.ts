import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-no-bare-interactive-rule-")
const flagged = (source: string, options?: Record<string, unknown>) => {
  const diagnostics = lint({ "eskais/no-bare-interactive": options ? ["error", options] : "error" }, source)
  return () => diagnostics().map(({ line, message }) => [line, /Use (\w+)/.exec(message)?.[1]])
}

const flagsBareControls = flagged(`export const A = () => <button onClick={save}>Save</button>
export const B = () => <input value={name} onChange={rename} />
export const C = () => <select><option>One</option></select>
export const D = () => <textarea />
export const E = () => <input type="checkbox" checked={done} />
export const F = () => <input type="range" />
export const G = () => <Wrapper render={(part) => <span {...part}><button>Nested</button></span>} />
export const H = (props) => <button {...props} />`)
test("flags bare buttons, inputs, selects and textareas and names the component to use", () => {
  expect(flagsBareControls()).toEqual([
    [1, "Button"],
    [2, "Input"],
    [3, "Select"],
    [4, "Textarea"],
    [5, "Checkbox"],
    [6, "Slider"],
    [7, "Button"],
    [8, "Button"],
  ])
})

const leavesParts = flagged(`export const A = () => <Button render={(part) => <button {...part} data-slot="x" />} />
export const B = () => <Menu.Item render={(props, state) => (state.open ? <button {...props} /> : <a {...props} />)} />
export const C = () => <input type="hidden" name="id" value={id} />
export const D = () => <input type="checkbox" checked readOnly disabled aria-label="Done" />
export const E = () => (
  <Dialog.Close
    render={(props, state) => (
      <div>
        <p>{state.error}</p>
        <button {...props}>Confirm</button>
      </div>
    )}
  />
)
function ownSlot(part) {
  return <button {...part} data-slot="own" />
}
export const F = () => <Trigger render={ownSlot} />
function withTabIndex(tabIndex) {
  return (part) => <button {...part} tabIndex={tabIndex} />
}
export const G = () => <Checkbox render={withTabIndex(-1)} />
const options = { render: (part) => <input {...part} /> }`)
test("leaves an element rendered as a part's render, a hidden input and a disabled one", () => {
  expect(leavesParts()).toEqual([])
})

const takesRenderProps = [
  flagged(`export const A = () => <Row as={(part) => <button {...part} />} />`),
  flagged(`export const A = () => <Row as={(part) => <button {...part} />} />`, { renderProps: ["as"] }),
] as const
test("takes more render props", () => {
  expect(takesRenderProps[0]()).toEqual([[1, "Button"]])
  expect(takesRenderProps[1]()).toEqual([])
})

const suppressed = flagged(`export const A = () => (
  // oxlint-disable-next-line eskais/no-bare-interactive -- a third-party widget's own input
  <input data-widget />
)`)
test("takes a suppression with a reason", () => {
  expect(suppressed()).toEqual([])
})
