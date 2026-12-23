"use client"

import { announce } from "@ui-sdk/core"
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react"

import { stepTitle, usePageGuideLabels } from "@/components/ui/page-guide-labels"
import type { Guide } from "@/lib/guide"
import { createGuideBook, createGuideStorage, type GuideBook, type GuideStorage } from "@/lib/guide-progress"
import { createGuideSession, type GuideSession } from "@/lib/guide-session"
import type { PersonDetection } from "@/lib/page-step-watch"

const notRead = () => null

/** How far the person got in each guide: nothing until it has been read. */
function useGuideBook(guides: readonly Guide[], storage: GuideStorage | undefined) {
  const [book] = useState(() => createGuideBook(storage ?? createGuideStorage()))
  const progress = useSyncExternalStore(book.subscribe, book.get, notRead)
  const ids = guides.map(({ id }) => id).join("\n")
  const read = useEffectEvent((wanted: string) => {
    void book.read(wanted.split("\n"))
  })
  useEffect(() => {
    read(ids)
  }, [ids])
  return { book, progress }
}

type GuideSessionHook = {
  guide: Guide
  book: GuideBook
  detection: PersonDetection | undefined
  onSessionChange: (session: GuideSession | null) => void
}

/** A guide being followed on the page. Each new step is read out, since the person is elsewhere on it. */
function useGuideSession({ guide, book, detection, onSessionChange }: GuideSessionHook) {
  const labels = usePageGuideLabels()
  const [session] = useState(() =>
    createGuideSession({
      guide,
      progress: book.get()?.[guide.id] ?? {},
      detection,
      onProgress: (next) => {
        book.keep(guide.id, next)
      },
    }),
  )
  const state = useSyncExternalStore(session.subscribe, session.get, session.get)
  const tell = useEffectEvent(onSessionChange)
  useEffect(() => {
    tell(session)
    const stop = session.follow()
    return () => {
      stop()
      tell(null)
    }
  }, [session])
  const { at, isFinished } = state
  const step = guide.steps[at]
  const words =
    isFinished || !step
      ? `${labels.complete}. ${guide.title}`
      : `${labels.stepOf(at + 1, guide.steps.length)}. ${stepTitle(step, labels)}`
  useEffect(() => {
    announce(words)
  }, [words])
  return { session, state }
}

export { useGuideBook, useGuideSession }
