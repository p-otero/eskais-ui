import { definePermissions, ResourceAction } from "@eskais/app-sdk"

import type { Account } from "./account"

export const Operation = { read: "read", write: "write" } as const
export type Operation = (typeof Operation)[keyof typeof Operation]

export const Role = { member: "member" } as const
export type Role = (typeof Role)[keyof typeof Role]

const everyone = (_account: Account) => Role.member

export const permissions = definePermissions({
  operations: Operation,
  uses: {
    [ResourceAction.list]: Operation.read,
    [ResourceAction.get]: Operation.read,
    [ResourceAction.export]: Operation.read,
    [ResourceAction.history]: Operation.read,
    [ResourceAction.create]: Operation.write,
    [ResourceAction.update]: Operation.write,
    [ResourceAction.remove]: Operation.write,
    [ResourceAction.restore]: Operation.write,
    [ResourceAction.import]: Operation.write,
  },
  roles: everyone,
  rules: {
    roles: {
      [Role.member]: { read: true, write: true },
    },
  },
})
