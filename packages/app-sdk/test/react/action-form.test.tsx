import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"
import esCatalog from "../../locales/es.json"

import {
  ActionFailure,
  defineAction,
  defineApp,
  defineBulkAction,
  defineErrors,
  defineLocale,
  FieldKind,
  flagField,
  memoryRouter,
  msg,
  restErrors,
  ServiceFailure,
  textField,
  TextFormat,
} from "../../src/index.ts"
import { DataLayer, useActionForm, useEditConflict, useResource } from "../../src/react/index.ts"
import { backoffice, signal, type Customer } from "../fixtures.ts"
import { denied } from "../decisions.ts"

const es = defineLocale("es", {
  base: esCatalog,
  messages: {
    errors: { codes: { min_length: "{field}: al menos {min} caracteres." } },
    members: {
      invited: "Invitación enviada a {email}.",
      someTaken: "{count} ya estaban ocupadas.",
      bookFree: "Reservar libres",
    },
  },
})

function layer() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const errors = defineErrors({ retry: { attempts: 0 } })
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer
        client={client}
        app={defineApp({})}
        user={{ id: "ana" }}
        router={memoryRouter("/members")}
        errors={errors}
        locale={es}
      >
        {children}
      </DataLayer>
    )
  }
  return { client, wrapper }
}

const inviteFields = { email: textField({ required: true }), password: textField({ required: true }) }
type Invite = { email: string; password: string }

function inviteAction(answer: (input: Invite) => Promise<{ email: string }>) {
  return defineAction({
    id: "members.invite",
    input: inviteFields,
    run: (input) => answer(input),
    success: (result) => msg("members.invited", { email: result.email }),
  })
}

describe("useActionForm", () => {
  test("a server's field errors come back worded by code, with their values, and leave the root empty", async () => {
    const invite = inviteAction(() =>
      Promise.reject(
        new ServiceFailure(
          restErrors({
            status: 422,
            body: {
              code: "validation_failed",
              errors: [{ field: "password", code: "min_length", message: "short", params: { min: 8 } }],
            },
          }),
        ),
      ),
    )
    const { wrapper } = layer()
    const { result } = renderHook(() => useActionForm(invite, { label: () => "Contraseña" }), { wrapper })
    let outcome: Awaited<ReturnType<typeof result.current.submit>> | undefined
    await act(async () => {
      outcome = await result.current.submit({ email: "ana@x.es", password: "1234" })
    })
    expect(outcome).toMatchObject({
      ok: false,
      reason: ActionFailure.invalid,
      fields: { password: "Contraseña: al menos 8 caracteres." },
    })
    expect(result.current.fieldErrors).toEqual({ password: "Contraseña: al menos 8 caracteres." })
    expect(result.current.rootError).toBeUndefined()
    expect(result.current.message).toBeUndefined()
  })

  test("a field's own check fails the submit without running, and a transient field is never sent", async () => {
    const sent: unknown[] = []
    const invite = defineAction({
      id: "members.invite",
      input: {
        email: textField({ required: true }),
        password: textField({ format: TextFormat.password, required: true }),
        repeat: textField({ label: "Repeat", transient: true }),
      },
      check: ({ password, repeat }) => ({ repeat: password === repeat ? undefined : "Repítela igual." }),
      run: (input) => {
        sent.push(input)
        return Promise.resolve({ email: input.email })
      },
    })
    const { wrapper } = layer()
    const { result } = renderHook(() => useActionForm(invite), { wrapper })
    expect(result.current.fields.map((field) => [field.key, field.kind])).toEqual([
      ["email", FieldKind.text],
      ["password", FieldKind.password],
      ["repeat", FieldKind.text],
    ])
    let outcome: Awaited<ReturnType<typeof result.current.submit>> | undefined
    await act(async () => {
      outcome = await result.current.submit({ email: "ana@x.es", password: "secreto123", repeat: "otro" })
    })
    expect(outcome).toMatchObject({ ok: false, reason: ActionFailure.invalid, fields: { repeat: "Repítela igual." } })
    expect(result.current.fieldErrors).toEqual({ repeat: "Repítela igual." })
    expect(sent).toEqual([])
    await act(async () => {
      outcome = await result.current.submit({ email: "ana@x.es", password: "secreto123", repeat: "secreto123" })
    })
    expect(outcome).toMatchObject({ ok: true, value: { email: "ana@x.es" } })
    expect(sent).toEqual([{ email: "ana@x.es", password: "secreto123" }])
  })

  test("success gives the action's sentence, and reset forgets it", async () => {
    const invite = inviteAction((input) => Promise.resolve({ email: input.email }))
    const { wrapper } = layer()
    const { result } = renderHook(() => useActionForm(invite), { wrapper })
    await act(async () => {
      await result.current.submit({ email: "gus@x.es", password: "secreto123" })
    })
    expect(result.current.message).toBe("Invitación enviada a gus@x.es.")
    expect(result.current.result).toEqual({ email: "gus@x.es" })
    act(() => result.current.reset())
    expect(result.current.message).toBeUndefined()
  })

  test("a partial answer keeps it open, and retry sends the values again with the retry input", async () => {
    const calls: Invite[] = []
    const bookings = defineAction({
      id: "bookings.create",
      input: { ...inviteFields, skipConflicts: flagField() },
      run: (input) => {
        calls.push(input)
        if (input.skipConflicts === true) return Promise.resolve({ email: input.email })
        return Promise.reject(
          new ServiceFailure(restErrors({ status: 409, body: { code: "series_conflict", conflicts: [1, 2] } })),
        )
      },
      success: "Reservado.",
    })
    const { wrapper } = layer()
    const { result } = renderHook(
      () =>
        useActionForm(bookings, {
          partial: (answer) =>
            answer.error?.code === "series_conflict"
              ? {
                  message: msg("members.someTaken", { count: 2 }),
                  retry: { label: msg("members.bookFree"), input: { skipConflicts: true } },
                }
              : undefined,
        }),
      { wrapper },
    )
    await act(async () => {
      await result.current.submit({ email: "a@x.es", password: "x" })
    })
    expect(result.current.partial).toEqual({ message: "2 ya estaban ocupadas.", retryLabel: "Reservar libres" })
    expect(result.current.fieldErrors).toEqual({})
    await act(async () => {
      await result.current.retry()
    })
    expect(calls.at(-1)).toEqual({ email: "a@x.es", password: "x", skipConflicts: true })
    expect(result.current.partial).toBeUndefined()
    expect(result.current.message).toBe("Reservado.")
  })

  test("a bulk result with failures is partial by default", async () => {
    const { customers, customerService } = backoffice()
    const rows = customerService.rows().slice(0, 2)
    const locked = rows[1]?.id
    const archive = defineBulkAction(customers, {
      id: "customers.archive",
      each: (row) => (row.id === locked ? Promise.reject(new Error("locked")) : Promise.resolve()),
    })
    const { wrapper } = layer()
    const { result } = renderHook(() => useActionForm(archive, { on: rows }), {
      wrapper,
    })
    await act(async () => {
      await result.current.submit(undefined)
    })
    expect(result.current.partial?.message).toBe("1 correctos, 1 con error")
  })

  test("a refused action comes back failed with the reason, without running", async () => {
    let ran = false
    const closed = defineAction({
      id: "members.inviteClosed",
      input: inviteFields,
      can: () => ({ allowed: false, reason: "Las invitaciones están cerradas." }),
      run: () => {
        ran = true
        return Promise.resolve()
      },
    })
    const { wrapper } = layer()
    const { result } = renderHook(() => useActionForm(closed), { wrapper })
    expect(result.current.decision).toEqual(denied("Las invitaciones están cerradas."))
    await act(async () => {
      await result.current.submit({ email: "a@x.es", password: "x" })
    })
    expect(ran).toBe(false)
    expect(result.current.rootError).toBe("Las invitaciones están cerradas.")
  })
})

