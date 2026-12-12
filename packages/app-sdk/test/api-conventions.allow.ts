/**
 * Members that break a convention on purpose or until their pass lands, as `Type.member: rule`. The guard fails on an
 * entry that no longer breaks it, so this list only shrinks.
 */
export const allowedViolations: Readonly<Record<string, string>> = {
  "Assignee.filterFor: context": "the session is the subject: whose rows are mine",
  "Assignee.isMine: context": "the session is the subject: whose rows are mine",
  "Assignee.meOf: context": "the session is the subject: whose rows are mine",
  "Assignee.resolve: context": "the session is the subject: whose rows are mine",
  "Import.check: check": "a validation pass that resolves with the preview, not a refusal",
  "useShowLocale(): locale": "registers the app's language: the locale is what it shows, not an override",
  "useSessionReset(): context": "internal to the DataLayer; leaves the public entry in the next major",
  "useSessionRevision(): context": "internal to the DataLayer; leaves the public entry in the next major",
  "Assignee.fieldOptions: locale": "locale pass: in(locale)",
  "Assignee.filterOptions: locale": "locale pass: in(locale)",
  "Assignee.text: locale": "locale pass: in(locale)",
  "Command.confirm: locale": "locale pass: in(locale)",
  "Command.group: locale": "locale pass: in(locale)",
  "Command.label: locale": "locale pass: in(locale)",
  "Consent.title: locale": "locale pass: in(locale)",
  "Errors.codeText: locale": "locale pass: in(locale)",
  "Errors.fieldText: locale": "locale pass: in(locale)",
  "Errors.fieldTexts: locale": "locale pass: in(locale)",
  "Errors.text: locale": "locale pass: in(locale)",
  "Import.fields: locale": "locale pass: in(locale)",
  "Import.match: locale": "locale pass: in(locale)",
  "Job.label: locale": "locale pass: in(locale)",
  "Nav.documentTitle: locale": "locale pass: in(locale)",
  "Permissions.for: locale": "locale pass: in(locale)",
  "usePermissionSession(): locale": "locale pass: in(locale)",
  "DialogQueue.attach: lifecycle": "a host token, not a context",
  "Approval.key: identity": "the call's fingerprint, so a repeated call finds its approval",
  "Assignee.key: identity": "the row's field that holds the user, not the definition's name",
  "Draft.key: identity": "the storage key the draft is saved under",
  "JobRun.key: identity": "the run's key in this tab; `id` is the one the server gave it",
  "MessageRef.key: identity": "a catalog key",
  "NewRowsCount.key: identity": "the count's name in the query cache, beside the list's page",
  "PageSourceLike.key: identity": "the query key of a source's pages",
  "ResolvedField.key: identity": "the field's path in the row",
  "ResolvedRelation.key: identity": "the id field or foreign key the relation reads",
  "ResolvedScope.key: identity": "the field that holds the parent's id",
  "ResourceParent.key: identity": "the field that holds the parent's id",
  "Resource.key: identity": "names catalogs, query keys and URLs",
  "SearchHit.key: identity": "the hit's key in the palette, resource and id together",
  "Values.definition: options": "`options(choice)` is already the method that lists the values as options",
}

/** Refusals that still reject as a forbidden `ServiceFailure`, by source file. */
export const allowedForbiddenFailures: Readonly<Record<string, string>> = {
  "react/hooks/use-resource.ts":
    "restore on a resource without soft delete; moves to the tagged refusal in the acts pass",
}

/**
 * `throw new Error`, `TypeError`, `RangeError` or `SyntaxError` per source file: misuse and misconfiguration only. A
 * new one is either misuse (raise the count) or a refusal, which throws `unavailableError`/`refusedError` instead.
 */
export const misuseThrows: Readonly<Record<string, number>> = {
  "action/action.ts": 1,
  "appearance/appearance.ts": 2,
  "approval/rest-approvals.ts": 1,
  "async/lease.ts": 1,
  "board/board.ts": 1,
  "audit/audit.ts": 1,
  "cli/routes.ts": 2,
  "core/assume.ts": 1,
  "dialogs/dialogs.ts": 1,
  "export/define-export.ts": 1,
  "i18n/fmt.ts": 1,
  "i18n/format.ts": 1,
  "i18n/plain-date.ts": 1,
  "metric/dashboard.ts": 2,
  "metric/metric.ts": 1,
  "navigation/define-shortcuts.ts": 1,
  "navigation/nav.ts": 1,
  "navigation/url-state.ts": 2,
  "next/screen-hydration.tsx": 1,
  "notifications/notification-preferences.ts": 1,
  "openapi/builder.ts": 1,
  "react/data-layer.tsx": 1,
  "react/hooks/use-governance.ts": 1,
  "react/hooks/use-resource.ts": 3,
  "react/hooks/use-url-state.ts": 1,
  "react/locale.tsx": 2,
  "resource/relations.ts": 1,
  "resource/resource.ts": 1,
  "services/rng.ts": 1,
  "settings/settings.ts": 1,
  "testing/page-agent.ts": 5,
  "upload/chunked.ts": 2,
  "upload/upload.ts": 1,
}
