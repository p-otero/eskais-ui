function holds<T>(_value: unknown): _value is T {
  return true
}

export function assumeType<T>(value: unknown): T {
  if (holds<T>(value)) return value
  throw new TypeError("Unreachable.")
}