describe("useEditConflict", () => {
  test("a single-field write over a newer version is held; Save anyway sends it over the new version", async () => {
    const { customers, customerService } = backoffice({ versioned: true })
    const { wrapper } = layer()
    const { result } = renderHook(
      () => ({ record: useResource(customers, 1), conflict: useEditConflict(customers, 1) }),
      { wrapper },
    )
    await waitFor(() => expect(result.current.record.row).toBeDefined())
    await customerService.update(1, { name: "Otro nombre" }, { signal: signal() })
    let saved: Customer | undefined
    await act(async () => {
      saved = await result.current.conflict.save({ status: "blocked" })
    })
    expect(saved).toBeUndefined()
    expect(result.current.conflict.conflict?.mine).toEqual({ status: "blocked" })
    await act(async () => {
      saved = await result.current.conflict.saveAnyway()
    })
    expect(saved).toMatchObject({ name: "Otro nombre", status: "blocked" })
    expect(result.current.conflict.conflict).toBeUndefined()
    await expect(result.current.conflict.saveAnyway()).rejects.toThrow(
      "saveAnyway no está disponible: No hay ningún conflicto que resolver.",
    )
  })

  test("Reload drops the edit and puts the server's record in the cache", async () => {
    const { customers, customerService } = backoffice({ versioned: true })
    const { wrapper } = layer()
    const reloaded: Customer[] = []
    const { result } = renderHook(
      () => ({
        record: useResource(customers, 1),
        conflict: useEditConflict(customers, 1, { onReload: (row) => reloaded.push(row) }),
      }),
      { wrapper },
    )
    await waitFor(() => expect(result.current.record.row).toBeDefined())
    await customerService.update(1, { name: "Del servidor" }, { signal: signal() })
    await act(async () => {
      await result.current.conflict.save({ name: "Mío" })
    })
    act(() => result.current.conflict.reload())
    expect(result.current.conflict.conflict).toBeUndefined()
    expect(reloaded[0]?.name).toBe("Del servidor")
    await waitFor(() => expect(result.current.record.row?.name).toBe("Del servidor"))
  })
})
