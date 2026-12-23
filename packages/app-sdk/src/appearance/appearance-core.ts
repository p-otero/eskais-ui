import type { CanAnswer, CanContext } from "../permissions/permissions.ts"
import { assumeType } from "../core/assume.ts"
import { JsonType } from "../core/constants.ts"
import { isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import type { Text } from "../i18n/locale.ts"
import type { CookieReader } from "../preferences/cookie.ts"
import type { PreferencesStore } from "../preferences/stores.ts"
import type { StandardIssue, StandardResult, StandardSchema } from "../resource/schema.ts"
import type { TabChannel } from "../session/tab-channel.ts"
import { createSettings, SettingsScope, type Settings } from "../settings/settings-core.ts"
import type { SettingsKit } from "../settings/settings-kit-types.ts"
import { appearanceScript, scriptHash, type AppearanceScriptLevel } from "./appearance-script.ts"
import { warnMissingStyles } from "./appearance-styles.ts"

/** `system` follows the browser's `prefers-color-scheme`. */
export const AppearanceColorScheme = { system: "system", light: "light", dark: "dark" } as const
export type AppearanceColorScheme = (typeof AppearanceColorScheme)[keyof typeof AppearanceColorScheme]

/** Eskais UI's themes, the `data-theme` on `<html>`; `default` leaves it off. */
export const AppearanceTheme = { default: "default", compact: "compact", glass: "glass", liquid: "liquid" } as const
export type AppearanceTheme = (typeof AppearanceTheme)[keyof typeof AppearanceTheme]

/** Eskais UI's palettes, the `data-palette` on `<html>`; `default` leaves it off and keeps your own seeds. */
export const AppearancePalette = {
  default: "default",
  neutral: "neutral",
  blue: "blue",
  violet: "violet",
  green: "green",
  orange: "orange",
} as const
export type AppearancePalette = (typeof AppearancePalette)[keyof typeof AppearancePalette]

/** The `data-density` on `<html>`; `default` leaves it off. */
export const AppearanceDensity = { default: "default", compact: "compact" } as const
export type AppearanceDensity = (typeof AppearanceDensity)[keyof typeof AppearanceDensity]

/** The `data-radius` on `<html>`; `default` leaves it off, so the corners derive from the theme's `--radius`. */
export const AppearanceRadius = {
  default: "default",
  none: "none",
  sm: "sm",
  md: "md",
  lg: "lg",
  full: "full",
} as const
export type AppearanceRadius = (typeof AppearanceRadius)[keyof typeof AppearanceRadius]

/** A person's field that follows the organisation's look, or the defaults without one. */
export const AppearanceChoice = { inherit: "inherit" } as const
export type AppearanceChoice = (typeof AppearanceChoice)[keyof typeof AppearanceChoice]

export const AppearanceField = {
  colorScheme: "colorScheme",
  theme: "theme",
  palette: "palette",
  density: "density",
  radius: "radius",
} as const
export type AppearanceField = (typeof AppearanceField)[keyof typeof AppearanceField]

export type AppearanceValues<Theme extends string = AppearanceTheme, Palette extends string = AppearancePalette> = {
  colorScheme: AppearanceColorScheme
  theme: Theme
  palette: Palette
  density: AppearanceDensity
  radius: AppearanceRadius
}

/** A person's appearance: each field a value, or `AppearanceChoice.inherit` to follow the organisation's. */
export type AppearanceChoices<Theme extends string = AppearanceTheme, Palette extends string = AppearancePalette> = {
  [Field in keyof AppearanceValues<Theme, Palette>]: AppearanceValues<Theme, Palette>[Field] | AppearanceChoice
}

export type AppearanceOrganizationOptions = {
  /** Where the organisation's look is kept: the backend's, through `remotePreferences` or `servicePreferences`. */
  storage: PreferencesStore
  /** Default `<id>-organization`. */
  id?: string
  /** The stored record's version field, as `defineSettings`'s `version`. */
  version?: string
  label?: Text
  /** Who may change it: `({ has }) => has(Permission.appearanceUpdate)`. Everyone without it; the server decides. */
  can?: ((context: CanContext) => CanAnswer) | undefined
}

export type AppearanceOptions<Theme extends string = AppearanceTheme, Palette extends string = AppearancePalette> = {
  /** Default `appearance`: stored under `settings.<id>`. */
  id?: string
  /** What a field shows until someone chooses: `system`, the first theme and palette, the default density and radius. */
  defaults?: Partial<AppearanceValues<NoInfer<Theme>, NoInfer<Palette>>>
  /** The `data-theme` values the app ships. Default every Eskais UI theme. */
  themes?: readonly Theme[]
  /** The `data-palette` values the app ships. Default every Eskais UI palette. */
  palettes?: readonly Palette[]
  /** Where the person's choice is kept. Default `localPreferences()`; `cookiePreferences()` lets a server render it. */
  storage?: PreferencesStore
  /**
   * Without `organization`: `SettingsScope.app` makes the one look the organisation's, which only a person its `can`
   * allows changes. Default `SettingsScope.user`.
   */
  scope?: SettingsScope
  /** With `SettingsScope.app`, who may change the look: `({ has }) => has(Permission.appearanceUpdate)`. */
  can?: ((context: CanContext) => CanAnswer) | undefined
  /** An organisation's look under the person's: it sets the defaults, and each field a person leaves to it follows it. */
  organization?: AppearanceOrganizationOptions
  /** The person's stored record's version field, as `defineSettings`'s `version`. */
  version?: string
  label?: Text
  /** A change shows in the app's other tabs. Default true. */
  crossTab?: boolean
  channel?: TabChannel
}

/**
 * What `attach` keeps in step with the look: the registry's `createAppearance(…)`, or anything with a `set` per
 * field.
 */
export type AppearanceTarget = {
  readonly [Field in AppearanceField]: { set(value: string): unknown }
}

/** The attributes `<html>` carries for a look, as React props: spread them on the server-rendered `<html>`. */
export type AppearanceAttributes = {
  className?: string
  "data-color-scheme": AppearanceColorScheme
  "data-theme"?: string
  "data-palette"?: string
  "data-density"?: string
  "data-radius"?: string
}

export type AppearanceLevels = {
  /** The person's choice, as stored or read from cookies. */
  user?: unknown
  /** The organisation's look, as stored or read from cookies. */
  organization?: unknown
}

export type AppearanceChoiceLists<
  Theme extends string = AppearanceTheme,
  Palette extends string = AppearancePalette,
> = {
  readonly [Field in keyof AppearanceValues<Theme, Palette>]: readonly AppearanceValues<Theme, Palette>[Field][]
}

export type AppearanceSettings<Theme extends string = AppearanceTheme, Palette extends string = AppearancePalette> = {
  readonly id: string
  readonly options: AppearanceOptions<Theme, Palette>
  /** The person's choice; undefined when the look is the organisation's alone (`scope: SettingsScope.app`). */
  readonly user: Settings<AppearanceChoices<Theme, Palette>> | undefined
  /** The organisation's look, app-scoped: changing it asks its `can`. */
  readonly organization: Settings<AppearanceValues<Theme, Palette>> | undefined
  readonly defaults: AppearanceValues<Theme, Palette>
  /** Every value each field takes. */
  readonly choices: AppearanceChoiceLists<Theme, Palette>
  /** The look in effect: the person's choice over the organisation's over the defaults, previews included. */
  getSnapshot(this: void): AppearanceValues<Theme, Palette>
  subscribe(this: void, listener: () => void): () => void
  /** The look the given levels make; a field missing or not one of its choices falls through to the next level. */
  resolve(levels?: AppearanceLevels): AppearanceValues<Theme, Palette>
  /** The look in effect from the request's cookies: the defaults for a level stored elsewhere. */
  fromCookies(cookies: CookieReader): AppearanceValues<Theme, Palette>
  /** What `<html>` carries for `values`, the look in effect by default. */
  attributes(values?: AppearanceValues<Theme, Palette>): AppearanceAttributes
  /**
   * Shows unsaved values of one level (`SettingsScope.user` or `SettingsScope.app`) in the look until they're saved
   * or `undefined` drops them.
   */
  preview(scope: SettingsScope, values: Readonly<Partial<Record<AppearanceField, string>>> | undefined): void
  /**
   * Reads the stores and follows other tabs; with a `target`, keeps it set to the look in effect. Browser only. In
   * development it warns about an offered theme or palette the page has no CSS for.
   */
  attach(options?: { target?: AppearanceTarget }): () => void
  /**
   * An inline script for `<head>` that puts the stored look on `<html>` before the first paint, as `attach` will: it
   * reads each level kept in `localPreferences`, `sessionPreferences` or `cookiePreferences`, and a level kept
   * elsewhere shows the defaults until `attach`. The same for every visitor, so a CSP can allow it by `scriptHash()`.
   */
  script(): string
  /** The script's CSP source, `'sha256-…'`, for a `script-src` that allows it without a nonce. */
  scriptHash(): Promise<string>
}

const fields = valuesOf(AppearanceField)

function lazyIssue(
  kit: SettingsKit,
  values: { value: string; choices: string },
  path?: readonly string[],
): StandardIssue {
  return {
    get message() {
      return kit.text("appearanceScreen.notOneOf", values)
    },
    ...(path === undefined ? {} : { path }),
  }
}

function choiceSchema<Values>(
  choices: Readonly<Record<AppearanceField, readonly string[]>>,
  inherit: boolean,
  kit: SettingsKit,
): StandardSchema<unknown, Values> & { "~standard": { jsonSchema: { input: () => unknown } } } {
  const allowed = (field: AppearanceField) => (inherit ? [AppearanceChoice.inherit, ...choices[field]] : choices[field])
  function validate(value: unknown): StandardResult<Values> {
    if (!isRecord(value)) return { issues: [lazyIssue(kit, notOneOf(value))] }
    const issues: StandardIssue[] = []
    for (const field of fields) {
      const list = allowed(field)
      if (!isOneOf(list, value[field]))
        issues.push(lazyIssue(kit, { value: String(value[field]), choices: list.join(", ") }, [field]))
    }
    if (issues.length > 0) return { issues }
    // Workaround: every field was checked against its list above, which TypeScript can't carry to the record.
    return { value: assumeType<Values>(Object.fromEntries(fields.map((field) => [field, value[field]]))) }
  }
  return {
    "~standard": {
      version: 1,
      vendor: "app-sdk",
      validate,
      jsonSchema: {
        input: () => ({
          type: JsonType.object,
          properties: Object.fromEntries(
            fields.map((field) => [field, { type: JsonType.string, enum: allowed(field) }]),
          ),
          required: fields,
        }),
      },
    },
  }
}

const fieldAttributes: Readonly<Record<AppearanceField, string>> = {
  colorScheme: "data-color-scheme",
  theme: "data-theme",
  palette: "data-palette",
  density: "data-density",
  radius: "data-radius",
}

function scriptLevel(
  settings: Pick<Settings<object>, "id" | "storage"> | undefined,
): AppearanceScriptLevel | undefined {
  const location = settings?.storage.location
  return settings && location ? { place: location.place, name: location.name(`settings.${settings.id}`) } : undefined
}

const notOneOf = (value: unknown) => ({ value: isString(value) ? value : typeof value, choices: fields.join(", ") })

export function createAppearanceSettings<Theme extends string, Palette extends string>(
  options: AppearanceOptions<Theme, Palette>,
  kit: SettingsKit,
): AppearanceSettings<Theme, Palette> {
  const id = options.id ?? "appearance"
  const scope = options.scope ?? SettingsScope.user
  if (options.organization && scope === SettingsScope.app)
    throw new TypeError("defineAppearance takes an organization or scope: app, not both.")
  // Workaround: without `themes` or `palettes` the type parameters keep their defaults, the names of these lists;
  // TypeScript can't tie a generic's default to the argument being left out.
  const { themes, palettes } = assumeType<{ themes: readonly Theme[]; palettes: readonly Palette[] }>({
    themes: options.themes ?? valuesOf(AppearanceTheme),
    palettes: options.palettes ?? valuesOf(AppearancePalette),
  })
  const [firstTheme] = themes
  const [firstPalette] = palettes
  if (firstTheme === undefined || firstPalette === undefined)
    throw new TypeError("defineAppearance needs at least one theme and one palette.")
  const choices: AppearanceChoiceLists<Theme, Palette> = {
    colorScheme: valuesOf(AppearanceColorScheme),
    theme: themes,
    palette: palettes,
    density: valuesOf(AppearanceDensity),
    radius: valuesOf(AppearanceRadius),
  }
  const styled = {
    themes: themes.filter((theme) => theme !== AppearanceTheme.default),
    palettes: palettes.filter((palette) => palette !== AppearancePalette.default),
  }
  const defaults: AppearanceValues<Theme, Palette> = {
    colorScheme: AppearanceColorScheme.system,
    theme: firstTheme,
    palette: firstPalette,
    density: AppearanceDensity.default,
    radius: AppearanceRadius.default,
    ...options.defaults,
  }
  const inherited: AppearanceChoices<Theme, Palette> = {
    colorScheme: AppearanceChoice.inherit,
    theme: AppearanceChoice.inherit,
    palette: AppearanceChoice.inherit,
    density: AppearanceChoice.inherit,
    radius: AppearanceChoice.inherit,
  }
  const shared = {
    ...(options.crossTab === undefined ? {} : { crossTab: options.crossTab }),
    ...(options.channel === undefined ? {} : { channel: options.channel }),
  }
  const own = {
    ...shared,
    ...(options.storage === undefined ? {} : { storage: options.storage }),
    ...(options.version === undefined ? {} : { version: options.version }),
    ...(options.label === undefined ? {} : { label: options.label }),
  }

  const user =
    scope === SettingsScope.app
      ? undefined
      : createSettings<AppearanceChoices<Theme, Palette>>(
          {
            id,
            schema: choiceSchema(choices, true, kit),
            defaults: options.organization ? inherited : defaults,
            ...own,
          },
          kit,
        )
  const org = options.organization
  const organization =
    scope === SettingsScope.app
      ? createSettings<AppearanceValues<Theme, Palette>>(
          {
            id,
            scope: SettingsScope.app,
            schema: choiceSchema(choices, false, kit),
            defaults,
            ...own,
            ...(options.can === undefined ? {} : { can: options.can }),
          },
          kit,
        )
      : org
        ? createSettings<AppearanceValues<Theme, Palette>>(
            {
              id: org.id ?? `${id}-organization`,
              scope: SettingsScope.app,
              schema: choiceSchema(choices, false, kit),
              defaults,
              storage: org.storage,
              ...shared,
              ...(org.version === undefined ? {} : { version: org.version }),
              ...(org.label === undefined ? {} : { label: org.label }),
              ...(org.can === undefined ? {} : { can: org.can }),
            },
            kit,
          )
        : undefined

  function pick<Field extends AppearanceField>(
    field: Field,
    levels: AppearanceLevels,
  ): AppearanceValues<Theme, Palette>[Field] {
    const list: readonly AppearanceValues<Theme, Palette>[Field][] = choices[field]
    for (const level of [levels.user, levels.organization]) {
      const value = isRecord(level) ? level[field] : undefined
      if (isOneOf(list, value)) return value
    }
    return defaults[field]
  }

  function resolve(levels: AppearanceLevels = {}): AppearanceValues<Theme, Palette> {
    return {
      colorScheme: pick(AppearanceField.colorScheme, levels),
      theme: pick(AppearanceField.theme, levels),
      palette: pick(AppearanceField.palette, levels),
      density: pick(AppearanceField.density, levels),
      radius: pick(AppearanceField.radius, levels),
    }
  }

  let previews: { user: object | undefined; organization: object | undefined } = {
    user: undefined,
    organization: undefined,
  }
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  let cached: { user: unknown; organization: unknown; previews: object; values: AppearanceValues<Theme, Palette> } = {
    user: undefined,
    organization: undefined,
    previews,
    values: resolve(),
  }

  function getSnapshot(): AppearanceValues<Theme, Palette> {
    const mine = user?.getSnapshot().values
    const theirs = organization?.getSnapshot().values
    if (cached.user === mine && cached.organization === theirs && cached.previews === previews) return cached.values
    const next = resolve({
      user: { ...mine, ...previews.user },
      organization: { ...theirs, ...previews.organization },
    })
    const same = fields.every((field) => next[field] === cached.values[field])
    cached = { user: mine, organization: theirs, previews, values: same ? cached.values : next }
    return cached.values
  }

  function subscribe(listener: () => void) {
    listeners.add(listener)
    const stops = [user?.subscribe(listener), organization?.subscribe(listener)]
    return () => {
      listeners.delete(listener)
      for (const stop of stops) stop?.()
    }
  }

  function attributes(values: AppearanceValues<Theme, Palette> = getSnapshot()): AppearanceAttributes {
    const shown: AppearanceAttributes = { "data-color-scheme": values.colorScheme }
    if (values.colorScheme === AppearanceColorScheme.dark) shown.className = "dark"
    if (values.theme !== AppearanceTheme.default) shown["data-theme"] = values.theme
    if (values.palette !== AppearancePalette.default) shown["data-palette"] = values.palette
    if (values.density !== AppearanceDensity.default) shown["data-density"] = values.density
    if (values.radius !== AppearanceRadius.default) shown["data-radius"] = values.radius
    return shown
  }

  const script = appearanceScript(
    [scriptLevel(user), scriptLevel(organization)],
    fields.map((field) => ({
      field,
      attribute: fieldAttributes[field],
      choices: choices[field],
      fallback: defaults[field],
    })),
  )

  return {
    id,
    options,
    user,
    organization,
    defaults,
    choices,
    getSnapshot,
    subscribe,
    resolve,
    fromCookies: (cookies) =>
      resolve({ user: user?.fromCookies(cookies), organization: organization?.fromCookies(cookies) }),
    attributes,
    preview(level, values) {
      const app = level === SettingsScope.app
      if (values === undefined && (app ? previews.organization : previews.user) === undefined) return
      previews = app
        ? { user: previews.user, organization: values }
        : { user: values, organization: previews.organization }
      notify()
    },
    script: () => script,
    scriptHash: () => scriptHash(script),
    attach(given = {}) {
      warnMissingStyles(styled)
      const stops = [user?.attach(), organization?.attach()]
      const target = given.target
      if (target) {
        const push = () => {
          const values = getSnapshot()
          for (const field of fields) target[field].set(values[field])
        }
        push()
        stops.push(subscribe(push))
      }
      return () => {
        for (const stop of stops) stop?.()
      }
    },
  }
}
