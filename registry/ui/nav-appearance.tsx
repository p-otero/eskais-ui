"use client"

import {
  AppearanceChoice,
  AppearanceField,
  lookup,
  SettingsScope,
  type AppearanceSettings,
  type AppearanceValues,
  type Settings,
} from "@eskais/app-sdk"
import { useAppearance, useDataLayer, useErrorText, useSettings } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useState, useSyncExternalStore, type ReactNode } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Appearance, createAppearance } from "@/components/ui/appearance"
import { navAppearanceAgent, type NavAppearanceHandle } from "@/components/ui/nav-appearance-primitive"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Label } from "@/components/ui/label"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import { ConflictAlert } from "@/components/ui/resource-conflict-alert"
import { reasonOf } from "@/components/ui/resource-kit"
import { Select } from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { useAppearanceTarget, useDroppedPreview } from "@/components/ui/use-nav-appearance"
import { isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const { Root: AppearanceRoot } = createParts(navAppearanceAgent, { root: "div" })

const allFields: readonly AppearanceField[] = [
  AppearanceField.colorScheme,
  AppearanceField.theme,
  AppearanceField.palette,
  AppearanceField.density,
  AppearanceField.radius,
]

const selectFields = new Set<AppearanceField>([AppearanceField.theme, AppearanceField.radius])

type Draft = Partial<Record<AppearanceField, string>>

type NavAppearanceProviderProps<Theme extends string, Palette extends string> = {
  appearance: AppearanceSettings<Theme, Palette>
  children?: ReactNode
}

/**
 * Keeps `.dark`, `data-color-scheme`, `data-theme`, `data-palette`, `data-density` and `data-radius` on `<html>` set to
 * the look `defineAppearance` puts in effect, previews included. Render it once, near the app's root.
 */
function NavAppearanceProvider<Theme extends string, Palette extends string>({
  appearance,
  children,
}: NavAppearanceProviderProps<Theme, Palette>) {
  const values = useAppearance(appearance)
  const [look] = useState(() =>
    createAppearance<Theme, Palette>({
      ...values,
      themes: appearance.choices.theme,
      palettes: appearance.choices.palette,
    }),
  )
  useAppearanceTarget(appearance, look)
  return (
    <Appearance appearance={look} script={false}>
      {children}
    </Appearance>
  )
}

const valuesOf = (values: unknown): Record<string, unknown> => (isRecord(values) ? values : {})

type LevelProps<Theme extends string, Palette extends string, Values extends object> = {
  appearance: AppearanceSettings<Theme, Palette>
  settings: Settings<Values>
  scope: SettingsScope
  title: string
  description?: string
  /** The organisation's look, for a person's level that can follow it. */
  inherited?: AppearanceValues<Theme, Palette>
  fields: readonly AppearanceField[]
}

function AppearanceLevel<Theme extends string, Palette extends string, Values extends object>({
  appearance,
  settings,
  scope,
  title,
  description,
  inherited,
  fields,
}: LevelProps<Theme, Palette, Values>) {
  const { labels, i18n, errors, session } = useDataLayer()
  const errorText = useErrorText()
  const state = useSettings(settings)
  const words = labels.appearanceScreen
  const [draft, setDraft] = useState<Draft>({})
  useDroppedPreview(appearance, scope)
  const stored = valuesOf(state.values)
  const changed = Object.keys(draft).length > 0
  const shown = (field: AppearanceField) => draft[field] ?? String(stored[field])

  const nameOf = (field: AppearanceField, value: string) =>
    lookup(i18n, `settings.${appearance.id}.values.${field}.${value}`) ?? words.values[field][value] ?? value
  const optionsOf = (field: AppearanceField) => {
    const own: readonly string[] = appearance.choices[field]
    const options = own.map((value) => ({ value, label: nameOf(field, value) }))
    if (!inherited) return options
    const label = words.inherit(nameOf(field, inherited[field]))
    return [{ value: AppearanceChoice.inherit, label }, ...options]
  }

  const change = (field: AppearanceField, value: string) => {
    const next = { ...draft, [field]: value }
    setDraft(next)
    appearance.preview(scope, next)
  }
  const drop = () => {
    setDraft({})
    appearance.preview(scope, undefined)
  }
  const save = async () => {
    const done = await settings.apply(draft, { session, notAllowed: labels.notAllowed })
    if (done !== true) return
    drop()
    toast.success(labels.settingsScreen.saved)
  }
  const reload = async () => {
    await state.reload()
    drop()
  }
  const saveAnyway = async () => {
    const done = await state.saveAnyway()
    if (done === true) {
      drop()
      toast.success(labels.settingsScreen.saved)
    } else toast.error(labels.failed, { description: done.reason })
  }
  const reset = async () => {
    const done = await state.reset()
    if (done === true) drop()
  }

  const failure = state.error && !state.conflict ? errorText(errors.classify(state.error)) : undefined

  return (
    <section aria-label={title} data-slot="nav-appearance-level" data-scope={scope} className="flex flex-col gap-group">
      <div className="flex flex-col gap-inline">
        <h3 className="text-title-sm tracking-tight">{title}</h3>
        {description === undefined ? null : <p className="text-body-sm text-muted-foreground">{description}</p>}
      </div>
      {state.conflict ? (
        <ConflictAlert
          title={labels.settingsScreen.changed}
          onReload={() => void reload()}
          onSaveAnyway={saveAnyway}
          pending={state.saving}
        />
      ) : null}
      {failure === undefined ? null : (
        <Alert tone="destructive">
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-col gap-group">
        {fields.map((field) =>
          selectFields.has(field) ? (
            <Field key={field} data-field={field}>
              <FieldLabel>{words.fields[field]}</FieldLabel>
              <Select
                options={optionsOf(field)}
                value={shown(field)}
                onValueChange={(value) => {
                  if (value !== null) change(field, value)
                }}
                triggerProps={{ className: "w-64 max-w-full" }}
              />
            </Field>
          ) : (
            <Field key={field} data-field={field}>
              <FieldLabel>{words.fields[field]}</FieldLabel>
              <RadioGroup
                value={shown(field)}
                onValueChange={(value) => {
                  if (value !== null) change(field, value)
                }}
                className="flex-row flex-wrap gap-x-group gap-y-items"
              >
                {optionsOf(field).map((option) => (
                  <Label key={option.value} className="pointer-coarse:min-h-(--control-height-touch)">
                    <Radio value={option.value}>
                      <RadioIndicator />
                    </Radio>
                    {field === AppearanceField.palette && option.value !== AppearanceChoice.inherit ? (
                      <span
                        aria-hidden
                        data-slot="appearance-swatch"
                        data-palette={option.value === "default" ? undefined : option.value}
                        className="size-4 shrink-0 rounded-full border border-border bg-primary"
                      />
                    ) : null}
                    {option.label}
                  </Label>
                ))}
              </RadioGroup>
            </Field>
          ),
        )}
      </div>
      <div className="flex flex-wrap items-center gap-items">
        <Button type="button" onClick={() => void save()} disabled={!changed} loading={state.saving}>
          {labels.save}
        </Button>
        {changed ? (
          <Button type="button" variant="ghost" onClick={drop}>
            {words.discard}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          data-agent-confirm={labels.settingsScreen.reset}
          onClick={() => void reset()}
        >
          {labels.settingsScreen.reset}
        </Button>
      </div>
    </section>
  )
}

const organizationValues = <Theme extends string, Palette extends string>(
  appearance: AppearanceSettings<Theme, Palette>,
) => appearance.organization?.getSnapshot().values

type NavAppearanceProps<Theme extends string, Palette extends string> = {
  appearance: AppearanceSettings<Theme, Palette>
  /** Which fields show, in order; every field by default. */
  fields?: readonly AppearanceField[]
  className?: string
}

/**
 * The appearance settings of a `defineAppearance`: colour scheme, theme, palette with swatches, density and corners.
 * Changes show at once through `NavAppearanceProvider` and are kept with Save. With an organisation's look, people who
 * may change it get its form too, and each of their own fields can follow it. Agents read `values()` and
 * `set({ … }, "user" | "app")` through its group, and a refused level, permission or value fails with why.
 */
function NavAppearance<Theme extends string, Palette extends string>({
  appearance,
  fields = allFields,
  className,
}: NavAppearanceProps<Theme, Palette>) {
  const { labels, session } = useDataLayer()
  const words = labels.appearanceScreen
  const effective = useAppearance(appearance)
  const theirs = useSyncExternalStore(
    appearance.subscribe,
    () => organizationValues(appearance),
    () => organizationValues(appearance),
  )
  const { user, organization } = appearance
  const asking = { session, notAllowed: labels.notAllowed }
  const denied = organization ? reasonOf(organization.check(asking)) : undefined
  const inherited = user && theirs ? appearance.resolve({ organization: theirs }) : undefined

  const levelOf = (level: unknown) => {
    if (level === undefined) return user ?? organization
    if (level === SettingsScope.user) return user
    if (level === SettingsScope.app) return organization
    return undefined
  }

  const handle: NavAppearanceHandle = {
    values: () => ({
      effective,
      ...(user ? { user: user.getSnapshot().values } : {}),
      ...(organization ? { organization: organization.getSnapshot().values } : {}),
      choices: appearance.choices,
    }),
    set(input, level) {
      const settings = levelOf(level)
      if (!settings) return `there's no ${String(level)} appearance`
      const why = reasonOf(settings.checkApply(input, asking))
      if (why === undefined) void settings.apply(input, asking)
      return why
    },
  }

  return (
    <AppearanceRoot
      handle={handle}
      aria-label={words.title}
      data-slot="nav-appearance"
      className={cn("flex flex-col gap-section", className)}
    >
      {organization && denied === undefined ? (
        <AppearanceLevel
          appearance={appearance}
          settings={organization}
          scope={SettingsScope.app}
          title={words.organization}
          description={words.organizationDescription}
          fields={fields}
        />
      ) : null}
      {organization && !user && denied !== undefined ? (
        <Alert tone="info">
          <AlertDescription>{denied}</AlertDescription>
        </Alert>
      ) : null}
      {user ? (
        <AppearanceLevel
          appearance={appearance}
          settings={user}
          scope={SettingsScope.user}
          title={organization ? words.personal : words.title}
          fields={fields}
          {...(inherited ? { inherited } : {})}
        />
      ) : null}
    </AppearanceRoot>
  )
}

export { NavAppearance, NavAppearanceProvider }
export type { NavAppearanceProps, NavAppearanceProviderProps }
