import { JsonType } from "../core/constants.ts"
import { answer, json, listOf, queryParam, ref, text } from "./builder.ts"
import { otherAnswers, tenantParams, type DocumentContext } from "./resource-paths.ts"
import { flag, integer, object, pageOf } from "./store-schemas.ts"

const ids = ref("NotificationIds")
const until = ref("NotificationUntil")

const writes = [
  { act: "read", summary: "Marks as read", schema: { anyOf: [ids, until] } },
  { act: "seen", summary: "Marks as seen", schema: until },
  { act: "unread", summary: "Marks as unread", schema: ids },
  { act: "archive", summary: "Archives", schema: ids },
  { act: "unarchive", summary: "Takes out of the archive", schema: ids },
  { act: "snooze", summary: "Hides until a time", schema: { allOf: [ids, until] } },
]

export function notificationPaths(context: DocumentContext, base: string) {
  const tags = ["notifications"]
  const { builder } = context
  const other = otherAnswers(context)
  // Spec: an inbox follows the person across tenants unless the app's `restNotifications` sends one.
  const tenant = tenantParams(context.source.tenant?.send).map((param) => ({
    ...param,
    required: false,
    description: "Only this tenant's, for an inbox kept per tenant.",
  }))
  builder.add(base, "get", {
    operationId: "notifications_list",
    summary: "The signed-in person's notifications",
    tags,
    parameters: [
      ...tenant,
      queryParam("archived", flag, "The archive instead of the inbox."),
      queryParam("read", flag),
      queryParam("unseen", flag),
      queryParam("kind", listOf(text)),
      queryParam("sort", listOf(text), "`at,desc`."),
      queryParam("cursor", text, "The last page's `nextCursor`."),
      queryParam("page", integer, "Instead of a cursor, from 0: what `springNotifications` sends."),
      queryParam("size", { ...integer, minimum: 1 }),
    ],
    responses: { "200": answer("Newest first.", pageOf(ref("Notification"))), ...other },
  })
  builder.add(base, "delete", {
    operationId: "notifications_delete",
    summary: "Deletes notifications, when the backend offers it",
    tags,
    parameters: tenant,
    requestBody: {
      required: true,
      content: json({ anyOf: [ids, { allOf: [until, object({ archived: flag })] }] }),
    },
    responses: { "204": answer("Deleted."), ...other },
  })
  builder.add(`${base}/{id}`, "get", {
    operationId: "notifications_get",
    summary: "One notification",
    tags,
    parameters: tenant,
    responses: { "200": answer("The notification.", ref("Notification")), ...other },
  })
  const counts = object({ unseen: integer, unread: integer }, ["unseen", "unread"])
  builder.add(`${base}/count`, "get", {
    operationId: "notifications_count",
    summary: "How many are unseen and unread",
    tags,
    parameters: tenant,
    responses: { "200": answer("The badge's counts.", counts), ...other },
  })
  for (const { act, summary, schema } of writes)
    builder.add(`${base}/${act}`, "post", {
      operationId: `notifications_${act}`,
      summary,
      tags,
      parameters: tenant,
      requestBody: { required: true, content: json(schema) },
      responses: { "204": answer(summary), ...other },
    })
  builder.add(`${base}/stream`, "get", {
    operationId: "notifications_stream",
    summary: "New notifications as they arrive",
    description:
      "Server-sent events: `notification` with a Notification as its data, and `changed` when the list should be read again.",
    tags,
    parameters: tenant,
    responses: {
      "200": {
        description: "The stream.",
        content: { "text/event-stream": { schema: { type: JsonType.string } } },
      },
      ...other,
    },
  })
}
