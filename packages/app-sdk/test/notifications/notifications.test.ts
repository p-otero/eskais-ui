import { runGoverned } from "../../src/action/governed.ts"
import { describe, expect, test, vi } from "vitest"

import en from "../../locales/en.json"
import es from "../../locales/es.json"
import {
  createSession,
  defineLocale,
  defineNav,
  FieldKind,
  memoryRouter,
  navItem,
  TargetKind,
  ActionRefusedError,
} from "../../src/index.ts"
import { checkAction, schemaFields, SnoozePreset } from "../../src/entry/blocks.ts"
import {
  defineNotificationPreferences,
  defineNotifications,
  memoryNotifications,
  NotificationAct,
  type Notification,
} from "../../src/entry/live.ts"
import { memoryPreferences } from "../../src/entry/settings.ts"
import { NotificationCount } from "../../src/notifications/notification-types.ts"
import { snoozeUntil } from "../../src/notifications/snooze.ts"
import { isFunction } from "../../src/core/guards.ts"
import { backoffice } from "../fixtures.ts"
import { allowed, denied } from "../decisions.ts"

const NotificationKind = { invoicePaid: "invoicePaid", mention: "mention", digest: "digest" } as const
type NotificationKind = (typeof NotificationKind)[keyof typeof NotificationKind]

const at = (minute: number) => new Date(Date.UTC(2026, 11, 10, 9, minute)).toISOString()

function rows(): Notification<NotificationKind>[] {
  return [
    {
      id: "n1",
      kind: NotificationKind.invoicePaid,
      at: at(1),
      values: { invoice: "F-7" },
      link: { resource: "customers", id: 3 },
    },
    { id: "n2", kind: NotificationKind.mention, at: at(2), actor: { id: "u2", name: "Lucía" }, seenAt: at(3) },
    { id: "n3", kind: NotificationKind.digest, at: at(3), title: "Weekly digest", readAt: at(4), seenAt: at(4) },
  ]
}

const Permission = { customersRead: "customers.read" } as const
const sales = createSession({ user: { name: "Lucía" }, permissions: [Permission.customersRead] })

const kinds = {
  [NotificationKind.invoicePaid]: { tone: "success" },
  [NotificationKind.mention]: { link: () => "/inbox/mentions" },
  [NotificationKind.digest]: { toast: false },
}

function setup(options: { preferences?: ReturnType<typeof preferencesFor> } = {}) {
  const backend = memoryNotifications<NotificationKind>({ rows: rows() })
  const { customers } = backoffice({
    count: 5,
    can: { get: ({ has }) => has(Permission.customersRead) || { allowed: false, reason: "Solo ventas." } },
  })
  const router = memoryRouter("/")
  const session = createSession({ user: { name: "Ana" } })
  const nav = defineNav({ router, items: [navItem(customers)] })
  const notifications = defineNotifications({
    id: "inbox",
    kinds,
    backend,
    nav,
    ...(options.preferences ? { preferences: options.preferences } : {}),
  })
  return { backend, notifications, nav, router, session, sales, customers }
}

function preferencesFor() {
  return defineNotificationPreferences({
    id: "notifications",
    kinds,
    channels: ["email"],
    storage: memoryPreferences(),
  })
}

const call = { signal: new AbortController().signal }

const valuesOfAct = () => Object.values(NotificationAct)

const words = {
  notifications: {
    inbox: {
      kinds: {
        invoicePaid: { label: "Facturas pagadas", title: "Factura {invoice} pagada", body: "Ya está cobrada." },
        mention: { label: "Menciones", title: "{actor} te ha mencionado" },
      },
    },
  },
}

