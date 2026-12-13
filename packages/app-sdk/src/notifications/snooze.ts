import { SnoozePreset } from "./notification-types.ts"

const hour = 3_600_000
const morning = 8

function atMorning(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  next.setHours(morning, 0, 0, 0)
  return next
}

/**
 * When a snooze ends, as ISO text: `laterToday` three hours from `now`, `tomorrow` at 8:00, `nextWeek` next Monday at
 * 8:00, in the time zone the browser (or the server) runs in.
 */
export function snoozeUntil(preset: SnoozePreset, now: number = Date.now()): string {
  const date = new Date(now)
  if (preset === SnoozePreset.laterToday) return new Date(now + 3 * hour).toISOString()
  if (preset === SnoozePreset.tomorrow) return atMorning(date, 1).toISOString()
  const toMonday = (8 - date.getDay()) % 7 || 7
  return atMorning(date, toMonday).toISOString()
}
