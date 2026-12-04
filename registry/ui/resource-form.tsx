"use client"

import {
  FieldKind,
  FormStage,
  permitted,
  ResourceAction,
  ResourceFormMode,
  ServiceErrorKind,
  formSchemaOf,
  isStoredDraft,
  toServiceError,
  valueAt,
  resolveText,
  type DraftOptions,
  type FieldDef,
  type ResolvedField,
  type Resource,
  type StandardSchema,
  type Locale,
} from "@eskais/app-sdk"
import { useDataLayer, useDraft, useResource, useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useState, type ReactNode } from "react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerBackdrop, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer"
import { Form, FormActions, FormRootError, FormServerError, useFormInstance } from "@/components/ui/form"
import { FormDialog } from "@/components/ui/form-dialog"
import { LoadingState } from "@/components/ui/loading-state"
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import {
  ResourceQuickCreateContext,
  type QuickCreateOpener,
  type QuickCreateRequest,
} from "@/components/ui/resource-combobox"
import { ResourceFields } from "@/components/ui/resource-fields"
import { resourceDraft, type ResourceDraftHandle } from "@/components/ui/resource-primitive"
import { reasonOf } from "@/components/ui/resource-kit"
import { toast } from "@/components/ui/toast"
import { useResourceChildren } from "@/components/ui/resource-form-children"
import { useResourceDraftSync } from "@/components/ui/use-resource-draft"
import { isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const { Root: DraftRoot } = createParts(resourceDraft, { root: "div" })

type Values = Record<string, unknown>

type ResourceFormProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  id?: Id
  defaults?: Partial<T>
  /** `inline` (default), `dialog` or `drawer`; `page` is `inline` on a page of its own. */
  mode?: ResourceFormMode
  trigger?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  fields?: readonly (string | FieldDef<T>)[]
  layout?: "stack" | "grid"
  /** Unsaved changes: a warning before they're lost, and a draft to restore. On by default. */
  draft?: boolean | Omit<DraftOptions, "key">
  onSaved?: (row: T) => void
  onCancel?: () => void
  className?: string
}

function emptyValue<T>(field: ResolvedField<T>): unknown {
  switch (field.kind) {
    case FieldKind.switch:
    case FieldKind.checkbox:
      return false
    case FieldKind.tags:
    case FieldKind.rows:
      return []
    case FieldKind.object:
      return undefined
    case FieldKind.number:
    case FieldKind.currency:
    case FieldKind.resource:
    case FieldKind.select:
    case FieldKind.radio:
    case FieldKind.date:
      return field.multiple ? [] : null
    default:
      return ""
  }
}

function pickFields<T>(
  all: readonly ResolvedField<T>[],
  chosen: ResourceFormProps<T, unknown, unknown>["fields"],
  i18n: Locale | undefined,
): readonly ResolvedField<T>[] {
  if (!chosen) return all
  return chosen.flatMap((entry) => {
    const key = typeof entry === "string" ? entry : entry.key
    const base = all.find((field) => field.key === key)
    if (!base) return []
    if (typeof entry === "string") return [base]
    return [
      {
        ...base,
        ...(entry.label === undefined ? {} : { label: resolveText(entry.label, i18n) }),
        ...(entry.description === undefined ? {} : { description: resolveText(entry.description, i18n) }),
        ...(entry.placeholder === undefined ? {} : { placeholder: resolveText(entry.placeholder, i18n) }),
        ...(entry.as === undefined ? {} : { kind: entry.as }),
      },
    ]
  })
}

const passThrough: StandardSchema<Values, Values> = {
  "~standard": { version: 1, vendor: "resource-form", validate: (value) => ({ value: isRecord(value) ? value : {} }) },
}

const isBlank = (value: unknown) =>
  isRecord(value) && Object.values(value).every((entry) => entry === undefined || entry === null || entry === "")

function withoutBlankObjects(
  schema: StandardSchema<Values, Values>,
  keys: readonly string[],
): StandardSchema<Values, Values> {
  if (keys.length === 0) return schema
  const strip = (value: unknown) =>
    isRecord(value)
      ? Object.fromEntries(Object.entries(value).filter(([key, entry]) => !(keys.includes(key) && isBlank(entry))))
      : value
  return {
    "~standard": {
      version: 1,
      vendor: "resource-form",
      validate: (value) => schema["~standard"].validate(strip(value)),
    },
  }
}

