export type ThreadLabels = {
  /** The conversation's name. */
  title: string
  /** Its name beside a record: "Conversation on Order 1042". */
  of: (title: string) => string
  empty: string
  /** Reads older messages. */
  loadMore: string
  /** The composer's kinds, and the switch between them. */
  reply: string
  note: string
  kind: string
  /** Names the text field. */
  message: string
  replyPlaceholder: string
  notePlaceholder: string
  /** The submit button, per kind. */
  sendReply: string
  addNote: string
  /** Marks a note in the conversation. */
  internal: string
  /** A message with no author. */
  someone: string
  /** Why the session can't read the conversation, when its rule refused with no reason. */
  notAllowedRead: string
  /** Why the session can't post a kind, when its rule refused with no reason. */
  notAllowed: string
  /** Why a post can't run. */
  emptyMessage: string
  /** Why `loadMore` can't run. */
  noMore: string
}

export const threadLabelsEn: ThreadLabels = {
  title: "Conversation",
  of: (title) => `Conversation on ${title}`,
  empty: "No messages yet.",
  loadMore: "Show earlier messages",
  reply: "Reply",
  note: "Note",
  kind: "Message type",
  message: "Message",
  replyPlaceholder: "Write a reply…",
  notePlaceholder: "Write a note only your team sees…",
  sendReply: "Send reply",
  addNote: "Add note",
  internal: "Internal note",
  someone: "Someone",
  notAllowedRead: "You can't see this conversation",
  notAllowed: "You can't post this here",
  emptyMessage: "the message is empty",
  noMore: "there are no earlier messages",
}

export const threadLabelsEs: ThreadLabels = {
  title: "Conversación",
  of: (title) => `Conversación de ${title}`,
  empty: "Aún no hay mensajes.",
  loadMore: "Ver mensajes anteriores",
  reply: "Respuesta",
  note: "Nota",
  kind: "Tipo de mensaje",
  message: "Mensaje",
  replyPlaceholder: "Escribe una respuesta…",
  notePlaceholder: "Escribe una nota que solo ve tu equipo…",
  sendReply: "Enviar respuesta",
  addNote: "Añadir nota",
  internal: "Nota interna",
  someone: "Alguien",
  notAllowedRead: "No puedes ver esta conversación",
  notAllowed: "No puedes publicar esto aquí",
  emptyMessage: "el mensaje está vacío",
  noMore: "no hay mensajes anteriores",
}
