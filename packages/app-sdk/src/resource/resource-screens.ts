import type { Resource } from "./resource-types.ts"

export type ScreenComponent<Props> = (props: Props) => unknown

export type RoutedScreen<Props> =
  | string
  | ScreenComponent<Props>
  | { segment?: string; screen?: ScreenComponent<Props> }

/** What a component in place of a resource's list or create page gets. */
export type ListScreenProps<T, Id = string, F = Record<string, unknown>> = {
  /** In the app's language, and bound to the parent record in the path for a resource with a `scope`. */
  resource: Resource<T, Id, F>
}

/** What a component in place of a resource's record or edit page gets: the record, read and permitted. */
export type RecordScreenProps<T, Id = string, F = Record<string, unknown>> = ListScreenProps<T, Id, F> & {
  id: Id
  row: T
}

/** `create` and `edit` take a path segment (`"nuevo"`), a component that replaces the screen, or both. */
export type ResourceRoutes<T, Id = string, F = Record<string, unknown>> = {
  base?: string
  list?: ScreenComponent<ListScreenProps<T, Id, F>>
  create?: RoutedScreen<ListScreenProps<T, Id, F>>
  detail?: ScreenComponent<RecordScreenProps<T, Id, F>>
  edit?: RoutedScreen<RecordScreenProps<T, Id, F>>
}

/**
 * Components in place of a resource's screens. The app keeps the rest: the session's permission, the title and the
 * breadcrumb, and, for a record, its loading, missing and forbidden states.
 */
export type ResourceScreens<T, Id = string, F = Record<string, unknown>> = {
  list?: ScreenComponent<ListScreenProps<T, Id, F>>
  create?: ScreenComponent<ListScreenProps<T, Id, F>>
  detail?: ScreenComponent<RecordScreenProps<T, Id, F>>
  edit?: ScreenComponent<RecordScreenProps<T, Id, F>>
}
