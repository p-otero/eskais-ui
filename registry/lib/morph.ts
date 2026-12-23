/**
 * Where a popup grows from and shrinks back to. `true` is the trigger that opened it (or its closest
 * `data-morph-source` ancestor, like the card around a button). An element or a function picks another; the function
 * runs again on closing, so it can return the element where it is now.
 */
type MorphFrom = boolean | Element | (() => Element | null | undefined)

type Box = { left: number; top: number; width: number; height: number }

type Shape = { transform: string; clipPath: string }

/** Corner radii in pixels: top left, top right, bottom right, bottom left. */
type Corners = number[]

/** The timing a morph takes from its popup: its transition's duration and easing. */
type MorphTiming = { duration: number; easing: string; reduced: boolean }

const MORPH_ATTRIBUTE = "data-morph"
const SOURCE_ATTRIBUTE = "data-morph-source"
const CONTENT_ID = "morph"
const SOURCE_ID = "morph-source"
const SOURCE_SELECTOR = `[${SOURCE_ATTRIBUTE}]`
const VISIBLE_SHARE = 0.5
const CONTENT_SHOWN = 0.25
const SOURCE_HIDDEN = 0.2
const CONTENT_HIDING = 0.5
const CONTENT_HIDDEN = 0.8
const SOURCE_SHOWING = 0.5
const SOURCE_SHOWN = 0.8
const REST_TRANSFORM = "translate(0px, 0px)"
const DEFAULT_EASING = "ease"
const MOTION_SCALE = 1.5
const LIST_SEPARATOR = ","
const RTL = "rtl"
const MS_SUFFIX = "ms"
const NONE = "none"
const VISIBLE = "visible"

const px = (value: number) => `${String(Math.round(value * 100) / 100)}px`

function firstOf(list: string) {
  let depth = 0
  for (let index = 0; index < list.length; index++) {
    const char = list[index]
    if (char === "(") depth++
    else if (char === ")") depth--
    else if (char === LIST_SEPARATOR && depth === 0) return list.slice(0, index).trim()
  }
  return list.trim()
}

function milliseconds(value: string) {
  const first = firstOf(value)
  const number = Number.parseFloat(first)
  if (Number.isNaN(number)) return 0
  return first.endsWith(MS_SUFFIX) ? number : number * 1000
}

function canMorph(element: Element | null | undefined): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    typeof element.animate === "function" &&
    typeof element.getAnimations === "function"
  )
}

function prefersReducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
}

function triggerSource(content: Element) {
  if (!content.id) return null
  const triggers = document.querySelectorAll(`[aria-controls="${CSS.escape(content.id)}"]`)
  const trigger = triggers.length === 1 ? triggers[0] : undefined
  return trigger ? (trigger.closest(SOURCE_SELECTOR) ?? trigger) : null
}

/**
 * Resolves `from` for `content`: `true` is the one trigger that controls it (`aria-controls`), or that trigger's
 * closest `data-morph-source` ancestor; a function finds the element where it is now.
 */
function resolveSource(from: MorphFrom, content: Element): Element | null {
  if (from === false) return null
  if (from === true) return triggerSource(content)
  if (typeof from === "function") return from() ?? null
  return from
}

function clips(style: CSSStyleDeclaration) {
  return style.overflowX !== VISIBLE || style.overflowY !== VISIBLE
}

/** The source's box when at least half of it shows on screen, inside every ancestor that clips it; else null. */
function visibleBox(element: Element | null): Box | null {
  if (!element?.isConnected) return null
  const box = element.getBoundingClientRect()
  if (box.width < 1 || box.height < 1) return null
  let left = Math.max(box.left, 0)
  let top = Math.max(box.top, 0)
  let right = Math.min(box.right, document.documentElement.clientWidth)
  let bottom = Math.min(box.bottom, document.documentElement.clientHeight)
  for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    if (!clips(getComputedStyle(parent))) continue
    const clip = parent.getBoundingClientRect()
    left = Math.max(left, clip.left)
    top = Math.max(top, clip.top)
    right = Math.min(right, clip.right)
    bottom = Math.min(bottom, clip.bottom)
  }
  const shown = Math.max(0, right - left) * Math.max(0, bottom - top)
  return shown >= box.width * box.height * VISIBLE_SHARE ? box : null
}

function cornersOf(style: CSSStyleDeclaration): Corners {
  return [
    style.borderTopLeftRadius,
    style.borderTopRightRadius,
    style.borderBottomRightRadius,
    style.borderBottomLeftRadius,
  ].map((radius) => Number.parseFloat(radius) || 0)
}

