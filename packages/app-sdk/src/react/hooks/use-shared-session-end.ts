"use client"

import { useEffect, useEffectEvent } from "react"

import { InstanceKind, isKind } from "../../core/brand.ts"
import { isFunction } from "../../core/guards.ts"
import { shareSessionEnd, type SessionEndReason, type SharedSessionEndOptions } from "../../session/session-end.ts"

type Attachable = { attach(): () => void }

const isOptions = (source: Attachable | SharedSessionEndOptions): source is SharedSessionEndOptions =>
  !isKind(source, InstanceKind.backendSession) && isFunction(Reflect.get(source, "onOtherTab"))

/** `shareSessionEnd` while mounted, given its options; or the `attach` of a `backendSession` (or of anything else). */
export function useSharedSessionEnd(source: Attachable | SharedSessionEndOptions): void {
  const options = isOptions(source) ? source : undefined
  const attachable = isOptions(source) ? undefined : source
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
