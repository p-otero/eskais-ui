"use client"

import { announce, bindPersistentLayer } from "@ui-sdk/core"
import { useEffect, useEffectEvent, useLayoutEffect, useSyncExternalStore, type RefObject } from "react"

import { isElementOf } from "@/lib/narrow"
import { isShown } from "@/lib/page-step-dom"
import { assistantAttribute } from "@/lib/page-step-dom"
import { onNavigation, pagePath, samePage } from "@/lib/page-step-location"

/** Keeps an element above every modal, and usable while one is open. */
function useAssistantLayer(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return undefined
    element.showPopover()
    const release = bindPersistentLayer(element)
    return () => {
      release()
      element.hidePopover()
    }
  }, [ref])
}

const focusable = "button:not(:disabled), a[href], input, [tabindex='0']"

function firstShown(elements: Iterable<HTMLElement>) {
  return Array.from(elements).find(isShown)
}

/** Keeps the keyboard in an assistant when the control it was on goes with its view: it moves to the next view's first action. */
function useKeptFocus(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const layer = ref.current
    if (!layer) return undefined
    let last: HTMLElement | null = null
    const remember = ({ target }: FocusEvent) => {
      last = isElementOf(target, "HTMLElement") && layer.contains(target) ? target : null
    }
    const observer = new MutationObserver(() => {
      if (!last || last.isConnected) return
      last = null
      if (document.activeElement !== document.body) return
      const next = firstShown(layer.querySelectorAll<HTMLElement>(`footer :is(${focusable})`))
      const target = next ?? firstShown(layer.querySelectorAll<HTMLElement>(focusable))
      target?.focus({ preventScroll: true })
    })
    document.addEventListener("focusin", remember)
    observer.observe(layer, { childList: true, subtree: true })
    return () => {
      document.removeEventListener("focusin", remember)
      observer.disconnect()
    }
  }, [ref])
}

/**
 * Takes the keyboard to a question when it was in the panel or nowhere. A person who is in the page stays there, and
 * hears it.
 */
function useQuestionFocus(ref: RefObject<HTMLElement | null>, words: string) {
  useEffect(() => {
    const active = document.activeElement
    const isInPage = active !== null && active !== document.body && !active.closest(`[${assistantAttribute}]`)
    if (isInPage) announce(words, { priority: "assertive" })
    else ref.current?.querySelector<HTMLElement>("button, a[href]")?.focus()
  }, [ref, words])
}

const neverChanges = () => () => {}
const inBrowser = () => true
const onServer = () => false

/** `false` on the server and in the first client render: an assistant reads the page, so it draws once there is one. */
function useHydrated() {
  return useSyncExternalStore(neverChanges, inBrowser, onServer)
}

const noPage = () => ""

/** The address the page is at, followed as the app's router changes it. */
function usePagePath() {
  return useSyncExternalStore(onNavigation, pagePath, noPage)
}

/** Calls back as soon as the app is at another screen, whichever way the person got there. */
function useArrival(path: string | undefined, onArrive: () => void) {
  const here = usePagePath()
  const arrived = path !== undefined && here !== "" && samePage(path, here)
  const arrive = useEffectEvent(onArrive)
  useEffect(() => {
    if (arrived) arrive()
  }, [arrived])
}

export { useArrival, useAssistantLayer, useHydrated, useKeptFocus, usePagePath, useQuestionFocus }
