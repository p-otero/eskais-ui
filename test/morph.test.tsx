import { act, render, screen } from "@testing-library/react"
import { createRef, StrictMode, useImperativeHandle, useState, type Ref } from "react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { DialogTrigger as DialogTriggerPart } from "@ui-sdk/react/dialog"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { resolveSource, shapeOver, type Box } from "@/lib/morph"

type Played = { element: Element; keyframes: Keyframe[] | PropertyIndexedKeyframes; options: KeyframeAnimationOptions }

const played: Played[] = []
const running = new Map<Element, FakeAnimation[]>()

class FakeAnimation {
  id: string
  fill: FillMode | undefined
  playState: AnimationPlayState = "running"
  onfinish: (() => void) | null = null
  finished = Promise.resolve()
  constructor(
    private readonly element: Element,
    options: KeyframeAnimationOptions,
  ) {
    this.id = options.id ?? ""
    this.fill = options.fill
  }
  cancel() {
    this.playState = "idle"
    running.set(
      this.element,
      (running.get(this.element) ?? []).filter((animation) => animation !== this),
    )
  }
  finish() {
    this.playState = "finished"
    this.onfinish?.()
  }
}

const boxes = new Map<string, Box>([
  ["source", { left: 100, top: 50, width: 200, height: 100 }],
  ["dialog-content", { left: 300, top: 200, width: 400, height: 300 }],
])

function boxFor(element: Element) {
  const key = element.getAttribute("data-testid") ?? element.getAttribute("data-slot") ?? ""
  const box = boxes.get(key) ?? { left: 0, top: 0, width: 0, height: 0 }
  return DOMRect.fromRect({ x: box.left, y: box.top, width: box.width, height: box.height })
}

beforeEach(() => {
  played.length = 0
  running.clear()
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return boxFor(this)
  })
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1200 })
  Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: 800 })
  Object.defineProperty(HTMLElement.prototype, "animate", {
    configurable: true,
    value(this: HTMLElement, keyframes: Keyframe[] | PropertyIndexedKeyframes, options: KeyframeAnimationOptions) {
      played.push({ element: this, keyframes, options })
      const animation = new FakeAnimation(this, options)
      running.set(this, [...(running.get(this) ?? []), animation])
      return animation
    },
  })
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value(this: Element) {
      return running.get(this) ?? []
    },
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLElement.prototype, "animate")
  Reflect.deleteProperty(Element.prototype, "getAnimations")
})

const settle = async () => {
  await vi.dynamicImportSettled()
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
}
const sourceHidden = () =>
  (running.get(screen.getByTestId("source")) ?? []).some((animation) => animation.fill === "forwards")
const contentHidden = (content: Element) =>
  (running.get(content) ?? []).some((animation) => animation.fill === "forwards")
const timing = { transitionDuration: "200ms", borderRadius: "22px" }

function OrderDialog({ onOpenChange }: { onOpenChange?: (open: boolean, details: { cancel: () => void }) => void }) {
  return (
    <Dialog morph onOpenChange={onOpenChange}>
      <article data-testid="source" data-morph-source="" style={{ borderRadius: "12px" }}>
        <DialogTriggerPart>Northwind</DialogTriggerPart>
      </article>
      <DialogContent style={timing}>
        <DialogTitle>Order 4822</DialogTitle>
        <DialogClose>Done</DialogClose>
      </DialogContent>
    </Dialog>
  )
}

const sourceElement = () => screen.queryByTestId("source")
const contentById = (id: string) => document.getElementById(id) ?? document.body

const contentAnimations = () => played.filter((entry) => entry.element.getAttribute("data-slot") === "dialog-content")
const sourceAnimations = () => played.filter((entry) => entry.element.getAttribute("data-testid") === "source")

test("the content's shape over its source keeps the content's size and moves its start corner onto the source", () => {
  const source = { left: 100, top: 50, width: 200, height: 100 }
  const target = { left: 300, top: 200, width: 400, height: 300 }
  const corners = [12, 12, 0, 0]
  expect(shapeOver(source, target, corners, false)).toEqual({
    transform: "translate(-200px, -150px)",
    clipPath: "inset(0px 200px 200px 0px round 12px 12px 0px 0px)",
  })
  expect(shapeOver(source, target, corners, true)).toEqual({
    transform: "translate(-400px, -150px)",
    clipPath: "inset(0px 0px 200px 200px round 12px 12px 0px 0px)",
  })
  expect(shapeOver({ ...source, width: 600 }, target, [999, 999, 999, 999], false).clipPath).toBe(
    "inset(0px 0px 200px 0px round 50px 50px 50px 50px)",
  )
})

