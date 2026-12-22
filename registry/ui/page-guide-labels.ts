"use client"

import { createContext, use } from "react"

import {
  assistantLabels,
  pageAssistantLabels,
  type PageAssistantLabelOverrides,
  type PageAssistantLabels,
} from "@/components/ui/page-assistant-labels"
import type { GuideStep } from "@/lib/guide"
import { NoticeKind, type GuideNotice } from "@/lib/guide-session"
import { StepComponent, StepKind, StepValueKind, type PageStep } from "@/lib/page-step"
import type { PersonEvent } from "@/lib/page-step-watch"
import { plainSentence, problemWords, readingWords, shortLabel } from "@/lib/page-step-words"

type PageGuideLabels = PageAssistantLabels & {
  guides: string
  aboutGuides: string
  noGuides: string
  follow: (title: string) => string
  stepCount: (steps: number) => string
  leftAt: (step: number, steps: number) => string
  finished: string
  guide: (title: string) => string
  stepOf: (step: number, steps: number) => string
  leave: string
  doIt: string
  /** Names the field that asks what to write, before doing it. */
  whatToWrite: (control: string) => string
  write: string
  skip: string
  /** Goes on although the value isn't the guide's. */
  leaveIt: string
  showMe: string
  /** Before the sentence of a step the app marks as a person's. */
  yoursToPress: (does: string) => string
  step: {
    /** A control's name in a title, with its row when it has one. */
    control: (name: string, row: string | undefined) => string
    fill: (control: string) => string
    turnOn: (control: string) => string
    turnOff: (control: string) => string
    put: (control: string, value: string) => string
    choose: (item: string, control: string) => string
    open: (row: string) => string
    goTo: (link: string) => string
    press: (control: string) => string
  }
  waiting: {
    covered: string
    ambiguous: (count: number) => string
    hidden: (opener: string) => string
    elsewhere: (page: string) => string
    inside: (scope: string) => string
    missing: string
  }
  notice: {
    aside: (did: string) => string
    different: (now: string, meant: string) => string
    closed: (scope: string) => string
    notSaved: (errors: string | undefined) => string
  }
  complete: string
  completeAlone: string
  again: string
  ready: string
  doer: { guide: string; already: string; skipped: string }
}

type PageGuideLabelOverrides = PageAssistantLabelOverrides &
  Partial<Omit<PageGuideLabels, keyof PageAssistantLabels | "step" | "waiting" | "notice" | "doer">> & {
    step?: Partial<PageGuideLabels["step"]>
    waiting?: Partial<PageGuideLabels["waiting"]>
    notice?: Partial<PageGuideLabels["notice"]>
    doer?: Partial<PageGuideLabels["doer"]>
  }

const pageGuideLabels: PageGuideLabels = {
  ...pageAssistantLabels,
  guides: "Guides",
  aboutGuides: "They go along with you while you do it.",
  noGuides: "There are no guides for this screen yet.",
  follow: (title) => `Follow the guide ${title}`,
  stepCount: (steps) => (steps === 1 ? "1 step" : `${String(steps)} steps`),
  leftAt: (step, steps) => `You left it at ${String(step)} of ${String(steps)}`,
  finished: "Finished",
  guide: (title) => `Guide: ${title}`,
  stepOf: (step, steps) => `Step ${String(step)} of ${String(steps)}`,
  leave: "Leave the guide",
  doIt: "Do it for me",
  whatToWrite: (control) => `What to write in ${control}`,
  write: "Write it",
  skip: "Skip",
  leaveIt: "Leave it like this",
  showMe: "Show me",
  yoursToPress: (does) => `You press this one: ${does}`,
  step: {
    control: (name, row) => (row === undefined ? `“${name}”` : `“${name}” in ${row}`),
    fill: (control) => `Fill in ${control}`,
    turnOn: (control) => `Turn on ${control}`,
    turnOff: (control) => `Turn off ${control}`,
    put: (control, value) => `Set ${control} to ${value}`,
    choose: (item, control) => `Choose ${item} in ${control}`,
    open: (row) => `Open ${row}`,
    goTo: (link) => `Go to ${link}`,
    press: (control) => `Press ${control}`,
  },
  waiting: {
    covered: "It's behind the open dialog. Close it and we go on.",
    ambiguous: (count) => `There are ${String(count)} controls with that name, and I won't pick one for you.`,
    hidden: (opener) => `It's inside “${opener}”. Open it first.`,
    elsewhere: (page) => `It's on ${page}, another screen.`,
    inside: (scope) => `It shows up in ${scope}.`,
    missing: "I can't find it on this screen. If it doesn't show up, skip it.",
  },
  notice: {
    aside: (did) => `${did}: that isn't part of this guide, but it's fine. Go on here whenever you like.`,
    different: (now, meant) => `You put ${now}, and this guide says ${meant}.`,
    closed: (scope) => `“${scope}” closed before this was done. Open it again from here.`,
    notSaved: (errors) => (errors === undefined ? "It isn't saved yet." : `It isn't saved yet: ${errors}`),
  },
  complete: "Guide finished",
  completeAlone: "You did it all yourself. Next time, without the guide.",
  again: "Again",
  ready: "Done",
  doer: { guide: "done for you", already: "already done", skipped: "skipped" },
}

