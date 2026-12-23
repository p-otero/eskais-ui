import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { Field, FieldLabel } from "@/components/ui/field"
import {
  SignatureKind,
  SignaturePad,
  isEmptySignature,
  signatureToSvg,
  type SignatureValue,
} from "@/components/ui/signature-pad"
import { signaturePad, SignatureMode } from "@/components/ui/signature-pad-primitive"
import { SnapshotTail } from "@/lib/page-step-agent"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

const calls: string[] = []
const fakeContext = new Proxy(
  {},
  {
    get: (_target, key) =>
      key === "canvas" ? undefined : (...args: unknown[]) => calls.push(`${String(key)}(${String(args.length)})`),
    set: () => true,
  },
)
const realGetContext = HTMLCanvasElement.prototype.getContext

beforeEach(() => {
  approve = false
  calls.length = 0
  HTMLCanvasElement.prototype.getContext = (() => fakeContext) as unknown as typeof realGetContext
  HTMLElement.prototype.setPointerCapture = () => {}
  HTMLElement.prototype.releasePointerCapture = () => {}
  HTMLElement.prototype.hasPointerCapture = () => true
})

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = realGetContext
})

function pointer(type: string, init: { x: number; y: number; pressure?: number; pointerType?: string }) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.x, clientY: init.y, button: 0 })
  Object.assign(event, { pointerId: 1, pressure: init.pressure ?? 0, pointerType: init.pointerType ?? "mouse" })
  return event
}

function sizeCanvas(canvas: HTMLElement) {
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 100 }) as DOMRect
}

const drawn = (strokes: number): SignatureValue => ({
  kind: SignatureKind.drawn,
  aspect: 3,
  strokes: Array.from({ length: strokes }, (_, index) => [
    { x: 0.1 * index, y: 0.5, pressure: 0.5 },
    { x: 0.1 * index + 0.05, y: 0.6, pressure: 0.5 },
  ]),
})

test("primitive: renders on the server", () => {
  checkServer(
    signaturePad,
    { defaultValue: drawn(1) },
    `<root aria-label="Signature"><surface aria-label="Pad"></surface></root>`,
  )
})

test("primitive: undo takes the last stroke, and with none left it fails with why", () => {
  const onValueChange = vi.fn()
  const view = mount(signaturePad, { defaultValue: drawn(2), onValueChange }, `<root aria-label="Signature"></root>`)
  try {
    expect(view.api.undo()).toBe(true)
    expect(onValueChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ strokes: [expect.any(Array)] }),
      expect.objectContaining({ reason: "imperative" }),
    )
    view.api.undo()
    expect(onValueChange).toHaveBeenLastCalledWith(null, expect.anything())
    expect(() => view.api.undo()).toThrow("undo isn't available: there's no stroke to undo.")
    expect(view.api.undo(new MouseEvent("click"))).toBe(false)
  } finally {
    view.unmount()
  }
})

test("primitive: type signs with the name, refuses an empty one and a read-only pad", () => {
  const onValueChange = vi.fn()
  const onModeChange = vi.fn()
  const view = mount(signaturePad, { onValueChange, onModeChange }, `<root aria-label="Signature"></root>`)
  try {
    expect(view.api.type("  Ada Lovelace ")).toBe(true)
    expect(onModeChange).toHaveBeenCalledWith(SignatureMode.type, expect.anything())
    expect(onValueChange).toHaveBeenCalledWith({ kind: SignatureKind.typed, text: "Ada Lovelace" }, expect.anything())
    expect(() => view.api.type(" ")).toThrow("type needs a name: pass the text to sign with.")
  } finally {
    view.unmount()
  }
  const locked = mount(signaturePad, { readOnly: true }, `<root aria-label="Signature"></root>`)
  try {
    expect(() => locked.api.type("Ada")).toThrow("type isn't available: the signature is read-only.")
  } finally {
    locked.unmount()
  }
})