describe("defineNotifications", () => {
  test("words each kind from the catalog with its values and actor, else the server's title", () => {
    const { notifications } = setup()
    const [paid, mention, digest] = rows()
    const spanish = notifications.in(defineLocale("es", { base: es, messages: words }))
    expect(spanish.title(paid!)).toBe("Factura F-7 pagada")
    expect(spanish.body(paid!)).toBe("Ya está cobrada.")
    expect(spanish.title(mention!)).toBe("Lucía te ha mencionado")
    expect(spanish.title(digest!)).toBe("Weekly digest")
    expect(spanish.kindLabel(NotificationKind.mention)).toBe("Menciones")
    expect(spanish.label).toBe("Notificaciones")
    const english = notifications.in(defineLocale("en", { base: en }))
    expect(english.title(paid!)).toBe("invoicePaid")
    expect(english.label).toBe("Notifications")
    expect(english.actions.markAllRead.label).toBe("Mark all as read")
    expect(spanish.actions.markAllRead.in(defineLocale("es", { base: es })).label).toBe("Marcar todas como leídas")
  })

  test("counts unseen apart from unread: seeing leaves them unread, reading takes them out of both", async () => {
    const { notifications, backend } = setup()
    expect(await notifications.counts()).toEqual({ unseen: 1, unread: 2 })
    await runGoverned(notifications.actions.markSeen, { kind: TargetKind.none }, { until: at(2) })
    expect(await notifications.counts()).toEqual({ unseen: 0, unread: 2 })
    const paid = backend.rows().find((row) => row.id === "n1")
    await runGoverned(notifications.actions.markRead, { kind: TargetKind.row, row: paid! }, undefined)
    expect(await notifications.counts()).toEqual({ unseen: 0, unread: 1 })
  })

  test("marking all read stops at `until`, so one that arrived later stays unread", async () => {
    const { notifications, backend } = setup()
    backend.push({ id: "n4", kind: NotificationKind.mention, at: at(9) })
    await runGoverned(notifications.actions.markAllRead, { kind: TargetKind.none }, { until: at(3) })
    const unread = backend.rows().filter((row) => notifications.isUnread(row))
    expect(unread.map((row) => row.id)).toEqual(["n4"])
  })

  test("archived and snoozed ones leave the inbox; unarchive brings one back", async () => {
    const { notifications, backend } = setup()
    const [paid, mention] = rows()
    await runGoverned(notifications.actions.archive, { kind: TargetKind.row, row: paid! }, undefined)
    await runGoverned(
      notifications.actions.snooze,
      { kind: TargetKind.row, row: mention! },
      { until: new Date(Date.now() + 3_600_000).toISOString() },
    )
    const inbox = await backend.service.list(
      { filter: { archived: false }, sort: [], size: 10, position: { page: 1 } },
      call,
    )
    expect(inbox.items.map((row) => row.id)).toEqual(["n3"])
    const archived = await backend.service.list(
      { filter: { archived: true }, sort: [], size: 10, position: { page: 1 } },
      call,
    )
    expect(archived.items.map((row) => row.id)).toEqual(["n1"])
    await runGoverned(notifications.actions.unarchive, { kind: TargetKind.row, row: paid! }, undefined)
    expect(await notifications.counts()).toEqual({ unseen: 1, unread: 1 })
  })

  test("each row action shows its change at once through `optimistic`", () => {
    const { notifications } = setup()
    const [paid] = rows()
    const read = notifications.actions.markRead.options.optimistic?.(paid!, undefined)
    expect(notifications.isUnread(read!)).toBe(false)
    expect(notifications.isUnseen(read!)).toBe(false)
    const unread = notifications.actions.markUnread.options.optimistic?.(read!, undefined)
    expect(notifications.isUnread(unread!)).toBe(true)
    const archived = notifications.actions.archive.options.optimistic?.(paid!, undefined)
    expect(notifications.inInbox(archived!)).toBe(false)
    const until = snoozeUntil(SnoozePreset.tomorrow)
    const snoozed = notifications.actions.snooze.options.optimistic?.(paid!, { until })
    expect(notifications.isSnoozed(snoozed!)).toBe(true)
    expect(notifications.actions.markRead.options.can).toBeUndefined()
  })

  test("leads to the kind's link or the linked record, and checks it with the nav and the session", async () => {
    const { notifications, session, router, customers } = setup()
    const [paid, mention, digest] = rows()
    expect(notifications.pathOf(paid!)).toBe(customers.paths.detail(3))
    expect(notifications.pathOf(mention!)).toBe("/inbox/mentions")
    expect(notifications.pathOf(digest!)).toBeUndefined()
    expect(notifications.targetOf(paid!)?.resource).toBe(customers)
    expect(notifications.checkOpen(paid!, { session })).toEqual(denied("Solo ventas."))
    expect(notifications.checkOpen(paid!, { session: sales })).toEqual(allowed)
    expect(notifications.checkOpen(digest!)).toEqual(denied("This notification doesn't lead anywhere."))
    await expect(notifications.open(paid!, { session })).rejects.toBeInstanceOf(ActionRefusedError)
    await expect(notifications.open(paid!, { session })).rejects.toThrow("[unavailable:open]")
    expect(await notifications.open(paid!, { router, session: sales })).toBe("/customers/3")
    expect(router.location().pathname).toBe("/customers/3")
  })

  test("a nav badge counts the unread inbox by default, the unseen one when asked", () => {
    const { notifications } = setup()
    expect(notifications.badge().filter).toEqual({ archived: false, read: false })
    expect(notifications.badge({ count: NotificationCount.unseen }).filter).toEqual({ archived: false, unseen: true })
    expect(notifications.badge().refresh).toBe(60_000)
  })

  test("muted kinds, kinds without toasts and toasts off show no toast", async () => {
    const preferences = preferencesFor()
    const { notifications } = setup({ preferences })
    const [paid, mention, digest] = rows()
    expect(notifications.shouldToast(paid!)).toBe(true)
    expect(notifications.shouldToast(digest!)).toBe(false)
    expect(await preferences.set({ muted: [NotificationKind.mention] })).toEqual(allowed)
    expect(notifications.isMuted(NotificationKind.mention)).toBe(true)
    expect(notifications.shouldToast(mention!)).toBe(false)
    expect(await preferences.set({ toasts: false })).toEqual(allowed)
    expect(notifications.shouldToast(paid!)).toBe(false)
  })

  test("mutes a kind it defines in its preferences, and refuses without them", async () => {
    const preferences = preferencesFor()
    const { notifications } = setup({ preferences })
    expect(notifications.checkMute("nope")).toEqual(denied())
    expect(await notifications.mute(NotificationKind.digest)).toBe(true)
    expect(await notifications.mute(NotificationKind.digest)).toBe(true)
    expect(preferences.getSnapshot().values.muted).toEqual([NotificationKind.digest])
    await expect(notifications.mute("nope")).rejects.toThrow("[unavailable:mute]")
    const bare = setup().notifications.in(defineLocale("es", { base: es }))
    expect(bare.checkMute(NotificationKind.digest)).toEqual(denied("Este tipo no se puede silenciar aquí."))
  })

  test("tells the other tabs while attached, on its own channel", () => {
    const posted: unknown[] = []
    const listeners = new Set<(message: unknown) => void>()
    const channel = {
      post: (message: unknown) => posted.push(message),
      onMessage(listener: (message: unknown) => void) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      close: vi.fn(),
    }
    const notifications = defineNotifications({ id: "inbox", kinds, backend: memoryNotifications(), channel })
    const heard = vi.fn()
    notifications.onSync(heard)
    notifications.announce({ type: "changed" })
    expect(posted).toEqual([])
    const detach = notifications.attach()
    notifications.announce({ type: "arrived", ids: ["n1"] })
    expect(posted).toEqual([{ notifications: "inbox", type: "arrived", ids: ["n1"] }])
    for (const listener of listeners) listener({ notifications: "other", type: "changed" })
    for (const listener of listeners) listener({ notifications: "inbox", type: "changed" })
    expect(heard).toHaveBeenCalledTimes(1)
    detach()
    expect(listeners.size).toBe(0)
  })
})

