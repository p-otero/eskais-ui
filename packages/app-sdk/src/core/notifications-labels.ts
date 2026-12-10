/** What the notification bell, its page and its preferences say; each inbox's own words go under `notifications.<id>`. */
export type NotificationsScreenLabels = {
  title: string
  /** The bell's name while it has some to show: "Notifications, 3 new". */
  bell: (count: number, locale?: string) => string
  /** A count past the badge's room: "99+". */
  overflow: (count: number, locale?: string) => string
  inbox: string
  archived: string
  empty: string
  archivedEmpty: string
  unread: string
  open: string
  markSeen: string
  markRead: string
  markUnread: string
  markAllRead: string
  archive: string
  unarchive: string
  snooze: string
  remove: string
  removeAll: string
  /** The delete confirmation's title: "Delete this notification?", "Delete 3 notifications?". */
  removeTitle: (count: number, locale?: string) => string
  /** "Delete everything in Archived?". */
  removeAllTitle: (box: string) => string
  /** What the delete confirmation warns, and what an agent shows a person before confirming. */
  removeWarning: string
  /** Why an act the backend lacks refuses: "archive isn't available: the backend doesn't support it". */
  unsupported: string
  laterToday: string
  tomorrow: string
  nextWeek: string
  /** The row menu's name: "More for Invoice 7 paid". */
  more: (title: string) => string
  mute: (kind: string) => string
  viewAll: string
  loadMore: string
  reconnecting: string
  noLink: string
  cantMute: string
  all: string
  kinds: string
  /** "3 selected". */
  selected: (count: number, locale?: string) => string
  preferences: {
    toasts: string
    muted: string
    notKinds: string
    notBoolean: string
  }
}

const count = (value: number, locale?: string) => new Intl.NumberFormat(locale).format(value)

export const notificationsLabelsEn: NotificationsScreenLabels = {
  title: "Notifications",
  bell: (value, locale) => `Notifications, ${count(value, locale)} new`,
  overflow: (value, locale) => `${count(value, locale)}+`,
  inbox: "Inbox",
  archived: "Archived",
  empty: "You're all caught up.",
  archivedEmpty: "Nothing archived.",
  unread: "Unread",
  open: "Open",
  markSeen: "Mark as seen",
  markRead: "Mark as read",
  markUnread: "Mark as unread",
  markAllRead: "Mark all as read",
  archive: "Archive",
  unarchive: "Move to inbox",
  snooze: "Snooze",
  remove: "Delete",
  removeAll: "Delete all",
  removeTitle: (value, locale) =>
    value === 1 ? "Delete this notification?" : `Delete ${count(value, locale)} notifications?`,
  removeAllTitle: (box) => `Delete everything in ${box}?`,
  removeWarning: "They're deleted for good, on every device.",
  unsupported: "the backend doesn't support it",
  laterToday: "Later today",
  tomorrow: "Tomorrow",
  nextWeek: "Next week",
  more: (title) => `More for ${title}`,
  mute: (kind) => `Mute ${kind}`,
  viewAll: "See all notifications",
  loadMore: "Load more",
  reconnecting: "Reconnecting…",
  noLink: "This notification doesn't lead anywhere.",
  cantMute: "This kind can't be muted here.",
  all: "All",
  kinds: "Kinds",
  selected: (value, locale) => `${count(value, locale)} selected`,
  preferences: {
    toasts: "Show a toast when one arrives",
    muted: "Muted",
    notKinds: "Choose kinds from the list.",
    notBoolean: "Choose on or off.",
  },
}

export const notificationsLabelsEs: NotificationsScreenLabels = {
  title: "Notificaciones",
  bell: (value, locale) => `Notificaciones, ${count(value, locale)} ${value === 1 ? "nueva" : "nuevas"}`,
  overflow: (value, locale) => `${count(value, locale)}+`,
  inbox: "Recibidas",
  archived: "Archivadas",
  empty: "Estás al día.",
  archivedEmpty: "No hay nada archivado.",
  unread: "Sin leer",
  open: "Abrir",
  markSeen: "Marcar como vista",
  markRead: "Marcar como leída",
  markUnread: "Marcar como no leída",
  markAllRead: "Marcar todas como leídas",
  archive: "Archivar",
  unarchive: "Mover a recibidas",
  snooze: "Posponer",
  remove: "Eliminar",
  removeAll: "Eliminar todas",
  removeTitle: (value, locale) =>
    value === 1 ? "¿Eliminar esta notificación?" : `¿Eliminar ${count(value, locale)} notificaciones?`,
  removeAllTitle: (box) => `¿Eliminar todo lo de ${box}?`,
  removeWarning: "Se eliminan para siempre, en todos tus dispositivos.",
  unsupported: "el servidor no lo admite",
  laterToday: "Más tarde",
  tomorrow: "Mañana",
  nextWeek: "La semana que viene",
  more: (title) => `Más opciones para ${title}`,
  mute: (kind) => `Silenciar ${kind}`,
  viewAll: "Ver todas las notificaciones",
  loadMore: "Cargar más",
  reconnecting: "Reconectando…",
  noLink: "Esta notificación no lleva a ninguna parte.",
  cantMute: "Este tipo no se puede silenciar aquí.",
  all: "Todas",
  kinds: "Tipos",
  selected: (value, locale) => `${count(value, locale)} ${value === 1 ? "seleccionada" : "seleccionadas"}`,
  preferences: {
    toasts: "Mostrar un aviso cuando llegue una",
    muted: "Silenciadas",
    notKinds: "Elige tipos de la lista.",
    notBoolean: "Elige sí o no.",
  },
}