function serverError(error: unknown, conflict: string) {
  const failure = toServiceError(error)
  if (failure.kind === ServiceErrorKind.conflict) return new FormServerError(conflict)
  const fields = Object.fromEntries((failure.fields ?? []).map((field) => [field.path, field.message]))
  return new FormServerError(failure.message, fields)
}

async function save<T>(write: () => Promise<T>, conflict: string): Promise<T> {
  try {
    return await write()
  } catch (error) {
    throw serverError(error, conflict)
  }
}

function DraftControls({ draft, label }: { draft: ReturnType<typeof useDraft<Values>>; label: string }) {
  const { labels, locale } = useDataLayer()
  const form = useFormInstance()
  useResourceDraftSync(draft.draft)
  const stored = draft.snapshot.stored
  const restore = (): string | undefined => {
    const found = draft.draft?.restore()
    if (found === undefined || !isStoredDraft(found)) return "there is no draft"
    form.reset(found.values, { keepDefaultValues: true })
    return undefined
  }
  const discard = (): string | undefined => {
    draft.draft?.discard()
    return undefined
  }
  const handle: ResourceDraftHandle = { restore, discard }
  return (
    <DraftRoot handle={handle} aria-label={label} data-slot="resource-form-draft">
      {stored ? (
        <Alert tone="info">
          <AlertDescription className="flex flex-wrap items-center gap-items">
            {labels.draftFound(stored.savedAt, locale)}
            <Button size="sm" variant="outline" onClick={() => restore()}>
              {labels.restoreDraft}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => discard()}>
              {labels.discardDraft}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
    </DraftRoot>
  )
}

function quickCreateOpener(show: (render: (() => ReactNode) | null) => void): QuickCreateOpener {
  return function open<T, Id, F>({ resource, defaults, onSaved }: QuickCreateRequest<T, Id, F>) {
    return new Promise<void>((resolve) => {
      const close = () => {
        show(null)
        resolve()
      }
      show(() => (
        <ResourceForm
          resource={resource}
          mode={ResourceFormMode.dialog}
          open
          defaults={defaults}
          draft={false}
          onSaved={(row) => {
            onSaved(row)
            close()
          }}
          onOpenChange={(next) => {
            if (!next) close()
          }}
        />
      ))
    })
  }
}

/**
 * Lets the `ResourceCombobox`es inside create a record in a quick-create form (`create={CreateMode.form}`). The
 * form opens as a dialog next to `children`, never inside their `<form>`. `ResourceForm` has one already.
 */
function ResourceQuickCreate({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<{ render: () => ReactNode } | null>(null)
  const [open] = useState(() => quickCreateOpener((render) => setRequest(render ? { render } : null)))
  return (
    <ResourceQuickCreateContext value={open}>
      {children}
      {request?.render() ?? null}
    </ResourceQuickCreateContext>
  )
}

/**
 * Create or edit a record: the fields come from the resource (and its schema), validate with it, take the server's
 * field errors and focus the first error. Editing loads the record first; saving refreshes every list of the
 * resource and offers Undo. Unsaved changes ask before they're lost, and a draft can come back.
 */
function ResourceForm<T, Id, F>({
  resource: resourceProp,
  id,
  defaults,
  mode = ResourceFormMode.inline,
  trigger,
  open,
  onOpenChange,
  fields: chosen,
  layout = "stack",
  draft: draftOption = true,
  onSaved,
  onCancel,
  className,
}: ResourceFormProps<T, Id, F>) {
  const { labels, resource, i18n, session } = useResourceLayer(resourceProp)
  const stage = id === undefined ? FormStage.create : FormStage.edit
  const record = useResource(resource, id)
  const mutations = useResourceMutations(resource)
  const draft = useDraft<Values>(
    draftOption === false
      ? undefined
      : {
          key: `${resource.key}:${id === undefined ? "new" : resource.idKey(id)}`,
          ...(draftOption === true ? {} : draftOption),
        },
  )
  const [formKey, setFormKey] = useState(0)
  const one = resource.label(1)
  const shown = permitted(pickFields(resource.fields(stage), chosen, i18n), session, resource)
  const keys = shown.map((field) => field.key)
  const children = useResourceChildren(shown, id)
  const objectKeys = shown.filter((field) => field.kind === FieldKind.object).map((field) => field.key)
  const schema = withoutBlankObjects(formSchemaOf(resource, stage, keys) ?? passThrough, objectKeys)
  const row = record.row
  const title =
    stage === FormStage.create
      ? (resource.createLabel ?? labels.create(one))
      : labels.editRecord(row === undefined ? one : resource.title(row))
  const allowed = reasonOf(
    resource.check(
      stage === FormStage.create ? ResourceAction.create : ResourceAction.update,
      row,
      session,
      labels.notAllowed,
    ),
  )
  const defaultValues: Values = Object.fromEntries(
    shown.map((field) => {
      if (children.keys.includes(field.key)) return [field.key, children.previous[field.key] ?? []]
      const fromRow = row === undefined ? undefined : valueAt(row, field.key)
      const fromDefaults = valueAt(defaults, field.key)
      return [field.key, fromRow ?? fromDefaults ?? emptyValue(field)]
    }),
  )

  const submit = async (values: Values) => {
    const unshown = Object.fromEntries(
      Object.entries(isRecord(defaults) ? defaults : {}).filter(([key]) => !keys.includes(key)),
    )
    await children.check(values)
    const own = Object.fromEntries(
      Object.entries(values).filter(
        ([key, value]) => !children.keys.includes(key) && !(objectKeys.includes(key) && isBlank(value)),
      ),
    )
    const input = resource.inputOf(stage === FormStage.create ? { ...unshown, ...own } : own)
    const saved = await save(
      id === undefined ? () => mutations.create(input) : () => mutations.update(id, input, { version: record.version }),
      labels.failed,
    )
    await save(() => children.save(resource.idOf(saved), values), labels.failed)
    draft.draft?.discard()
    const previous = row
    const undo =
      stage === FormStage.edit && previous !== undefined && id !== undefined
        ? { action: { label: labels.undo, onAction: () => void mutations.update(id, previous) } }
        : {}
    toast.success(
      stage === FormStage.create ? labels.created(resource.title(saved)) : labels.saved(resource.title(saved)),
      undo,
    )
    setFormKey((key) => key + 1)
    onSaved?.(saved)
  }

  const draftLabel = labels.draft(title)
  const body = (
    <>
      {draft.draft ? <DraftControls draft={draft} label={draftLabel} /> : null}
      <ResourceFields
        fields={shown}
        context={{ row, values: resource.inputOf(defaultValues), disabled: allowed !== undefined }}
        grid={layout === "grid"}
      />
    </>
  )

  if (id !== undefined && (record.isLoading || children.loading)) return <LoadingState label={labels.loading} />
  if (id !== undefined && record.error)
    return (
      <Empty size="panel">
        <EmptyHeader>
          <EmptyTitle>
            {record.error.kind === ServiceErrorKind.forbidden ? labels.forbidden(one) : labels.notFound(one)}
          </EmptyTitle>
        </EmptyHeader>
      </Empty>
    )

  if (mode === ResourceFormMode.dialog)
    return (
      <ResourceQuickCreate>
        <FormDialog
          messages={labels.issues}
          key={formKey}
          schema={schema}
          defaultValues={defaultValues}
          title={title}
          trigger={trigger}
          open={open}
          onOpenChange={(next) => {
            onOpenChange?.(next)
            if (!next) onCancel?.()
          }}
          submitLabel={labels.save}
          cancelLabel={labels.cancel}
          confirmDiscard={labels.unsavedChanges}
          discardLabel={labels.discard}
          keepEditingLabel={labels.keepEditing}
          onSubmit={submit}
          label={title}
        >
          {body}
        </FormDialog>
      </ResourceQuickCreate>
    )

  const form = (
    <Form
      messages={labels.issues}
      key={formKey}
      schema={schema}
      defaultValues={defaultValues}
      onSubmit={submit}
      label={title}
      className={cn("flex flex-col gap-group", className)}
    >
      {body}
      <FormRootError />
      <FormActions
        submitLabel={labels.save}
        secondaryAction={
          onCancel ? (
            <Button type="button" variant="ghost" onClick={onCancel}>
              {labels.cancel}
            </Button>
          ) : undefined
        }
      />
    </Form>
  )

  if (mode === ResourceFormMode.drawer)
    return (
      <ResourceQuickCreate>
        <Drawer open={open} onOpenChange={(next) => onOpenChange?.(next)}>
          {trigger === undefined ? null : <DrawerTrigger>{trigger}</DrawerTrigger>}
          <DrawerBackdrop />
          <DrawerContent className="flex flex-col gap-group p-inset-surface">
            <DrawerHeader>
              <DrawerTitle>{title}</DrawerTitle>
            </DrawerHeader>
            {form}
          </DrawerContent>
        </Drawer>
      </ResourceQuickCreate>
    )

  return <ResourceQuickCreate>{form}</ResourceQuickCreate>
}

export { ResourceForm, ResourceQuickCreate }
export type { ResourceFormProps }
