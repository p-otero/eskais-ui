"use client"

import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { useId, useRef, type ReactNode, type RefObject } from "react"
import { CircleCheckIcon, CircleHelpIcon, OctagonXIcon, PlayIcon, WifiOffIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import {
  killSwitch,
  type KillSwitchDisplay,
  KillSwitchState,
  type KillSwitchStore,
} from "@/components/ui/kill-switch-primitive"
import { Spinner } from "@/components/ui/spinner"
import { useAnnounceChange } from "@/components/ui/use-announce-change"
import { useNetworkStatus } from "@/components/ui/use-network-status"
import { cn } from "@/lib/utils"

type KillSwitchText = {
  /** Names the switch, like "Agent". */
  title: string
  /** What each state says. `unsent` says plainly the stop has not arrived, like "Stop not sent: the agent is still running". */
  status: Record<KillSwitchDisplay, ReactNode>
  stop: string
  /** The same button once an order didn't arrive, like "Send stop again". */
  retry: string
  /** Takes back an order that didn't arrive, like "Don't stop". */
  withdraw: string
  /** Opens the confirmation to start again; shown when `onResume` is given. */
  resume?: string
  resumeTitle?: ReactNode
  resumeDescription?: ReactNode
  resumeConfirm?: ReactNode
  /** What a person approves if an agent ever reaches Resume: agents can't, so it only names the step. */
  resumeAgentConfirm?: string
  cancel?: ReactNode
}

type KillSwitchProps = {
  /** The app's word on the agent: `stopped` shows only once the app says so. */
  state: KillSwitchState
  /** Sends the stop order; resolve once the server has it. A rejection shows as not arrived, never as stopping. */
  onStop: () => unknown
  /** Starts the agent again, after a confirmation only a person can give. */
  onResume?: () => unknown
  /** Takes back an `unsent` order the app keeps itself. */
  onWithdraw?: () => unknown
  text: KillSwitchText
  className?: string
}

const look = {
  running: { icon: null, className: "text-muted-foreground" },
  sending: { icon: <Spinner size="sm" />, className: "text-foreground" },
  unsent: { icon: <WifiOffIcon />, className: "text-destructive" },
  stopping: { icon: <Spinner size="sm" />, className: "text-foreground" },
  stopped: { icon: <CircleCheckIcon />, className: "text-success-soft-foreground" },
  unknown: { icon: <CircleHelpIcon />, className: "text-warning-soft-foreground" },
} satisfies Record<KillSwitchDisplay, { icon: ReactNode; className: string }>

const urgent = new Set<KillSwitchDisplay>(["unsent", "stopped", "unknown"])
const rootAttributes: Record<`data-${string}`, string> = { "data-slot": "kill-switch" }

function focusRootWhenLeaving(node: HTMLElement | null) {
  if (!node) return undefined
  return () => {
    if (node.contains(node.ownerDocument.activeElement)) node.closest<HTMLElement>("[data-slot=kill-switch]")?.focus()
  }
}

/**
 * One stop for everything an agent is doing. The first press sends the order, with no confirmation. Offline, or when
 * the order fails, it says the order has not arrived, sends it again when the network returns (only while it's on
 * screen) and lets a person retry or take it back. It shows stopped only once the app says so. Resuming asks first and
 * is a person's: agents can stop, never resume.
 */
function KillSwitch({ state, onStop, onResume, onWithdraw, text, className }: KillSwitchProps) {
  const statusId = useId()
  const status = useRef<HTMLParagraphElement>(null)
  const handle = usePrimitive(killSwitch, { state, onStop, onWithdraw })
  const { api } = handle
  useNetworkStatus((online) => {
    if (online) api.reconnected()
    else api.disconnected()
  })

  return usePart(
    handle,
    "root",
    {},
    {
      ...rootAttributes,
      tabIndex: -1,
      "aria-label": text.title,
      "aria-describedby": statusId,
      className: cn(
        "flex min-w-0 flex-col gap-items rounded-surface border bg-card/(--glass-opacity) p-inset-surface text-card-foreground shadow-surface outline-none backdrop-surface data-[state=unsent]:border-destructive-border",
        className,
      ),
      children: (store: KillSwitchStore & { display: KillSwitchDisplay; busy: boolean }) => (
        <KillSwitchBody
          store={store}
          statusId={statusId}
          statusRef={status}
          text={text}
          onResume={onResume}
          canWithdraw={
            store.order === KillSwitchState.unsent || (state === KillSwitchState.unsent && onWithdraw !== undefined)
          }
          stop={(event) => api.stop(event)}
          withdraw={(event) => api.withdraw(event)}
        />
      ),
    },
    "section",
  )
}

function KillSwitchBody({
  store,
  statusId,
  statusRef,
  text,
  onResume,
  canWithdraw,
  stop,
  withdraw,
}: {
  store: KillSwitchStore & { display: KillSwitchDisplay; busy: boolean }
  statusId: string
  statusRef: RefObject<HTMLParagraphElement | null>
  text: KillSwitchText
  onResume?: () => unknown
  canWithdraw: boolean
  stop: (event: Event) => unknown
  withdraw: (event: Event) => unknown
}) {
  const { display, busy } = store
  useAnnounceChange(display, () => statusRef.current?.textContent ?? undefined, { assertive: urgent.has(display) })
  const stoppable =
    display === KillSwitchState.running ||
    display === KillSwitchState.unknown ||
    display === KillSwitchState.unsent ||
    display === "sending"
  const current = look[display]
  return (
    <>
      <p
        id={statusId}
        ref={statusRef}
        data-slot="kill-switch-status"
        className={cn(
          "flex items-center gap-inline text-body font-medium [&_svg]:size-4 [&_svg]:shrink-0",
          current.className,
        )}
      >
        {current.icon === null ? null : <span aria-hidden="true">{current.icon}</span>}
        <span>{text.status[display]}</span>
      </p>
      {stoppable || display === KillSwitchState.stopping ? (
        <div ref={focusRootWhenLeaving} className="flex flex-wrap items-center gap-items">
          <Button
            variant="destructive"
            size="lg"
            data-agent-hidden=""
            className="min-w-0 flex-1 pointer-coarse:h-(--control-height-touch)"
            loading={busy || display === KillSwitchState.stopping}
            disabled={!stoppable}
            focusableWhenDisabled
            onClick={(event) => {
              stop(event.nativeEvent)
            }}
          >
            <OctagonXIcon />
            {display === KillSwitchState.unsent ? text.retry : text.stop}
          </Button>
          {display === KillSwitchState.unsent && canWithdraw && !busy ? (
            <Button
              variant="outline"
              size="lg"
              data-agent-hidden=""
              className="pointer-coarse:h-(--control-height-touch)"
              onClick={(event) => {
                withdraw(event.nativeEvent)
              }}
            >
              {text.withdraw}
            </Button>
          ) : null}
        </div>
      ) : null}
      {display === KillSwitchState.stopped && onResume && text.resume !== undefined ? (
        <div data-agent-hidden="" className="flex">
          <ConfirmDialog
            trigger={
              <>
                <PlayIcon />
                {text.resume}
              </>
            }
            title={text.resumeTitle ?? text.resume}
            description={text.resumeDescription}
            labels={{ confirm: text.resumeConfirm ?? text.resume, cancel: text.cancel }}
            agentConfirm={text.resumeAgentConfirm}
            onConfirm={() => onResume()}
          />
        </div>
      ) : null}
    </>
  )
}

export { KillSwitch }
export type { KillSwitchProps, KillSwitchText }