const partial = () =>
  defineNotifications({
    id: "inbox",
    kinds,
    backend: memoryNotifications<NotificationKind>({ rows: rows(), supports: [NotificationAct.archive] }),
  })

describe("a backend with fewer acts", () => {
  test("says which acts it has, and each one it lacks refuses with why, from code and from an agent", async () => {
    const notifications = partial()
    const [paid] = rows()
    expect(valuesOfAct().filter((act) => notifications.supports(act))).toEqual([
      NotificationAct.markRead,
      NotificationAct.markAllRead,
      NotificationAct.archive,
    ])
    expect(notifications.checkAct(NotificationAct.snooze)).toEqual(denied("the backend doesn't support it"))
    expect(notifications.in(defineLocale("es", { base: es })).checkAct(NotificationAct.remove)).toEqual(
      denied("el servidor no lo admite"),
    )
    await expect(
      runGoverned(notifications.actions.unarchive, { kind: TargetKind.row, row: paid! }, undefined),
    ).rejects.toThrow("inbox.unarchive was refused: the backend doesn't support it. [refused:inbox.unarchive]")
    const session = createSession({ user: { name: "Ana" } })
    expect(checkAction(notifications.actions.snooze, { kind: TargetKind.row, row: paid! }, { session })).toEqual(
      denied("the backend doesn't support it"),
    )
    expect(checkAction(notifications.actions.archive, { kind: TargetKind.row, row: paid! }, { session })).toEqual(
      allowed,
    )
  })

  test("without markSeen, unseen is unread: the counts, the badge's filter and each row", async () => {
    const notifications = partial()
    const [, mention] = rows()
    expect(await notifications.counts()).toEqual({ unseen: 2, unread: 2 })
    expect(notifications.countFilter(NotificationCount.unseen)).toEqual({ archived: false, read: false })
    expect(notifications.isUnseen(mention!)).toBe(true)
    expect(setup().notifications.isUnseen(mention!)).toBe(false)
  })

  test("remove asks a person first: it is destructive, with a confirmation worded for the count", () => {
    const { notifications } = setup()
    const [paid, mention] = rows()
    expect(notifications.actions.remove.destructive).toBe(true)
    const confirm = notifications.actions.remove.confirmFor({ kind: TargetKind.rows, rows: [paid!, mention!] })
    expect(confirm?.title).toBe("Delete 2 notifications?")
  })
})

