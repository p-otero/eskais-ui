"use client"

import { useEffect } from "react"

import type { Notify } from "../notice.ts"
import type { FeedbackStore } from "../feedback.ts"

/** Sends the layer's toasts to `notify` while it is given. */
export function useFeedbackRoute(feedback: FeedbackStore, notify: Notify | undefined): void {
  useEffect(() => {
    feedback.route(notify)
    return () => {
      feedback.route(undefined)
    }
  }, [feedback, notify])
}