function round(corners: Corners, width = Infinity, height = Infinity) {
  return corners.map((radius) => px(Math.min(radius, width / 2, height / 2))).join(" ")
}

/**
 * The content's shape over the source: clipped to the source's size (never stretched, so text keeps its size), its
 * inline-start top corner moved onto the source's, with the source's corners.
 */
function shapeOver(source: Box, target: Box, corners: Corners, rtl: boolean): Shape {
  const width = Math.min(source.width, target.width)
  const height = Math.min(source.height, target.height)
  const start = rtl ? target.width - width : 0
  const x = source.left + (source.width - width) / 2 - (target.left + start)
  const y = source.top + (source.height - height) / 2 - target.top
  return {
    transform: `translate(${px(x)}, ${px(y)})`,
    clipPath: `inset(0px ${px(target.width - width - start)} ${px(target.height - height)} ${px(start)} round ${round(corners, width, height)})`,
  }
}

function restShape(corners: Corners): Shape {
  return { transform: REST_TRANSFORM, clipPath: `inset(0px round ${round(corners)})` }
}

function morphAnimations(element: Element, id: string) {
  return element.getAnimations().filter((animation) => animation.id === id)
}

function shapeNow(style: CSSStyleDeclaration, corners: Corners) {
  const rest = restShape(corners)
  return {
    transform: style.transform === NONE ? rest.transform : style.transform,
    clipPath: style.clipPath === NONE ? rest.clipPath : style.clipPath,
    opacity: Number.parseFloat(style.opacity),
  }
}

function cancel(animations: Animation[]) {
  for (const animation of animations) animation.cancel()
}

const holds = new WeakMap<HTMLElement, { source: HTMLElement; animation: Animation }>()

function playOnSource(
  content: HTMLElement,
  source: HTMLElement,
  keyframes: PropertyIndexedKeyframes,
  options: KeyframeAnimationOptions,
) {
  holds.set(content, { source, animation: source.animate(keyframes, { ...options, id: SOURCE_ID }) })
}

function releaseSource(content: HTMLElement, duration: number) {
  const held = holds.get(content)
  if (!held) return null
  holds.delete(content)
  const opacity = Number.parseFloat(getComputedStyle(held.source).opacity)
  held.animation.cancel()
  if (opacity < 1 && duration >= 1 && held.source.isConnected) {
    held.source.animate({ opacity: [opacity, 1] }, { id: SOURCE_ID, duration })
  }
  return held.source
}

function timingOf(style: CSSStyleDeclaration): MorphTiming {
  return {
    duration: milliseconds(style.transitionDuration) * MOTION_SCALE,
    easing: firstOf(style.transitionTimingFunction) || DEFAULT_EASING,
    reduced: prefersReducedMotion(),
  }
}

type Reading = {
  timing: MorphTiming
  corners: Corners
  rtl: boolean
  now: ReturnType<typeof shapeNow>
  sourceCorners: Corners
  sourceOpacity: number
}

// Perf: every style read a morph needs, taken together before it writes anything.
function read(content: HTMLElement, source: Element | null): Reading {
  const style = getComputedStyle(content)
  const corners = cornersOf(style)
  const sourceStyle = source ? getComputedStyle(source) : null
  const held = source ? morphAnimations(source, SOURCE_ID).length > 0 : false
  return {
    timing: timingOf(style),
    corners,
    rtl: style.direction === RTL,
    now: shapeNow(style, corners),
    sourceCorners: sourceStyle ? cornersOf(sourceStyle) : corners,
    sourceOpacity: sourceStyle && held ? Number.parseFloat(sourceStyle.opacity) : 1,
  }
}

const RUNNING: AnimationPlayState = "running"

function isRunning(animation: Animation) {
  return animation.playState === RUNNING
}

/**
 * Plays `content` growing out of `source` as it opens, and returns the animation, or null when nothing moves: no
 * source on screen (the popup keeps its own entrance), no Web Animations, or no `transition-duration` on `content`,
 * which gives the morph its timing (one and a half times it) and its easing. The source stays hidden until
 * `morphOut` or `endMorph` for the same `content`: call `endMorph` when the popup leaves the page, whatever way.
 */