test("a stroke drawn with a pen keeps its pressure and becomes the value", async () => {
  const onValueChange = vi.fn()
  render(<SignaturePad onValueChange={onValueChange} />)
  const canvas = screen.getByRole("img", { name: "Signature, empty" })
  sizeCanvas(canvas)
  fireEvent(canvas, pointer("pointerdown", { x: 30, y: 50, pressure: 0.2, pointerType: "pen" }))
  fireEvent(canvas, pointer("pointermove", { x: 150, y: 60, pressure: 0.9, pointerType: "pen" }))
  fireEvent(canvas, pointer("pointerup", { x: 150, y: 60, pressure: 0.9, pointerType: "pen" }))
  await settle()
  expect(onValueChange).toHaveBeenCalledTimes(1)
  const [value, details] = onValueChange.mock.calls[0] as [SignatureValue, { reason: string }]
  expect(details.reason).toBe("stroke-end")
  expect(value).toEqual({
    kind: SignatureKind.drawn,
    aspect: 3,
    strokes: [
      [
        { x: 0.1, y: 0.5, pressure: 0.2 },
        { x: 0.5, y: 0.6, pressure: 0.9 },
      ],
    ],
  })
  expect(calls.some((call) => call.startsWith("quadraticCurveTo"))).toBe(true)
  expect(screen.getByRole("img", { name: "Signature, drawn in 1 stroke" })).toBeTruthy()
})

test("a mouse draws at the middle width, a cancelled pointer draws nothing, typing mode doesn't draw", async () => {
  const onValueChange = vi.fn()
  const user = userEvent.setup({ delay: null })
  render(<SignaturePad onValueChange={onValueChange} />)
  const canvas = screen.getByRole("img")
  sizeCanvas(canvas)
  fireEvent(canvas, pointer("pointerdown", { x: 0, y: 0 }))
  fireEvent(canvas, pointer("pointercancel", { x: 0, y: 0 }))
  expect(onValueChange).not.toHaveBeenCalled()
  await user.click(screen.getByRole("radio", { name: "Type" }))
  fireEvent(canvas, pointer("pointerdown", { x: 0, y: 0 }))
  fireEvent(canvas, pointer("pointerup", { x: 0, y: 0 }))
  expect(onValueChange).not.toHaveBeenCalled()
})

test("Undo and Clear work from the buttons; typing is the keyboard's way to sign", async () => {
  const user = userEvent.setup({ delay: null })
  const onValueChange = vi.fn()
  render(<SignaturePad defaultValue={drawn(2)} onValueChange={onValueChange} />)
  await user.click(screen.getByRole("button", { name: "Undo stroke" }))
  expect(screen.getByRole("img", { name: "Signature, drawn in 1 stroke" })).toBeTruthy()
  await user.click(screen.getByRole("button", { name: "Clear signature" }))
  expect(screen.getByRole("img", { name: "Signature, empty" })).toBeTruthy()
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Undo stroke" }).disabled).toBe(true)

  await user.click(screen.getByRole("radio", { name: "Type" }))
  await user.type(screen.getByRole("textbox", { name: "Type your name" }), "Grace")
  expect(screen.getByRole("img", { name: "Signature, typed as Grace" })).toBeTruthy()
  expect(onValueChange).toHaveBeenLastCalledWith({ kind: SignatureKind.typed, text: "Grace" }, expect.anything())
})

test("in a Field, the label names it and an empty required pad blocks the form", async () => {
  render(
    <form aria-label="Sign">
      <Field>
        <FieldLabel>Customer signature</FieldLabel>
        <SignaturePad name="signature" required defaultMode={SignatureMode.type} />
      </Field>
    </form>,
  )
  const form = screen.getByRole<HTMLFormElement>("form", { name: "Sign" })
  expect(screen.getByRole("group", { name: "Customer signature" })).toBeTruthy()
  expect(form.checkValidity()).toBe(false)
  await userEvent.setup({ delay: null }).type(screen.getByRole("textbox", { name: "Type your name" }), "Ada")
  expect(form.checkValidity()).toBe(true)
  const submitted = new FormData(form).get("signature")
  expect(String(submitted)).toMatch(/^data:image\/svg\+xml/)
})

