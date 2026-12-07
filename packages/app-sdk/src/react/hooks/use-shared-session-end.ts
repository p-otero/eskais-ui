"use client"

import { useEffect, useEffectEvent } from "react"

import { shareSessionEnd, type SessionEndReason, type SharedSessionEndOptions } from "../../session/session-end.ts"

/** `shareSessionEnd` while mounted, or a `backendSession`'s `attach`. */
export function useSharedSessionEnd(source: { attach(): () => void } | SharedSessionEndOptions): void {
  const attachable = "attach" in source ? source : undefined
  const options = "attach" in source ? undefined : source
  const onOtherTab = useEffectEvent((reason: SessionEndReason) => options?.onOtherTab(reason))
  const name = options?.name
  const channel = options?.channel
  useEffect(() => {
    if (attachable) return attachable.attach()
    return shareSessionEnd({
      onOtherTab,
      ...(name === undefined ? {} : { name }),
      ...(channel === undefined ? {} : { channel }),
    })
  }, [attachable, name, channel])
}
