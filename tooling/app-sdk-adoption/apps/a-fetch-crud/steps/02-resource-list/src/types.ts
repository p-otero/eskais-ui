export type Priority = "low" | "high"

export type Ticket = { id: number; title: string; priority: Priority; resolved: boolean }

export const pageSize = 5
