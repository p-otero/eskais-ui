"use client"

import { amountRelations, checkFields, fieldValueOf, formSchemaOf, valueAt } from "@eskais/app-sdk/blocks"
import { type EditConflict, seriesLabelsOf, uploadLabelsOf } from "@eskais/app-sdk"
import {
  ConflictMode,
  conflictText,
  DecisionKind,
  FieldKind,
  FormLayout,
  FormStage,
  ResourceAction,
  ResourceFormMode,
  type Decision,
  type FieldDef,
  type ResourceInputs,
  type Version,
  type EditableResource,
} from "@eskais/app-sdk"
import { type DraftOptions, type SeriesCreated } from "@eskais/app-sdk/features"
import { useDraft } from "@eskais/app-sdk/features/react"
import { useEditConflict, useLabels, useResource, useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { useMemo, useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Drawer, DrawerBackdrop, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer"
import { Form, FormActions, FormRootError, FormServerError } from "@/components/ui/form"
import { FormDialog } from "@/components/ui/form-dialog"
import { LoadingState } from "@/components/ui/loading-state"
import { EmptySize } from "@/components/ui/empty"
import {
  ResourceQuickCreateContext,
  type QuickCreateOpener,
  type QuickCreateRequest,
} from "@/components/ui/resource-combobox"
import { ResourceConflictDialog } from "@/components/ui/resource-conflict"
import { ResourceConflictAlert } from "@/components/ui/resource-conflict-alert"
import { ResourceFormUploadsContext, useResourceFormUploads } from "@/components/ui/resource-form-uploads"
import { ResourceFields } from "@/components/ui/resource-fields"
import { ResourceRecordMissing } from "@/components/ui/resource-own-screen"
import { ResourceRecord } from "@/components/ui/resource-record"
import { useSeriesCreate } from "@/components/ui/resource-recurrence"
import { permitted } from "@/components/ui/resource-kit"
import { toast } from "@/components/ui/toast"
import { useResourceChildren } from "@/components/ui/resource-form-children"
import { ResourceFormCurrencies, type CurrencyRecords } from "@/components/ui/resource-form-currencies"
import { DraftControls } from "@/components/ui/resource-form-draft"
import {
  changedValues,
  emptyValue,
  formFieldsSchema,
  passThrough,
  pickFields,
  sentValues,
  shownKeys,
  type Values,
} from "@/components/ui/resource-form-values"
import { fieldLabel, save, type ServerWords } from "@/components/ui/resource-form-save"
import { isRecord } from "@/lib/narrow"
import { cn } from "@/lib/utils"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

const RefusedEdit = { view: "view", form: "form" } as const
type RefusedEdit = (typeof RefusedEdit)[keyof typeof RefusedEdit]

type ResourceFormProps<T, Id, F, Create = Partial<T>> = {
  resource: EditableResource<T, Id, F> & ResourceInputs<Create, unknown>
  id?: Id
  /** Over the resource's own `defaults` in a create: a partial row, or the resource's create body: an order's lines as its service takes them. */
  defaults?: Partial<T> | Partial<Create>
  /** `inline` (default), `dialog` or `drawer`; `page` is `inline` on a page of its own. */
  mode?: ResourceFormMode
  trigger?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  fields?: readonly (string | FieldDef)[]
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
  const [open] = useState(() =>
    quickCreateOpener((render) => {
      setRequest(render ? { render } : null)
    }),
  )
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
  defaults: given,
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
  const { labels, resource, locale, session, errors, localeCode } = useResourceLayer(resourceProp)
  const uploadLabels = useLabels(uploadLabelsOf)
  const seriesLabels = useLabels(seriesLabelsOf, resourceProp)
  const stage = id === undefined ? FormStage.create : FormStage.edit
  const currencyPaths = useMemo(() => amountRelations(resource).flatMap(({ reads }) => reads), [resource])
  const record = useResource(resource, id, { paths: currencyPaths })
  const [related, setRelated] = useState<CurrencyRecords>()
  const defaults = stage === FormStage.create ? { ...resource.options.defaults, ...given } : given
  const rows: EditableResource<T, Id, F> = resource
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
  const { uploads, held, tracker } = useResourceFormUploads(id, uploadLabels.busy, {
    discardOnClose: draftOption === false,
    resource,
  })
  const [conflict, setConflict] = useState<{ error: EditConflict<T>; values: Values }>()
  const [readFor, setReadFor] = useState<{ formKey: number; version: Version | undefined; values: Values }>()
  const row = record.row
  const one = resource.label(1)
  const shown = permitted(pickFields(resource.formFields(stage), chosen, locale), session)
  const keys = shown.map((field) => field.key)
  const series = stage === FormStage.create ? shown.find((field) => field.kind === FieldKind.recurrence) : undefined
  const children = useResourceChildren(shown, id)
  const seriesCreate = useSeriesCreate(series)
  const base = { ...(isRecord(defaults) ? defaults : {}), ...(isRecord(row) ? row : {}), ...related }
  const schema = formFieldsSchema(
    formSchemaOf(resource, stage, keys, { fields: shown, record: base, session }) ?? passThrough,
    shown,
  )
  const words: ServerWords = {
    failed: labels.failed,
    code: (failure) => errors.codeText(failure.code, locale),
    fields: (failure) =>
      errors.fieldTexts(failure, locale, (path) => fieldLabel(shown, path), { resource: resource.key }),
  }
  const conflictMode = conflictProp ?? resource.options.concurrency?.mode ?? ConflictMode.dialog
  const conflictValues = useRef<{ values: Values; sent: readonly string[] }>({ values: {}, sent: [] })
  const staleSave = useEditConflict(rows, id, {
    onReload: () => {
      setFormKey((key) => key + 1)
    },
    onSaved: (saved) => void finish(saved, conflictValues.current.values, conflictValues.current.sent),
  })
  const title =
    stage === FormStage.create
      ? (resource.createLabel ?? labels.create(one))
      : labels.editRecord(row === undefined ? one : resource.title(row))
  const allowed = decisionReason(
    resource.check(stage === FormStage.create ? ResourceAction.create : ResourceAction.update, row, {
      session,
      notAllowed: labels.notAllowed,
    }),
  )
  const defaultValues: Values = Object.fromEntries(
    shown.map((field) => {
      if (children.keys.includes(field.key)) return [field.key, children.previous[field.key] ?? []]
      const fromRow = row === undefined ? undefined : fieldValueOf(field, row)
      const fromDefaults = valueAt(defaults, field.key)
      return [field.key, fromRow ?? fromDefaults ?? emptyValue(field)]
    }),
  )
  if (row !== undefined && readFor?.formKey !== formKey)
    setReadFor({ formKey, version: record.version, values: defaultValues })
  const read = readFor?.formKey === formKey ? readFor : { version: record.version, values: defaultValues }
  const replaces = resource.service.capabilities.replaces === true

  const finish = async (saved: T, values: Values, sent: readonly string[] = []) => {
    tracker.commit()
    await save(() => children.save(resource.idOf(saved), values, base), words)
    draft.draft?.discard()
    const reverted = Object.fromEntries(sent.map((key) => [key, read.values[key]]))
    const undo =
      stage === FormStage.edit && id !== undefined && sent.length > 0
        ? {
            action: {
              label: labels.undo,
              onAction: () =>
                void mutations.update(id, resource.inputOf(reverted), { version: resource.versionOf(saved) }),
            },
          }
        : {}
    const fallback =
      stage === FormStage.create ? labels.created(resource.title(saved)) : labels.saved(resource.title(saved))
    toast.success(resource.successText(stage, saved) ?? fallback, undo)
    setFormKey((key) => key + 1)
    onSaved?.(saved)
  }

  const finishSeries = (created: SeriesCreated<T>) => {
    tracker.commit()
    draft.draft?.discard()
    toast.success(seriesLabels.created(created.items.length, created.skipped.length, localeCode))
    setFormKey((key) => key + 1)
    const first = created.items[0]
    if (first !== undefined) onSaved?.(first)
  }

  const submit = async (values: Values, helpers: { form: { getValues: () => Values } }) => {
    const skip = seriesCreate.takeSkip()
    const checked = checkFields(shown, { ...helpers.form.getValues(), ...values }, locale, { row, session })
    if (Object.keys(checked).length > 0) throw new FormServerError("", checked)
    const unshown = Object.fromEntries(
      Object.entries(isRecord(defaults) ? defaults : {}).filter(([key]) => !keys.includes(key)),
    )
    await children.check(values, base)
    const own = sentValues(values, shown, children.keys)
    const body = stage === FormStage.create ? { ...unshown, ...own } : replaces ? own : changedValues(own, read.values)
    const input = resource.inputOf(seriesCreate.body(body, skip))
    const saved = await save(
      id === undefined ? () => mutations.create(input) : () => mutations.update(id, input, { version: read.version }),
      words,
      (error) => {
        if (conflictMode === ConflictMode.alert) {
          conflictValues.current = { values, sent: Object.keys(body) }
          staleSave.hold(error)
          return new FormServerError()
        }
        setConflict({ error, values })
        return new FormServerError(conflictText(resource, error, { errors, locale, labels }))
      },
      seriesCreate.failed,
    )
    const created = seriesCreate.created(saved)
    if (created) finishSeries(created)
    else await finish(saved, values, Object.keys(body))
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
          if (saved) void finish(settled, values, Object.keys(conflict?.error.mine ?? {}))
          else setFormKey((key) => key + 1)
        }}
        onDismiss={() => {
          setConflict(undefined)
        }}
      />
    )

  const body = (
    <ResourceFormUploadsContext value={uploads}>
      {draft.draft ? <DraftControls draft={draft} label={labels.draft(title)} /> : null}
      <ResourceFormCurrencies resource={resource} record={base} records={related} onRead={setRelated}>
        <ResourceFields
          fields={shown}
          context={{ row, record: base, related, disabled: allowed !== undefined, schema }}
          grid={layout === FormLayout.grid}
        />
      </ResourceFormCurrencies>
      {seriesCreate.alert}
      {conflictMode === ConflictMode.alert ? (
        <ResourceConflictAlert resource={resource} conflict={staleSave} saveAnyway={saveAnyway} />
      ) : null}
    </ResourceFormUploadsContext>
  )
  const submitLabel = resource.submitLabel(stage) ?? (id === undefined ? labels.createRecord(one) : labels.saveChanges)

  if (id !== undefined && (record.isLoading || children.loading)) return <LoadingState label={labels.loading} />
  if (id !== undefined && record.error)
    return (
      <ResourceRecordMissing resource={resource} error={record.error} onRetry={record.refetch} size={EmptySize.panel} />
    )

  const inline = mode !== ResourceFormMode.dialog && mode !== ResourceFormMode.drawer
  if (inline && refused === RefusedEdit.view && stage === FormStage.edit && allowed !== undefined && row !== undefined)
    return (
      <div data-slot="resource-form-read-only" className={cn("flex flex-col gap-group", className)}>
        <p className="text-body-sm text-muted-foreground">{allowed}</p>
        <ResourceRecord resource={resource} row={row} fields={shownKeys(shown, row, session)} />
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
          labels={{
            submit: submitLabel,
            cancel: labels.cancel,
            discard: labels.discard,
            keepEditing: labels.keepEditing,
          }}
          {...held}
          confirmDiscard={labels.unsavedChanges}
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
        labels={{ submit: submitLabel }}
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
