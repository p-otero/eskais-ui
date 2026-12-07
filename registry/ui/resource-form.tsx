"use client"

import {
  ConflictMode,
  ErrorReason,
  FieldKind,
  FormStage,
  type EditConflict,
  permitted,
  ResourceAction,
  ResourceFormMode,
  ServiceErrorKind,
  formSchemaOf,
  isStoredDraft,
  valueAt,
  type DraftOptions,
  type FieldDef,
  FormLayout,
  type Resource,
  type ResourceInputs,
  type Version,
} from "@eskais/app-sdk"
import {
  useDataLayer,
  useDraft,
  useEditConflict,
  useResource,
  useResourceLayer,
  useResourceMutations,
} from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useRef, useState, type ReactNode } from "react"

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
import { ResourceConflictDialog } from "@/components/ui/resource-conflict"
import { ResourceConflictAlert } from "@/components/ui/resource-conflict-alert"
import { ResourceFormUploadsContext, useResourceFormUploads } from "@/components/ui/resource-field-controls"
import { ResourceFields } from "@/components/ui/resource-fields"
import { resourceDraft, type ResourceDraftHandle } from "@/components/ui/resource-primitive"
import { reasonOf } from "@/components/ui/resource-kit"
import { ResourceRecord } from "@/components/ui/resource-record"
import { toast } from "@/components/ui/toast"
import { useResourceChildren } from "@/components/ui/resource-form-children"
import {
  emptyValue,
  isBlank,
  passThrough,
  pickFields,
  withoutBlankObjects,
  type Values,
} from "@/components/ui/resource-form-values"
import { fieldLabel, save, type ServerWords } from "@/components/ui/resource-form-save"
import { useResourceDraftSync } from "@/components/ui/use-resource-draft"
import { isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const { Root: DraftRoot } = createParts(resourceDraft, { root: "div" })

const RefusedEdit = { view: "view", form: "form" } as const
type RefusedEdit = (typeof RefusedEdit)[keyof typeof RefusedEdit]

type ResourceFormProps<T, Id, F, Create = Partial<T>> = {
  resource: Resource<T, Id, F> & ResourceInputs<Create, unknown>
  id?: Id
  /** A partial row, or the resource's create body: an order's lines as its service takes them. */
  defaults?: Partial<T> | Partial<Create>
  /** `inline` (default), `dialog` or `drawer`; `page` is `inline` on a page of its own. */
  mode?: ResourceFormMode
  trigger?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  fields?: readonly (string | FieldDef<T>)[]
  layout?: FormLayout
  /** Unsaved changes: a warning before they're lost, and a draft to restore. On by default. */
  draft?: boolean | Omit<DraftOptions, "key">
  onSaved?: (row: T) => void
  onCancel?: () => void
  /** How a save over a newer version shows: the resource's `concurrency.mode`, `ConflictMode.dialog` by default. */
  conflict?: ConflictMode
  /** With `ConflictMode.alert`, also offers Save anyway; the resource's `concurrency.saveAnyway` by default. */
  saveAnyway?: boolean
  /**
   * An edit the session may not make, inline: `RefusedEdit.view` (default) shows the record's values without a form,
   * `RefusedEdit.form` the form with its fields off.
   */
  refused?: RefusedEdit
  className?: string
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
 * Creates or edits a record with the resource's fields and schema, and the server's field errors, also on a line
 * (`lines[2].quantity` or `lines.2.quantity`). Saving refreshes every list of the resource and offers Undo; unsaved
 * changes ask before they're lost.
 */
function ResourceForm<T, Id, F, Create = Partial<T>>({
  resource: resourceProp,
  id,
  defaults,
  mode = ResourceFormMode.inline,
  trigger,
  open,
  onOpenChange,
  fields: chosen,
  layout = FormLayout.stack,
  draft: draftOption = true,
  onSaved,
  onCancel,
  conflict: conflictProp,
  saveAnyway,
  refused = RefusedEdit.view,
  className,
}: ResourceFormProps<T, Id, F, Create>) {
  const { labels, resource, i18n, session, errors } = useResourceLayer(resourceProp)
  const stage = id === undefined ? FormStage.create : FormStage.edit
  const record = useResource(resource, id)
  const rows: Resource<T, Id, F> = resource
  const mutations = useResourceMutations(rows)
  const draft = useDraft<Values>(
    draftOption === false
      ? undefined
      : {
          key: `${resource.key}:${id === undefined ? "new" : resource.idKey(id)}`,
          ...(draftOption === true ? {} : draftOption),
        },
  )
  const [formKey, setFormKey] = useState(0)
  const { uploads, held } = useResourceFormUploads(id, labels.upload.busy)
  const [conflict, setConflict] = useState<{ error: EditConflict<T>; values: Values }>()
  const [readFor, setReadFor] = useState<{ formKey: number; version: Version | undefined }>()
  if (record.row !== undefined && readFor?.formKey !== formKey) setReadFor({ formKey, version: record.version })
  const readVersion = readFor?.formKey === formKey ? readFor.version : record.version
  const one = resource.label(1)
  const shown = permitted(pickFields(resource.fields(stage), chosen, i18n), session, resource)
  const keys = shown.map((field) => field.key)
  const children = useResourceChildren(shown, id)
  const objectKeys = shown.filter((field) => field.kind === FieldKind.object).map((field) => field.key)
  const schema = withoutBlankObjects(formSchemaOf(resource, stage, keys) ?? passThrough, objectKeys)
  const words: ServerWords = {
    failed: labels.failed,
    code: (failure) => errors.codeText(failure.code, i18n),
    fields: (failure) =>
      errors.fieldTexts(failure, i18n, (path) => fieldLabel(shown, path), { resource: resource.key }),
  }
  const conflictMode = conflictProp ?? resource.options.concurrency?.mode ?? ConflictMode.dialog
  const conflictValues = useRef<Values>({})
  const staleSave = useEditConflict(rows, id, {
    onReload: () => setFormKey((key) => key + 1),
    onSaved: (saved) => void finish(saved, conflictValues.current),
  })
  const row = record.row
  const title =
    stage === FormStage.create
      ? (resource.createLabel ?? labels.create(one))
      : labels.editRecord(row === undefined ? one : resource.title(row))
  const allowed = reasonOf(
    resource.check(stage === FormStage.create ? ResourceAction.create : ResourceAction.update, row, {
      session,
      notAllowed: labels.notAllowed,
    }),
  )
  const defaultValues: Values = Object.fromEntries(
    shown.map((field) => {
      if (children.keys.includes(field.key)) return [field.key, children.previous[field.key] ?? []]
      const fromRow = row === undefined ? undefined : valueAt(row, field.key)
      const fromDefaults = valueAt(defaults, field.key)
      return [field.key, fromRow ?? fromDefaults ?? emptyValue(field)]
    }),
  )

  const finish = async (saved: T, values: Values) => {
    await save(() => children.save(resource.idOf(saved), values), words)
    draft.draft?.discard()
    const previous = row
    const undo =
      stage === FormStage.edit && previous !== undefined && id !== undefined
        ? { action: { label: labels.undo, onAction: () => void mutations.update(id, previous) } }
        : {}
    const fallback =
      stage === FormStage.create ? labels.created(resource.title(saved)) : labels.saved(resource.title(saved))
    toast.success(resource.successText(stage, saved) ?? fallback, undo)
    setFormKey((key) => key + 1)
    onSaved?.(saved)
  }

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
      id === undefined ? () => mutations.create(input) : () => mutations.update(id, input, { version: readVersion }),
      words,
      (error) => {
        if (conflictMode === ConflictMode.alert) {
          conflictValues.current = values
          staleSave.hold(error)
          return new FormServerError()
        }
        setConflict({ error, values })
        return new FormServerError(labels.errors[ErrorReason.editConflict])
      },
    )
    await finish(saved, values)
  }

  const conflictDialog =
    id === undefined || conflictMode !== ConflictMode.dialog ? null : (
      <ResourceConflictDialog
        resource={resource}
        id={id}
        conflict={conflict?.error}
        fields={shown}
        onResolved={(settled, saved) => {
          const values = conflict?.values ?? {}
          setConflict(undefined)
          if (saved) void finish(settled, values)
          else setFormKey((key) => key + 1)
        }}
        onDismiss={() => setConflict(undefined)}
      />
    )

  const draftLabel = labels.draft(title)
  const body = (
    <ResourceFormUploadsContext value={uploads}>
      {draft.draft ? <DraftControls draft={draft} label={draftLabel} /> : null}
      <ResourceFields
        fields={shown}
        context={{ row, values: resource.inputOf(defaultValues), disabled: allowed !== undefined }}
        grid={layout === FormLayout.grid}
      />
      {conflictMode === ConflictMode.alert ? (
        <ResourceConflictAlert resource={resource} conflict={staleSave} saveAnyway={saveAnyway} />
      ) : null}
    </ResourceFormUploadsContext>
  )
  const submitLabel = resource.submitLabel(stage) ?? labels.save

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

  const inline = mode !== ResourceFormMode.dialog && mode !== ResourceFormMode.drawer
  if (inline && refused === RefusedEdit.view && stage === FormStage.edit && allowed !== undefined && row !== undefined)
    return (
      <div data-slot="resource-form-read-only" className={cn("flex flex-col gap-group", className)}>
        <p className="text-body-sm text-muted-foreground">{allowed}</p>
        <ResourceRecord resource={resource} row={row} fields={keys} />
      </div>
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
          submitLabel={submitLabel}
          {...held}
          cancelLabel={labels.cancel}
          confirmDiscard={labels.unsavedChanges}
          discardLabel={labels.discard}
          keepEditingLabel={labels.keepEditing}
          onSubmit={submit}
          label={title}
        >
          {body}
        </FormDialog>
        {conflictDialog}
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
        submitLabel={submitLabel}
        {...held}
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
        {conflictDialog}
      </ResourceQuickCreate>
    )

  return (
    <ResourceQuickCreate>
      {form}
      {conflictDialog}
    </ResourceQuickCreate>
  )
}

export { RefusedEdit, ResourceForm, ResourceQuickCreate }
export type { ResourceFormProps }