function morphIn(content: HTMLElement, source: Element | null): Animation | null {
  if (!canMorph(content)) return null
  const interrupted = morphAnimations(content, CONTENT_ID).some(isRunning)
  content.setAttribute(MORPH_ATTRIBUTE, "")
  const held = holds.get(content)?.source ?? null
  const hiding = interrupted ? held : source
  const reading = read(content, hiding)
  const { timing, now } = reading
  const target = content.getBoundingClientRect()
  const from = interrupted ? null : visibleBox(source)
  cancel(morphAnimations(content, CONTENT_ID))
  if (timing.duration < 1 || (!from && !interrupted && !timing.reduced)) {
    content.removeAttribute(MORPH_ATTRIBUTE)
    releaseSource(content, timing.duration)
    return null
  }
  const options = { id: CONTENT_ID, duration: timing.duration }
  const start = interrupted
    ? now
    : { ...shapeOver(from ?? target, target, reading.sourceCorners, reading.rtl), opacity: 0 }
  const animation = timing.reduced
    ? content.animate({ opacity: [interrupted ? now.opacity : 0, 1] }, { ...options, easing: timing.easing })
    : content.animate(
        [
          { ...start, offset: 0, easing: timing.easing },
          { opacity: 1, offset: CONTENT_SHOWN },
          { ...restShape(reading.corners), opacity: 1, offset: 1 },
        ],
        options,
      )
  animation.onfinish = () => {
    content.removeAttribute(MORPH_ATTRIBUTE)
  }
  const hides = hiding instanceof HTMLElement && (from !== null || interrupted) && !timing.reduced
  if (!hides || held !== hiding) releaseSource(content, timing.duration)
  if (hides) {
    holds.get(content)?.animation.cancel()
    playOnSource(
      content,
      hiding,
      { opacity: [reading.sourceOpacity, 0, 0], offset: [0, SOURCE_HIDDEN, 1] },
      { duration: timing.duration, fill: "forwards" },
    )
  }
  return animation
}

/**
 * Plays `content` shrinking back into `source` where it is now, as it closes, and returns the animation, which holds
 * its end until the popup leaves. Call it before the popup starts its exit, so the popup waits for it. With no source
 * on screen it returns null and leaves the popup's own exit, or fades from where an interrupted morph stands; the
 * source it hid fades back in either way.
 */
function morphOut(content: HTMLElement | null, source: Element | null): Animation | null {
  if (!canMorph(content)) return null
  const interrupted = morphAnimations(content, CONTENT_ID).some(isRunning)
  content.setAttribute(MORPH_ATTRIBUTE, "")
  const reading = read(content, source)
  const { timing, now } = reading
  const to = timing.reduced ? null : visibleBox(source)
  const target = content.getBoundingClientRect()
  cancel(morphAnimations(content, CONTENT_ID))
  const returning = to && source instanceof HTMLElement && timing.duration >= 1 ? source : null
  if (returning && holds.get(content)?.source === returning) holds.get(content)?.animation.cancel()
  else releaseSource(content, timing.duration)
  if (timing.duration < 1 || (!to && !interrupted && !timing.reduced)) {
    content.removeAttribute(MORPH_ATTRIBUTE)
    return null
  }
  const options = { id: CONTENT_ID, duration: timing.duration, fill: "forwards" as const }
  if (!to || !returning) return content.animate({ opacity: [now.opacity, 0] }, { ...options, easing: timing.easing })
  const opacity = reading.sourceOpacity
  playOnSource(
    content,
    returning,
    { opacity: [opacity, opacity, 1, 1], offset: [0, SOURCE_SHOWING, SOURCE_SHOWN, 1] },
    { duration: timing.duration },
  )
  return content.animate(
    [
      { ...now, offset: 0, easing: timing.easing },
      { opacity: now.opacity, offset: CONTENT_HIDING },
      { opacity: 0, offset: CONTENT_HIDDEN },
      { ...shapeOver(to, target, reading.sourceCorners, reading.rtl), opacity: 0, offset: 1 },
    ],
    options,
  )
}

/**
 * Ends a popup's morph where it stands: the popup stays as it is, and the source it hid fades back in. Call it when
 * the popup leaves the page and when a close turns out not to happen: nothing else shows that source again.
 */
function endMorph(content: HTMLElement) {
  if (!canMorph(content)) return
  const { duration } = timingOf(getComputedStyle(content))
  cancel(morphAnimations(content, CONTENT_ID))
  content.removeAttribute(MORPH_ATTRIBUTE)
  releaseSource(content, duration)
}

export { MORPH_ATTRIBUTE, SOURCE_ATTRIBUTE, endMorph, morphIn, morphOut, resolveSource, shapeOver, visibleBox }
export type { Box, Corners, MorphFrom, MorphTiming }