describe("open through the definition", () => {
  test("checks and reads first, then hands the router, the nav and the path to the definition's open", async () => {
    const backend = memoryNotifications<NotificationKind>({ rows: rows() })
    const { customers } = backoffice({ count: 5 })
    const router = memoryRouter("/")
    const nav = defineNav({ router, items: [navItem(customers)] })
    const opened = vi.fn((_row: Notification<NotificationKind>, context: { path: string }) => {
      router.navigate(`${context.path}?status=open`)
    })
    const notifications = defineNotifications({ id: "inbox", kinds, backend, nav, open: opened })
    const [paid, , digest] = rows()
    expect(await notifications.open(paid!)).toBe("/customers/3")
    expect(opened).toHaveBeenCalledWith(paid, { router, nav, path: "/customers/3" })
    expect(router.location().search).toContain("status=open")
    expect(backend.rows().find((row) => row.id === "n1")?.readAt).toBeTruthy()
    await expect(notifications.open(digest!)).rejects.toThrow("[unavailable:open]")
    expect(opened).toHaveBeenCalledTimes(1)
  })
})

describe("defineNotificationPreferences", () => {
  test("channels make a matrix of kinds by channel, read back as lists to decide each arrival", async () => {
    const preferences = defineNotificationPreferences({
      id: "alerts",
      kinds,
      channels: ["native", "sound"],
      storage: memoryPreferences(),
    })
    expect(preferences.getSnapshot().values).toEqual({
      toasts: true,
      muted: [],
      native: [NotificationKind.invoicePaid, NotificationKind.mention, NotificationKind.digest],
      sound: [NotificationKind.invoicePaid, NotificationKind.mention, NotificationKind.digest],
    })
    expect(await preferences.set({ sound: [NotificationKind.mention] })).toEqual(allowed)
    const values = preferences.getSnapshot().values
    const delivery = (kind: NotificationKind) => ({
      native: values.native.includes(kind),
      sound: values.sound.includes(kind),
    })
    expect(delivery(NotificationKind.mention)).toEqual({ native: true, sound: true })
    expect(delivery(NotificationKind.digest)).toEqual({ native: true, sound: false })
    expect(schemaFields(preferences.options.schema).map((field) => field.key)).toEqual([
      "toasts",
      "muted",
      "native",
      "sound",
    ])
  })

  test("is a defineSettings: toasts, muted kinds and the kinds of each channel, all of them by default", async () => {
    const preferences = preferencesFor()
    expect(preferences.getSnapshot().values).toEqual({
      toasts: true,
      muted: [],
      email: [NotificationKind.invoicePaid, NotificationKind.mention, NotificationKind.digest],
    })
    expect(await preferences.apply({ muted: ["nope"] })).toEqual(denied())
    expect(await preferences.set({ email: [NotificationKind.digest] })).toEqual(allowed)
    expect(preferences.getSnapshot().values.email).toEqual([NotificationKind.digest])
  })

  test("describes itself for NavSettings: a switch and a choice of kinds per list", () => {
    const fields = schemaFields(preferencesFor().options.schema)
    expect(fields.map((field) => [field.key, field.kind, field.multiple])).toEqual([
      ["toasts", FieldKind.switch, false],
      ["muted", FieldKind.checkbox, true],
      ["email", FieldKind.checkbox, true],
    ])
    const options = fields[1]?.options
    expect(isFunction(options) ? undefined : options?.map((option) => option.value)).toEqual([
      "invoicePaid",
      "mention",
      "digest",
    ])
  })

  test("refuses a channel named like one of its own fields", () => {
    expect(() =>
      defineNotificationPreferences({ id: "x", kinds: ["a"], channels: ["muted"], storage: memoryPreferences() }),
    ).toThrow(TypeError)
  })

  test("snooze presets land later today, tomorrow at 8:00 and next Monday at 8:00", () => {
    const wednesday = new Date(2026, 11, 9, 15, 30).getTime()
    expect(Date.parse(snoozeUntil(SnoozePreset.laterToday, wednesday)) - wednesday).toBe(3 * 3_600_000)
    const tomorrow = new Date(snoozeUntil(SnoozePreset.tomorrow, wednesday))
    expect([tomorrow.getDate(), tomorrow.getHours()]).toEqual([10, 8])
    const monday = new Date(snoozeUntil(SnoozePreset.nextWeek, wednesday))
    expect([monday.getDay(), monday.getDate(), monday.getHours()]).toEqual([1, 14, 8])
  })
})