/** The default words with an app's own over them. */
function guideLabels(overrides: PageGuideLabelOverrides | undefined): PageGuideLabels {
  const { step, waiting, notice, doer } = pageGuideLabels
  return {
    ...pageGuideLabels,
    ...overrides,
    ...assistantLabels(overrides),
    step: { ...step, ...overrides?.step },
    waiting: { ...waiting, ...overrides?.waiting },
    notice: { ...notice, ...overrides?.notice },
    doer: { ...doer, ...overrides?.doer },
  }
}

function setTitle(step: Extract<PageStep, { kind: typeof StepKind.set }>, control: string, labels: PageGuideLabels) {
  const { value } = step
  if (value.kind === StepValueKind.variable) return labels.step.fill(control)
  if (typeof value.value === "boolean") return labels.step[value.value ? "turnOn" : "turnOff"](control)
  return labels.step.put(control, readingWords(value, labels))
}

/** What to do now, as someone beside you would say it. */
function stepTitle({ step }: GuideStep, labels: PageGuideLabels): string {
  const { target } = step
  const name = shortLabel(target)
  const control = labels.step.control(name, target.row && target.row !== target.label ? target.row : undefined)
  if (step.kind === StepKind.set) return setTitle(step, control, labels)
  if (step.item !== undefined) return labels.step.choose(step.item, control)
  if (target.component === StepComponent.row) return labels.step.open(control)
  return target.component === StepComponent.link ? labels.step.goTo(control) : labels.step.press(control)
}

function didWords(event: PersonEvent, labels: PageGuideLabels) {
  const { target } = event
  const step: PageStep =
    event.kind === StepKind.set
      ? {
          id: "",
          kind: event.kind,
          key: event.key,
          target,
          value: { kind: StepValueKind.fixed, ...event.now, secret: event.secret },
        }
      : { id: "", kind: event.kind, target, item: event.item }
  return plainSentence(step, labels)
}

function noticeWords(notice: GuideNotice, { step }: GuideStep, labels: PageGuideLabels): string {
  const { notice: words } = labels
  switch (notice.kind) {
    case NoticeKind.aside:
      return words.aside(didWords(notice.event, labels))
    case NoticeKind.different:
      return words.different(readingWords(notice.now, labels), readingWords(notice.meant, labels))
    case NoticeKind.closed:
      return words.closed(notice.scope)
    case NoticeKind.notSaved:
      return words.notSaved(notice.errors.length === 0 ? undefined : labels.list(notice.errors))
    case NoticeKind.problem:
      return problemWords(notice.problem, step, labels)
  }
}

const PageGuideLabelsContext = createContext(pageGuideLabels)

function usePageGuideLabels() {
  return use(PageGuideLabelsContext)
}

export { guideLabels, noticeWords, pageGuideLabels, PageGuideLabelsContext, stepTitle, usePageGuideLabels }
export type { PageGuideLabelOverrides, PageGuideLabels }
