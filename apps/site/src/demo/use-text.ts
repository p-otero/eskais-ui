import type { MessageValues } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"

/** The app's own words, from the same catalog as the blocks', in the `DataLayer`'s language. */
export function useText() {
  const { i18n } = useDataLayer()
  return (key: string, values?: MessageValues) => i18n?.t(key, values) ?? key
}
