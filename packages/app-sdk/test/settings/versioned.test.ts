import { describe, expect, test } from "vitest"
import { z } from "zod"

import { defineSettings, type PreferencesStore } from "../../src/entry/settings.ts"
import { ErrorReason, httpServiceError, restErrors, ServiceFailure, timeField } from "../../src/index.ts"
import { allowed, denied } from "../decisions.ts"

const schema = z.object({ openingTime: z.string(), closingTime: z.string() })
const fields = { openingTime: timeField(), closingTime: timeField() }
const defaults = { openingTime: "09:00", closingTime: "18:00" }

type Stored = { openingTime: string; closingTime: string; version: number }

function settingsServer(initial: Stored) {
  let record = initial
  const sent: unknown[] = []
  const storage: PreferencesStore = {
    get: () => Promise.resolve(record),
    async set(_key, value) {
      await Promise.resolve()
      sent.push(value)
      const body = schema.extend({ version: z.number() }).parse(value)
      if (body.version !== record.version)
        throw new ServiceFailure(
          restErrors({ status: 409, body: { code: "version_conflict", message: "Stale.", current: record } }),
        )
      record = { ...body, version: record.version + 1 }
      return record
    },
  }
  return {
    storage,
    sent,
    changeElsewhere: (patch: Partial<Stored>) => {
      record = { ...record, ...patch, version: record.version + 1 }
    },
  }
}

describe("versioned settings", () => {
  test("a write sends the version it read and takes the one the store answers", async () => {
    const server = settingsServer({ ...defaults, version: 3 })
    const hours = defineSettings({
      id: "hours",
      fields,
      defaults,
      storage: server.storage,
      version: "version",
    })
    await hours.load()
    expect(hours.getSnapshot().version).toBe(3)
    expect(await hours.set({ openingTime: "08:00" })).toEqual(allowed)
    expect(server.sent[0]).toEqual({ openingTime: "08:00", closingTime: "18:00", version: 3 })
    expect(hours.getSnapshot()).toMatchObject({ version: 4, conflict: undefined })
    expect(await hours.set({ closingTime: "20:00" })).toEqual(allowed)
    expect(server.sent[1]).toMatchObject({ version: 4 })
  })

  test("a write over newer settings keeps a conflict that Reload drops and Save anyway sends again", async () => {
    const server = settingsServer({ ...defaults, version: 1 })
    const hours = defineSettings({
      id: "hours",
      fields,
      defaults,
      storage: server.storage,
      version: "version",
    })
    await hours.load()
    server.changeElsewhere({ closingTime: "17:00" })
    const refused = await hours.set({ openingTime: "07:30" })
    expect(refused).toEqual(denied())
    const snapshot = hours.getSnapshot()
    expect(snapshot.values).toEqual(defaults)
    expect(snapshot.error?.reason).toBe(ErrorReason.editConflict)
    expect(snapshot.conflict).toEqual({
      mine: { openingTime: "07:30", closingTime: "18:00" },
      current: { openingTime: "09:00", closingTime: "17:00" },
    })
    expect(snapshot.version).toBe(2)
    expect(await hours.saveAnyway()).toEqual(allowed)
    expect(server.sent.at(-1)).toEqual({ openingTime: "07:30", closingTime: "18:00", version: 2 })
    expect(hours.getSnapshot()).toMatchObject({ conflict: undefined, version: 3 })
    expect(await hours.saveAnyway()).toEqual(denied("There's no conflict to settle."))

    server.changeElsewhere({ openingTime: "10:00" })
    await hours.set({ closingTime: "19:00" })
    expect(hours.getSnapshot().conflict).toBeDefined()
    expect(await hours.reload()).toEqual({ openingTime: "10:00", closingTime: "18:00" })
    expect(hours.getSnapshot()).toMatchObject({ conflict: undefined, error: undefined, version: 4 })
  })

  test("a conflict without the server's settings reads the version before Save anyway", async () => {
    let version = 5
    const sent: unknown[] = []
    const storage: PreferencesStore = {
      get: () => ({ ...defaults, version }),
      set(_key, value) {
        sent.push(value)
        if (sent.length === 1) {
          version = 6
          return Promise.reject(new ServiceFailure(httpServiceError(412, { message: "Stale." })))
        }
        return Promise.resolve({ ...defaults, version: 7 })
      },
    }
    const hours = defineSettings({
      id: "hours",
      fields,
      defaults,
      storage,
      version: "version",
    })
    await hours.load()
    await hours.set({ openingTime: "11:00" })
    expect(hours.getSnapshot().conflict?.current).toBeUndefined()
    expect(await hours.saveAnyway()).toEqual(allowed)
    expect(sent[1]).toMatchObject({ openingTime: "11:00", version: 6 })
  })

  test("without `version` a failed write is an error, never a conflict", async () => {
    const storage: PreferencesStore = {
      get: () => undefined,
      set: () => Promise.reject(new ServiceFailure(httpServiceError(412, {}))),
    }
    const hours = defineSettings({
      id: "hours",
      fields,
      defaults,
      storage,
      crossTab: false,
    })
    await hours.set({ openingTime: "06:00" })
    expect(hours.getSnapshot().conflict).toBeUndefined()
  })
})
