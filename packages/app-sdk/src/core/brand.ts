import { isObject } from "./guards.ts"

/** What made an instance: a hook that takes an instance or its options tells them apart by it, not by their shape. */
export const InstanceKind = { idleTimeout: "idle-timeout", backendSession: "backend-session" } as const
export type InstanceKind = (typeof InstanceKind)[keyof typeof InstanceKind]

const kindKey = Symbol.for("@eskais/app-sdk/instance-kind")

export function branded<T extends object>(value: T, kind: InstanceKind): T {
  Object.defineProperty(value, kindKey, { value: kind })
  return value
}

export function isKind(value: unknown, kind: InstanceKind): boolean {
  return isObject(value) && Reflect.get(value, kindKey) === kind
}
