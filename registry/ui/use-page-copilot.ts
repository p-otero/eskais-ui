"use client"

import { useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react"

import { useLocatedAll } from "@/components/ui/use-control-mark"
import { usePageRun } from "@/components/ui/use-page-run"
import type { ProposeSteps } from "@/lib/copilot-answer"
import type { CopilotProposal } from "@/lib/copilot-check"
import { standingOf } from "@/lib/copilot-plan"
import { createCopilotSession } from "@/lib/copilot-session"
import { isElementOf } from "@/lib/narrow"

const noProposals: readonly CopilotProposal[] = []

/** A request, the steps proposed for it, where each stands on the page now, and their run. */
function usePageCopilot(propose: ProposeSteps) {
  const [session] = useState(createCopilotSession)
  const state = useSyncExternalStore(session.subscribe, session.get, session.get)
  useEffect(() => session.cancel, [session])
  const controls = usePageRun()
  const proposals = state.plan?.proposals ?? noProposals
  const targets = useMemo(() => proposals.map(({ step }) => step.target), [proposals])
  const located = useLocatedAll(targets)
  const standings = proposals.map((_, index) => standingOf(proposals, index, located[index]))
  const ask = (request: string) => session.ask(request, propose)
  return { session, state, ask, located, standings, hasLooked: located.length === proposals.length, controls }
}

type PageCopilotControls = ReturnType<typeof usePageCopilot>

const focusable = "input, button, select, textarea, a[href], [tabindex]"

/** Says something about a control of the page to a screen reader that reaches it, and takes it back after. */
function useDescription(element: HTMLElement, text: string | undefined) {
  useEffect(() => {
    if (text === undefined) return undefined
    const reached = element.matches(focusable) ? element : (element.querySelector<HTMLElement>(focusable) ?? element)
    const own = reached.getAttribute("aria-description")
    reached.setAttribute("aria-description", own === null ? text : `${own}. ${text}`)
    return () => {
      if (own === null) reached.removeAttribute("aria-description")
      else reached.setAttribute("aria-description", own)
    }
  }, [element, text])
}

type Marked = { id: string; element: HTMLElement }

/** Which proposal the person is on: its control on the page, or its line in the panel. Null once they leave both. */
function usePointing(marked: readonly Marked[]) {
  const [pointed, setPointed] = useState<string | null>(null)
  const hear = useEffectEvent(({ target }: Event) => {
    if (!isElementOf(target, "Element")) return
    const line = target.closest("[data-slot='page-copilot-step']")?.getAttribute("data-step")
    setPointed(line ?? marked.find(({ element }) => element.contains(target))?.id ?? null)
  })
  const isActive = marked.length > 0
  useEffect(() => {
    if (!isActive) return undefined
    document.addEventListener("pointerover", hear)
    document.addEventListener("focusin", hear)
    return () => {
      document.removeEventListener("pointerover", hear)
      document.removeEventListener("focusin", hear)
    }
  }, [isActive])
  return isActive ? pointed : null
}

export { useDescription, usePageCopilot, usePointing }
export type { Marked, PageCopilotControls }
