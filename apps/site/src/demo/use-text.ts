import type { MessageValues } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"

/** The app's own words, from the same catalog as the blocks', in the `DataLayer`'s language. */
export function useText() {
  const { locale } = useDataLayer()
  return (key: string, values?: MessageValues) => locale?.t(key, values) ?? key
}
