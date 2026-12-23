"use client"

import { useLayoutEffect, useRef } from "react"

import { copySample, measureOutline, paintBones, sampleKey, type Bone } from "./skeleton-of-outline"

type Outline = {
  root: HTMLElement
  outline: HTMLFieldSetElement
  layer: HTMLElement
  /** The `sampleKey` of the sample the outline was copied from; empty for one the server rendered. */
  markup: string
  size: string
}
type Copy = { markup: string; nodes: Node }

/**
 * What the samples of one kind share: the component type of the child (or of every child of a list) and how many there
 * are. A host element (`<div>`) has no kind, since unrelated screens share it.
 */
export type SampleKind = { type: object; count: number } | null

// Perf: the last copy of each kind of sample, so a mount after the first in a session draws its outline in the first
// paint instead of waiting for React to render the hidden sample. Only copies of samples land here, never real content.
const shared = new WeakMap<object, Map<number, Copy>>()

function sharedCopy(type: object | undefined, count: number) {
  return type ? shared.get(type)?.get(count) : undefined
}

function share(type: object | undefined, count: number, copy: Copy) {
  if (!type) return
  const byCount = shared.get(type) ?? new Map<number, Copy>()
  byCount.set(count, copy)
  shared.set(type, byCount)
}

const outlines = new Map<Element, Outline>()
const pending = new Set<Outline>()
const appearanceAttributes = ["class", "style", "dir", "lang", "data-theme", "data-density", "data-radius"]
let resizes: ResizeObserver | undefined
let appearance: MutationObserver | undefined

// Perf: every outline waiting this turn is read before any is drawn, so a page of skeletons lays out once.
function flush() {
  const measured: [Outline, Bone[]][] = []
  const repeated = new Map<string, Bone[]>()
  for (const entry of pending) {
    if (entry.root.isConnected) measured.push([entry, bonesOf(entry, repeated)])
  }
  pending.clear()
  for (const [entry, bones] of measured) paintBones(entry.layer, bones)
}

// Perf: a list of one sample measures its first outline and repeats it on the others of the same markup, size and font.
function bonesOf(entry: Outline, repeated: Map<string, Bone[]>) {
  const { root, outline, layer, markup } = entry
  const { width, height } = root.getBoundingClientRect()
  entry.size = `${String(width)} ${String(height)}`
  if (!markup) return measureOutline(outline, layer)
  const { font, direction, display } = getComputedStyle(root)
  const key = `${String(width)} ${String(height)} ${font} ${direction} ${display} ${markup}`
  const bones = repeated.get(key) ?? measureOutline(outline, layer)
  repeated.set(key, bones)
  return bones
}

function schedule(entry: Outline) {
  if (pending.size === 0) queueMicrotask(flush)
  pending.add(entry)
}

function scheduleAll() {
  for (const entry of outlines.values()) schedule(entry)
}

function onAppearance(records: MutationRecord[]) {
  if (records.some((record) => record.attributeName !== "data-appearance-switching")) scheduleAll()
}

function onResize(entries: ResizeObserverEntry[]) {
  for (const { target } of entries) {
    const entry = outlines.get(target)
    if (!entry) continue
    const { width, height } = target.getBoundingClientRect()
    if (entry.size !== `${String(width)} ${String(height)}`) schedule(entry)
  }
}

function watch(entry: Outline) {
  if (outlines.size === 0) {
    resizes = new ResizeObserver(onResize)
    appearance = new MutationObserver(onAppearance)
    appearance.observe(document.documentElement, { attributes: true, attributeFilter: appearanceAttributes })
    if ("fonts" in document) document.fonts.addEventListener("loadingdone", scheduleAll)
  }
  outlines.set(entry.root, entry)
  resizes?.observe(entry.root)
}

function unwatch(entry: Outline) {
  outlines.delete(entry.root)
  pending.delete(entry)
  resizes?.unobserve(entry.root)
  if (outlines.size > 0) return
  resizes?.disconnect()
  appearance?.disconnect()
  if ("fonts" in document) document.fonts.removeEventListener("loadingdone", scheduleAll)
}

const sampleSelector = ":scope > [data-slot=skeleton-of-sample]"

/**
 * Keeps a loading `SkeletonOf`'s outline in step with its sample: copies the sample's DOM once React renders it hidden,
 * and measures the copy again when the sample, the width, the theme, the density or the fonts change. Until the sample
 * renders, it shows this instance's last copy, or the last one of the same `kind` in the session.
 */
function useSkeletonOf(loading: boolean, kind: SampleKind) {
  const rootRef = useRef<HTMLDivElement>(null)
  const outlineRef = useRef<HTMLFieldSetElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const kept = useRef<Copy>(null)
  const kindType = kind?.type
  const kindCount = kind?.count ?? 0

  useLayoutEffect(() => {
    const root = rootRef.current
    const outline = outlineRef.current
    const layer = layerRef.current
    if (!loading || !root || !outline || !layer) return
    const entry: Outline = { root, outline, layer, markup: "", size: "" }
    watch(entry)
    const last = kept.current ?? sharedCopy(kindType, kindCount)
    if (!outline.hasChildNodes() && last) {
      outline.append(last.nodes.cloneNode(true))
      entry.markup = last.markup
      schedule(entry)
    }

    let sample: Element | null = null
    const take = () => {
      if (!sample) return
      const markup = sampleKey(sample)
      if (markup === entry.markup) return
      const copy = copySample(sample)
      entry.markup = markup
      kept.current = { markup, nodes: copy.cloneNode(true) }
      share(kindType, kindCount, kept.current)
      outline.replaceChildren(copy)
      // Spec: the server's outline is a disabled fieldset, so its copy of the sample's named fields never submits; the
      // copy has no names, and an enabled fieldset leaves its `:disabled` styles as the component draws them.
      outline.disabled = false
      schedule(entry)
    }
    const changes = new MutationObserver((records) => {
      if (records.some((record) => record.target !== sample)) take()
    })
    const find = () => {
      const found = root.querySelector(sampleSelector)
      if (!found || found === sample) return
      sample = found
      changes.disconnect()
      changes.observe(found, { subtree: true, childList: true, characterData: true, attributes: true })
      take()
    }
    const arrivals = new MutationObserver(find)
    arrivals.observe(root, { childList: true })
    find()

    return () => {
      arrivals.disconnect()
      changes.disconnect()
      unwatch(entry)
    }
  }, [loading, kindType, kindCount])

  return { rootRef, outlineRef, layerRef }
}

export { useSkeletonOf }