test("the source is the trigger that controls the content, its data-morph-source ancestor, or what morph names", () => {
  render(
    <div>
      <article data-morph-source="" data-testid="card">
        <button aria-haspopup="dialog" aria-controls="card-content">
          Open card
        </button>
      </article>
      <button aria-haspopup="dialog" aria-controls="plain-content">
        Open
      </button>
      <div id="card-content" />
      <div id="plain-content" />
      <div id="lone-content" />
    </div>,
  )
  expect(resolveSource(true, contentById("card-content"))).toBe(screen.getByTestId("card"))
  expect(resolveSource(true, contentById("plain-content"))).toBe(screen.getByRole("button", { name: "Open" }))
  expect(resolveSource(true, contentById("lone-content"))).toBeNull()
  expect(resolveSource(false, contentById("plain-content"))).toBeNull()
  const other = document.createElement("div")
  expect(resolveSource(() => other, contentById("lone-content"))).toBe(other)
})

test("the content grows out of the card that was pressed, hides the card, and shrinks back into it", async () => {
  const user = userEvent.setup({ delay: null })
  render(<OrderDialog />)
  await settle()
  await user.click(screen.getByRole("button", { name: "Northwind" }))
  await settle()
  const dialog = screen.getByRole("dialog", { name: "Order 4822" })
  const [opening] = contentAnimations()
  expect(opening?.keyframes).toMatchObject([
    {
      transform: "translate(-200px, -150px)",
      clipPath: "inset(0px 200px 200px 0px round 12px 12px 12px 12px)",
      opacity: 0,
    },
    { opacity: 1 },
    { transform: "translate(0px, 0px)", clipPath: "inset(0px round 22px 22px 22px 22px)", opacity: 1 },
  ])
  expect(opening?.options.duration).toBe(300)
  expect(dialog.hasAttribute("data-morph")).toBe(true)
  expect(sourceAnimations()).toHaveLength(1)

  await user.click(screen.getByRole("button", { name: "Done" }))
  await settle()
  const closing = contentAnimations()[1]
  expect(closing?.options.fill).toBe("forwards")
  expect(Array.isArray(closing?.keyframes) ? closing.keyframes.at(-1) : null).toMatchObject({
    transform: "translate(-200px, -150px)",
    clipPath: "inset(0px 200px 200px 0px round 12px 12px 12px 12px)",
    opacity: 0,
  })
  expect(sourceAnimations()).toHaveLength(2)
  expect(sourceHidden()).toBe(false)
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Northwind" }))
})

test("a close the app cancels plays nothing", async () => {
  const user = userEvent.setup({ delay: null })
  render(<OrderDialog onOpenChange={(open, details) => !open && details.cancel()} />)
  await settle()
  await user.click(screen.getByRole("button", { name: "Northwind" }))
  await settle()
  await user.keyboard("{Escape}")
  await settle()
  expect(contentAnimations()).toHaveLength(1)
  expect(screen.getByRole("dialog", { name: "Order 4822" })).toBeTruthy()
})

test("with no source on screen the dialog keeps its own entrance and exit", async () => {
  boxes.set("source", { left: 100, top: -500, width: 200, height: 100 })
  const user = userEvent.setup({ delay: null })
  render(<OrderDialog />)
  await settle()
  await user.click(screen.getByRole("button", { name: "Northwind" }))
  await settle()
  expect(played).toHaveLength(0)
  expect(screen.getByRole("dialog").hasAttribute("data-morph")).toBe(false)
  await user.keyboard("{Escape}")
  await settle()
  expect(played).toHaveLength(0)
  boxes.set("source", { left: 100, top: 50, width: 200, height: 100 })
})

test("reduced motion swaps the morph for a fade", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
  const user = userEvent.setup({ delay: null })
  render(<OrderDialog />)
  await settle()
  await user.click(screen.getByRole("button", { name: "Northwind" }))
  await settle()
  expect(contentAnimations()[0]?.keyframes).toEqual({ opacity: [0, 1] })
  expect(sourceAnimations()).toHaveLength(0)
  await user.keyboard("{Escape}")
  await settle()
  expect(contentAnimations()[1]?.keyframes).toEqual({ opacity: [1, 0] })
})

test("without Web Animations the dialog just opens and closes", async () => {
  Reflect.deleteProperty(HTMLElement.prototype, "animate")
  const user = userEvent.setup({ delay: null })
  render(<OrderDialog />)
  await settle()
  await user.click(screen.getByRole("button", { name: "Northwind" }))
  await settle()
  expect(screen.getByRole("dialog", { name: "Order 4822" }).hasAttribute("data-morph")).toBe(false)
  await user.keyboard("{Escape}")
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(played).toHaveLength(0)
})

