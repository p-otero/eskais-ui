"use client"

import { useEffect } from "react"

import { FeedbackPlace, SessionStatus } from "../../core/constants.ts"
import type { DataLabels } from "../../core/data-labels.ts"
import { NoticeTone } from "../notice.ts"
import type { FeedbackStore } from "../feedback.ts"
import type { MeState } from "./use-me.ts"

const source = "app-sdk-me"

/** While the app's `me()` has failed, the page says so with a retry; the notice goes once it answers. */
export function useMeNotice(
  feedback: FeedbackStore,
  me: MeState,
  words: Pick<DataLabels, "whoFailed" | "retry">,
): void {
  const failed = me.status === SessionStatus.failed
  const { retry } = me
  const message = me.error instanceof Error ? me.error.message : undefined
  useEffect(() => {
    if (!failed) {
      feedback.clear(source)
      return
    }
    feedback.show(
      {
        tone: NoticeTone.error,
        title: words.whoFailed,
        ...(message === undefined ? {} : { description: message }),
        action: { label: words.retry, onAction: retry },
      },
      FeedbackPlace.toast,
      source,
    )
  }, [feedback, failed, message, words.whoFailed, words.retry, retry])
}
