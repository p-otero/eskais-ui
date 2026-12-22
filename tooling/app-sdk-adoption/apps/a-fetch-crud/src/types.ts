export type Priority = "low" | "high"

export type Ticket = { id: number; title: string; priority: Priority; resolved: boolean }

export type TicketStatus = "open" | "resolved"

export type TicketFilters = { status?: TicketStatus; q?: string; page: number }

export type TicketPage = { items: Ticket[]; total: number }

export const pageSize = 5
