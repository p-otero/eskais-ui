import { assumeType } from "../core/assume.ts"
import { JsonType } from "../core/constants.ts"
import { isBoolean, isRecord, isString } from "../core/guards.ts"
import { ownText } from "../i18n/current-locale.ts"
import { notificationsScreenEn } from "../i18n/catalog-en-parts.ts"
import type { Text } from "../i18n/locale.ts"
import type { PreferencesStore } from "../preferences/stores.ts"
import type { StandardIssue, StandardResult, StandardSchema } from "../resource/schema.ts"
import { createSettings, type Settings } from "../settings/settings-core.ts"
import { settingsKit } from "../settings/settings-kit.ts"

const english = { notificationsScreen: notificationsScreenEn }

/** Toasts on or off, the kinds muted everywhere, and per channel (`email`, `push`) the kinds it delivers. */
export type NotificationPreferenceValues<Kind extends string = string, Channel extends string = never> = {
  toasts: boolean
  muted: Kind[]
} & { [C in Channel]: Kind[] }

export type NotificationPreferencesOptions<Kind extends string, Channel extends string = never> = {
  /** Stored under `settings.<id>`, worded by the catalog's `settings.<id>`, like any `defineSettings`. */
  id: string
  /** The kinds, as a list or the `kinds` object of `defineNotifications`. */
  kinds: readonly Kind[] | { readonly [K in Kind]: unknown }
  /** Where else notifications go besides the app; each lists the kinds it delivers, all of them by default. */
  channels?: readonly Channel[] | undefined
  /** Default `localPreferences()`; the backend's store when its server honours the mutes. */
  storage?: PreferencesStore | undefined
  label?: Text | undefined
}

export type NotificationPreferences<Kind extends string = string, Channel extends string = never> = Settings<
  NotificationPreferenceValues<Kind, Channel>
>

const reserved = new Set(["toasts", "muted"])

type KindsInput<Kind extends string> = readonly Kind[] | { readonly [K in Kind]: unknown }

const isKindList = <Kind extends string>(kinds: KindsInput<Kind>): kinds is readonly Kind[] => Array.isArray(kinds)

function kindsOf<Kind extends string>(kinds: KindsInput<Kind>): readonly Kind[] {
  if (isKindList(kinds)) return kinds
  return Object.keys(kinds).filter((kind): kind is Kind => kind in kinds)
}

function kindList<Kind extends string>(
  value: unknown,
  key: string,
  known: ReadonlySet<string>,
  issues: StandardIssue[],
): Kind[] {
  if (!Array.isArray(value)) {
    issues.push({ message: ownText(english, "notificationsScreen.preferences.notKinds"), path: [key] })
    return []
  }
  const list: readonly unknown[] = value
  const kinds = list.filter((entry): entry is Kind => isString(entry) && known.has(entry))
  if (kinds.length !== list.length)
    issues.push({ message: ownText(english, "notificationsScreen.preferences.notKinds"), path: [key] })
  return [...new Set(kinds)]
}

function valuesOf<Kind extends string, Channel extends string>(
  perChannel: Record<string, Kind[]>,
  toasts: boolean,
  muted: Kind[],
): NotificationPreferenceValues<Kind, Channel> {
  // Workaround: TypeScript can't read a record built from the `channels` list back as one key per `Channel`.
  return assumeType<NotificationPreferenceValues<Kind, Channel>>({ ...perChannel, toasts, muted })
}

/**
 * A `defineSettings` of a person's notification preferences, so `NavSettings` shows it and `useSettings` reads it:
 * `toasts`, the `muted` kinds and one list of kinds per channel. `defineNotifications({ preferences })` hides the
 * toasts of muted kinds; the backend reads the same values to stop sending them.
 */
export function defineNotificationPreferences<Kind extends string, Channel extends string = never>(
  options: NotificationPreferencesOptions<Kind, Channel>,
): NotificationPreferences<Kind, Channel> {
  const kinds = kindsOf(options.kinds)
  const channels: readonly Channel[] = options.channels ?? []
  for (const channel of channels)
    if (reserved.has(channel)) throw new TypeError(`A notification channel can't be named ${channel}.`)
  const known = new Set<string>(kinds)
  const kindsProperty = (title: string | undefined) => ({
    type: JsonType.array,
    items: { type: JsonType.string, enum: kinds },
    ...(title === undefined ? {} : { title }),
  })

  function validate(value: unknown): StandardResult<NotificationPreferenceValues<Kind, Channel>> {
    if (!isRecord(value)) return { issues: [{ message: ownText(english, "notificationsScreen.preferences.notKinds") }] }
    const issues: StandardIssue[] = []
    const toasts = value.toasts
    if (!isBoolean(toasts))
      issues.push({ message: ownText(english, "notificationsScreen.preferences.notBoolean"), path: ["toasts"] })
    const muted = kindList<Kind>(value.muted, "muted", known, issues)
    const perChannel = Object.fromEntries(
      channels.map((channel) => [channel, kindList<Kind>(value[channel], channel, known, issues)]),
    )
    if (issues.length > 0) return { issues }
    return { value: valuesOf<Kind, Channel>(perChannel, toasts === true, muted) }
  }

  const schema: StandardSchema<unknown, NotificationPreferenceValues<Kind, Channel>> & {
    "~standard": { jsonSchema: { input: () => unknown } }
  } = {
    "~standard": {
      version: 1,
      vendor: "app-sdk",
      validate,
      jsonSchema: {
        input: () => ({
          type: JsonType.object,
          properties: {
            toasts: { type: JsonType.boolean, title: ownText(english, "notificationsScreen.preferences.toasts") },
            muted: kindsProperty(ownText(english, "notificationsScreen.preferences.muted")),
            ...Object.fromEntries(channels.map((channel) => [channel, kindsProperty(undefined)])),
          },
          required: ["toasts", "muted", ...channels],
        }),
      },
    },
  }

  const defaults = valuesOf<Kind, Channel>(
    Object.fromEntries(channels.map((channel) => [channel, [...kinds]])),
    true,
    [],
  )

  return createSettings<NotificationPreferenceValues<Kind, Channel>>(
    {
      id: options.id,
      schema,
      defaults,
      ...(options.storage === undefined ? {} : { storage: options.storage }),
      ...(options.label === undefined ? {} : { label: options.label }),
    },
    settingsKit,
  )
}
