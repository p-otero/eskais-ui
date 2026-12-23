import type { App } from "../app/define-app.ts"

/** The read of who's signed in, for `useQuery`: the `DataLayer` reads the same key, so the two share one request. */
export type MeQuery<User> = {
  readonly queryKey: readonly ["app-sdk-me", string]
  readonly queryFn: () => Promise<User>
  readonly staleTime: number
  readonly retry: false
}

/**
 * `GET /me` through the app's `me()`, as `useQuery(meQueryOf(app))` reads it: once, cached until the app invalidates
 * it (after a sign-in). A failure isn't retried on its own: the `DataLayer` offers its person a retry.
 */
export function meQueryOf<User>(app: App<User>): MeQuery<User> {
  const { me } = app
  const token = app.options.token
  return {
    queryKey: ["app-sdk-me", app.id],
    queryFn: () =>
      me === undefined
        ? Promise.reject(new Error(`"${app.id}" has no \`me\`: defineApp({ me }) says how to read who's signed in.`))
        : (token?.() ?? Promise.resolve(undefined)).then((given) => me({ token: given })),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  }
}
