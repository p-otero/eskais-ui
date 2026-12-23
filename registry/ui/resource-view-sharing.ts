import { ViewAudience } from "@eskais/app-sdk"
import { type ViewAudienceEntry, type ViewSharingLabels } from "@eskais/app-sdk"

import { isStringArray, stringOf } from "@/lib/narrow"

type SharingWords = ViewSharingLabels

/** An audience as the share menu names it: its own label, else the catalog's words for its kind. */
function audienceLabel(entry: ViewAudienceEntry, words: SharingWords): string {
  if (entry.label !== undefined) return entry.label
  if (entry.kind === ViewAudience.tenant) return words.everyone
  return entry.kind === ViewAudience.role ? words.role(entry.id) : words.team(entry.id)
}

const sameEntry = (left: ViewAudienceEntry, right: ViewAudienceEntry) =>
  left.kind === right.kind && left.id === right.id

/** `audience` with `entry` added or taken out. */
function toggleAudience(audience: readonly ViewAudienceEntry[], entry: ViewAudienceEntry, on: boolean) {
  const rest = audience.filter((known) => !sameEntry(known, entry))
  return on ? [...rest, entry] : rest
}

const hasEntry = (audience: readonly ViewAudienceEntry[] | undefined, entry: ViewAudienceEntry) =>
  audience?.some((known) => sameEntry(known, entry)) === true

/**
 * The offered groups an agent names, by id, by `kind:id` or by label; nothing (or `[]`) keeps the view to its owner.
 * An unknown name comes back as `missing`, for the refusal.
 */
function audienceFromNames(
  value: unknown,
  offered: readonly ViewAudienceEntry[],
  words: SharingWords,
): { audience: ViewAudienceEntry[]; missing: string | undefined } {
  const names = value === undefined || value === null ? [] : isStringArray(value) ? value : [stringOf(value)]
  const audience: ViewAudienceEntry[] = []
  for (const name of names.map((entry) => entry.trim()).filter((entry) => entry !== "")) {
    const found = offered.find(
      (entry) =>
        entry.id === name ||
        `${entry.kind}:${entry.id}` === name ||
        audienceLabel(entry, words).toLocaleLowerCase() === name.toLocaleLowerCase(),
    )
    if (found === undefined) return { audience, missing: name }
    if (!hasEntry(audience, found)) audience.push(found)
  }
  return { audience, missing: undefined }
}

export { audienceFromNames, audienceLabel, hasEntry, toggleAudience }
