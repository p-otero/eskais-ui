function holds<T>(_value: unknown): _value is T {
  return true
}

/**
 * Tells TypeScript what a value is where it can't follow, like a row generated from its own schema. Every call says
 * why above it, and `test/app-sdk-lint.test.ts` holds their count.
 */
export function assumeType<T>(value: unknown): T {
  if (holds<T>(value)) return value
  throw new TypeError("Unreachable.")
}
