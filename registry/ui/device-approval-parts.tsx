"use client"

import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { BanIcon, CheckIcon } from "lucide-react"
import { useId, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { deviceApprovalApprove } from "@/components/ui/device-approval-primitive"
import { cn, hasContent } from "@/lib/utils"

export const DevicePermissionList = { granted: "granted", withheld: "withheld" } as const
export type DevicePermissionList = (typeof DevicePermissionList)[keyof typeof DevicePermissionList]

type DevicePermission = {
  id: string
  label: ReactNode
  description?: ReactNode
  /** Why it's withheld, like "Your role can't grant this". */
  reason?: ReactNode
}

const approveAttributes = (agentConfirm: string): Record<`data-${string}`, string> => ({
  "data-slot": "device-approval-approve",
  "data-agent-confirm": agentConfirm,
})

const ignoreRefusal = () => undefined

const permissionLook = {
  granted: {
    icon: <CheckIcon strokeWidth={2.5} />,
    className: "border-success-border bg-success-soft text-success-soft-foreground",
  },
  withheld: {
    icon: <BanIcon strokeWidth={2.5} />,
    className: "border-warning-border bg-warning-soft text-warning-soft-foreground",
  },
}

function PermissionSection({
  kind,
  heading,
  permissions,
}: {
  kind: DevicePermissionList
  heading?: ReactNode
  permissions: readonly DevicePermission[]
}) {
  const headingId = useId()
  if (permissions.length === 0) return null
  const look = permissionLook[kind]
  const labelledBy = hasContent(heading) ? headingId : undefined
  return (
    <section
      data-slot={`device-approval-${kind}`}
      aria-labelledby={labelledBy}
      className="flex min-w-0 flex-col gap-items"
    >
      {labelledBy === undefined ? null : (
        <h3 id={headingId} className="text-title-sm">
          {heading}
        </h3>
      )}
      <ul aria-labelledby={labelledBy} className="flex flex-col gap-items">
        {permissions.map((permission) => (
          <li key={permission.id} data-slot="device-approval-permission" className="flex items-start gap-items">
            <span
              aria-hidden="true"
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full border [&_svg]:size-3.5",
                look.className,
              )}
            >
              {look.icon}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-body font-medium">{permission.label}</span>
              {hasContent(permission.description) ? (
                <span className="text-body-sm text-muted-foreground">{permission.description}</span>
              ) : null}
              {hasContent(permission.reason) ? (
                <span data-slot="device-approval-reason" className="text-caption text-muted-foreground">
                  {permission.reason}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ApproveButton({
  approve,
  blocked,
  pending,
  describedBy,
  agentConfirm,
  children,
}: {
  approve: (event?: Event) => unknown
  blocked: boolean
  pending: boolean
  describedBy?: string
  agentConfirm: string
  children: ReactNode
}) {
  const handle = usePrimitive(deviceApprovalApprove, {
    approve,
    blocked,
    pending,
  })
  const labelId = useId()
  return usePart(
    handle,
    "root",
    {},
    {
      ...approveAttributes(agentConfirm),
      "aria-labelledby": labelId,
      className: "contents",
      children: (
        <>
          <span id={labelId} hidden>
            {children}
          </span>
          <Button
            aria-describedby={describedBy}
            data-agent-hidden=""
            className="narrow:w-full"
            disabled={blocked}
            focusableWhenDisabled
            loading={pending}
            onClick={(event) => {
              const result = handle.api.approve(event.nativeEvent)
              if (result instanceof Promise) result.then(undefined, ignoreRefusal)
            }}
          >
            <CheckIcon />
            {children}
          </Button>
        </>
      ),
    },
    "span",
  )
}

export { ApproveButton, PermissionSection }
export type { DevicePermission }
