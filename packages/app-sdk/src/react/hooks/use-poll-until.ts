"use client"

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react"

import { PollStatus, WorkErrorCode } from "../../async/constants.ts"
import { pollUntil, type PollOptions } from "../../async/poll.ts"
import { Operation } from "../../core/constants.ts"
import type { CallContext } from "../../core/contracts.ts"
import type { AppError } from "../../errors/define-errors.ts"
import { useDataLayer } from "../data-layer.tsx"
import { useErrorText } from "./use-action.ts"

export type UsePollOptions = Omit<PollOptions, "signal"> & {
  /** Polls only while true; true by default. */
  enabled?: boolean | undefined
  /** What it polls for (a payment's id): a new key starts again. */
  key?: string | number | undefined
}

export type PollState<T> = {
  status: PollStatus
  /** The last read. */
  data: T | undefined
  error: AppError | undefined
  /** The error as a person reads it: the catalog's `work.pollTimedOut` when it gave up, its reason's text otherwise. */
  errorText: string | undefined
  /** Reads so far. */
  attempts: number
  /** Stops polling: the status becomes `cancelled`. */
  cancel(): void
  /** Polls again from the first read. */
  restart(): void
}

type Snapshot<T> = { status: PollStatus; data: T | undefined; error: AppError | undefined; attempts: number }

const idle = { status: PollStatus.idle, data: undefined, error: undefined, attempts: 0 }

/**
 * Reads until `isDone` says the result is final, through the `DataLayer`'s error policy (transient failures retry):
 * verifying a payment after a redirect while its webhook hasn't landed, waiting for a file to be processed. Waits
 * grow by `backoff`, reading pauses while the tab is hidden (`paused`), and `timeout` gives up with a worded error.
 * The first read waits a tick, so StrictMode's second mount doesn't read twice.
 */
export function usePollUntil<T>(
  read: (context: CallContext) => Promise<T>,
  isDone: (data: T) => boolean,
  options: UsePollOptions = {},
): PollState<T> {
  const { errors, session, labels } = useDataLayer()
  const errorText = useErrorText()
  const [state, setState] = useState<Snapshot<T>>(idle)
  const [generation, setGeneration] = useState(0)
  const running = useRef<AbortController | undefined>(undefined)
  const readLatest = useEffectEvent((context: CallContext) => read(context))
  const doneLatest = useEffectEvent((data: T) => isDone(data))
  const { enabled = true, key, interval, backoff, maxInterval, timeout, whileHidden } = options

  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    running.current = controller
    const { signal } = controller
    const timer = setTimeout(() => {
      if (signal.aborted) return
      setState({ ...idle, status: PollStatus.polling })
      pollUntil(
        () => errors.run((context) => readLatest(context), { operation: Operation.query, signal, session }),
        (data) => doneLatest(data),
        { interval, backoff, maxInterval, timeout, whileHidden, signal },
        {
          read: (data, attempts) => setState((previous) => ({ ...previous, data, attempts })),
          pause: (paused) =>
            setState((previous) => ({ ...previous, status: paused ? PollStatus.paused : PollStatus.polling })),
        },
      ).then(
        (data) => setState((previous) => ({ ...previous, status: PollStatus.done, data })),
        (raw: unknown) => {
          if (signal.aborted) return
          setState((previous) => ({ ...previous, status: PollStatus.error, error: errors.classify(raw) }))
        },
      )
    }, 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `key` and `generation` start the poll again: a new subject, or `restart()`
  }, [enabled, key, generation, errors, session, interval, backoff, maxInterval, timeout, whileHidden])

  const cancel = useCallback(() => {
    if (!running.current || running.current.signal.aborted) return
    running.current.abort()
    setState((previous) =>
      previous.status === PollStatus.polling || previous.status === PollStatus.paused
        ? { ...previous, status: PollStatus.cancelled }
        : previous,
    )
  }, [])
  const restart = useCallback(() => setGeneration((value) => value + 1), [])
  const { error } = state
  const text =
    error === undefined
      ? undefined
      : error.code === WorkErrorCode.pollTimedOut
        ? labels.work.pollTimedOut
        : errorText(error)
  return { ...state, errorText: text, cancel, restart }
}