test("an agent opens and closes a morphing dialog like any other", async () => {
  const agent = createAgent()
  render(
    <Dialog morph>
      <DialogTrigger>Order 4822</DialogTrigger>
      <DialogContent style={timing}>
        <DialogTitle>Northwind</DialogTitle>
        <DialogClose>Done</DialogClose>
      </DialogContent>
    </Dialog>,
  )
  await settle()
  const opened = await agent.act({ steps: [{ ref: "Order 4822", action: "open" }] })
  expect(opened.ok, opened.error?.message).toBe(true)
  await settle()
  expect(screen.getByRole("dialog", { name: "Northwind" })).toBeTruthy()
  expect(played).toHaveLength(0)
  const closed = await agent.act({ steps: [{ ref: "Northwind", action: "close" }] })
  expect(closed.ok, closed.error?.message).toBe(true)
  await settle()
  expect(screen.queryByRole("dialog")).toBeNull()
})

type Controls = { setOpen: (open: boolean) => void; setShown: (shown: boolean) => void }

function ControlledOrder({
  ref,
  refuseClose = false,
  initiallyOpen = false,
}: {
  ref: Ref<Controls>
  refuseClose?: boolean
  initiallyOpen?: boolean
}) {
  const [open, setOpen] = useState(initiallyOpen)
  const [shown, setShown] = useState(true)
  useImperativeHandle(ref, () => ({ setOpen, setShown }))
  return (
    <>
      <article data-testid="source" data-morph-source="" style={{ borderRadius: "12px" }}>
        Northwind
      </article>
      {shown && (
        <Dialog
          morph={sourceElement}
          open={open}
          onOpenChange={(next) => {
            if (!refuseClose || next) setOpen(next)
          }}
        >
          <DialogTriggerPart>Open Northwind</DialogTriggerPart>
          <DialogContent style={timing}>
            <DialogTitle>Order 4822</DialogTitle>
            <DialogClose>Done</DialogClose>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

test("opened from code, it grows out of what morph names", async () => {
  const controls = createRef<Controls>()
  render(<ControlledOrder ref={controls} />)
  await settle()
  act(() => controls.current?.setOpen(true))
  await settle()
  const [opening] = contentAnimations()
  expect(Array.isArray(opening?.keyframes) ? opening.keyframes[0] : null).toMatchObject({
    transform: "translate(-200px, -150px)",
    opacity: 0,
  })
  expect(sourceHidden()).toBe(true)
})

test("closed from code, it shrinks back and the source shows again", async () => {
  const controls = createRef<Controls>()
  render(<ControlledOrder ref={controls} />)
  await settle()
  act(() => controls.current?.setOpen(true))
  await settle()
  act(() => controls.current?.setOpen(false))
  await settle()
  expect(contentAnimations()[1]?.options.fill).toBe("forwards")
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(sourceHidden()).toBe(false)
})

test("unmounted while open, it leaves the source visible", async () => {
  const controls = createRef<Controls>()
  render(<ControlledOrder ref={controls} initiallyOpen />)
  await settle()
  expect(sourceHidden()).toBe(true)
  act(() => controls.current?.setShown(false))
  await settle()
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(sourceHidden()).toBe(false)
})

test("a close the app ignores without cancelling leaves the dialog open and shown", async () => {
  const controls = createRef<Controls>()
  const user = userEvent.setup({ delay: null })
  render(<ControlledOrder ref={controls} refuseClose />)
  await settle()
  await user.click(screen.getByRole("button", { name: "Open Northwind" }))
  await settle()
  await user.keyboard("{Escape}")
  await settle()
  const dialog = screen.getByRole("dialog", { name: "Order 4822" })
  expect(contentAnimations()).toHaveLength(1)
  expect(contentHidden(dialog)).toBe(false)
  act(() => controls.current?.setOpen(false))
  await settle()
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(sourceHidden()).toBe(false)
})

test("under StrictMode's double effects it grows once more from where it is and still lets the source go", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <StrictMode>
      <OrderDialog />
    </StrictMode>,
  )
  await settle()
  await user.click(screen.getByRole("button", { name: "Northwind" }))
  await settle()
  expect(sourceHidden()).toBe(true)
  await user.click(screen.getByRole("button", { name: "Done" }))
  await settle()
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(sourceHidden()).toBe(false)
})

test("two dialogs over one source each let it go", async () => {
  const user = userEvent.setup({ delay: null })
  render(
    <>
      <article data-testid="source">Northwind</article>
      {["First", "Second"].map((name) => (
        <Dialog key={name} morph={sourceElement} modal={false}>
          <DialogTriggerPart>{`Open ${name}`}</DialogTriggerPart>
          <DialogContent style={timing}>
            <DialogTitle>{name}</DialogTitle>
            <DialogClose>{`Close ${name}`}</DialogClose>
          </DialogContent>
        </Dialog>
      ))}
    </>,
  )
  await settle()
  await user.click(screen.getByRole("button", { name: "Open First" }))
  await settle()
  await user.click(screen.getByRole("button", { name: "Open Second" }))
  await settle()
  await user.click(screen.getByRole("button", { name: "Close First" }))
  await settle()
  await user.click(screen.getByRole("button", { name: "Close Second" }))
  await settle()
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(sourceHidden()).toBe(false)
})