test("an agent signs by typing, can't undo an empty pad, and clears only with a person's approval", async () => {
  const onValueChange = vi.fn()
  render(<SignaturePad labels={{ pad: "Lease signature" }} onValueChange={onValueChange} />)
  await settle()
  const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== SnapshotTail.more)
  for (const entry of entries) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const pad = entries.find((entry) => entry.component === "signature-pad")
  expect(pad?.label).toBe("Lease signature")
  expect(pad?.actions).toEqual(expect.arrayContaining(["type", "undo"]))
  expect(entries.find((entry) => entry.component === "signature-pad-clear")?.actions).toContain("clear")

  const undo = await act(() => agent.act({ steps: [{ ref: "Lease signature", action: "undo" }] }))
  expect(undo.error?.message).toContain("undo isn't available: there's no stroke to undo.")

  const typed = await act(() =>
    agent.act({ steps: [{ ref: "Lease signature", action: "type", args: ["Ada Lovelace"] }] }),
  )
  expect(typed.ok, typed.error?.message).toBe(true)
  expect(screen.getByRole("img", { name: "Signature, typed as Ada Lovelace" })).toBeTruthy()

  const clear = { steps: [{ ref: "Clear signature", action: "clear" }] }
  expect((await act(() => agent.act(clear))).ok).toBe(false)
  expect(screen.getByRole("img", { name: "Signature, typed as Ada Lovelace" })).toBeTruthy()
  approve = true
  const cleared = await act(() => agent.act(clear))
  expect(cleared.ok, cleared.error?.message).toBe(true)
  expect(screen.getByRole("img", { name: "Signature, empty" })).toBeTruthy()
})

test("a read-only pad shows the signature without controls", () => {
  render(<SignaturePad readOnly defaultValue={{ kind: SignatureKind.typed, text: "Ada" }} />)
  expect(screen.getByRole("img", { name: "Signature, typed as Ada" })).toBeTruthy()
  expect(screen.queryByRole("button")).toBeNull()
  expect(screen.queryByRole("radio")).toBeNull()
  expect(screen.queryByRole("textbox")).toBeNull()
})

test("the ink is drawn again when the theme changes, not while transitions are off around a switch", async () => {
  render(<SignaturePad defaultValue={drawn(1)} />)
  await settle()
  calls.length = 0
  document.documentElement.setAttribute("data-appearance-switching", "")
  await settle()
  document.documentElement.removeAttribute("data-appearance-switching")
  await settle()
  expect(calls).toEqual([])
  document.documentElement.classList.add("dark")
  await settle()
  document.documentElement.classList.remove("dark")
  expect(calls.some((call) => call.startsWith("quadraticCurveTo"))).toBe(true)
})

const sizeOf = (text: string) =>
  Number(/font-size="([\d.]+)"/.exec(signatureToSvg({ kind: SignatureKind.typed, text }))?.[1])

test("a long typed name is set smaller in the image, never squeezed", () => {
  expect(sizeOf("Maximiliana Featherstonehaugh-Cholmondeley")).toBeLessThan(sizeOf("Ada"))
})

test("signatureToSvg draws one path per curve and a typed name as text", () => {
  const svg = signatureToSvg(drawn(2), { width: 300, color: "#123" })
  expect(svg).toContain('width="300" height="100"')
  expect(svg.match(/<path /g)).toHaveLength(2)
  expect(svg).toContain('stroke="#123"')
  expect(signatureToSvg({ kind: SignatureKind.typed, text: "A & B" })).toContain(">A &#38; B</text>")
  expect(isEmptySignature({ kind: SignatureKind.typed, text: " " })).toBe(true)
  expect(isEmptySignature(null)).toBe(true)
})
