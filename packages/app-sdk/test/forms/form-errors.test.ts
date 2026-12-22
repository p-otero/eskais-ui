import { describe, expect, test } from "vitest"
import { z } from "zod"

import english from "../../locales/en.json"
import { formErrorTexts } from "../../src/entry/blocks.ts"
import {
  data,
  dataLabelsOf,
  textField,
  defineErrors,
  defineLocale,
  defineResource,
  ErrorMessage,
  ErrorReason,
  FormStage,
  memoryService,
  msg,
  restErrors,
} from "../../src/index.ts"
import { fieldErrorKey } from "../../src/i18n/field-error-key.ts"

const locale = defineLocale("en", {
  messages: {
    errors: {
      validation: "Check the highlighted fields.",
      codes: {
        min_length: "{field} needs at least {min} characters.",
        overlaps: "{field} overlaps {with}.",
        too_long: "{field} can be at most {max} characters.",
      },
    },
    resources: {
      bookings: {
        errors: { end: { overlaps: "This booking ends inside {with}." }, "lines.quantity": { min: "At least {min}." } },
      },
    },
  },
})

const validation = restErrors({
  status: 422,
  body: {
    message: "Validation failed.",
    code: "validation_failed",
    errors: [
      { field: "password", code: "min_length", message: "Too short.", params: { min: 8 } },
      { field: "end", code: "overlaps", message: "Overlaps.", meta: { with: "Team sync" } },
      { field: "reason", code: "too_long", message: "Reason must be 300 characters or fewer." },
      { field: "lines[2].quantity", code: "min", message: "Too few.", params: { min: 1 } },
      { field: "notes", code: "unknown_code", message: "The server's own words." },
    ],
  },
})

describe("field error codes with values", () => {
  test("reads a field error's params from params or meta", () => {
    expect(validation.fields?.[0]).toMatchObject({ path: "password", code: "min_length", params: { min: 8 } })
    expect(validation.fields?.[1]).toMatchObject({ path: "end", params: { with: "Team sync" } })
  })

  test("words each code with its params, the field's label and the screen's values, the field's own key first", () => {
    const errors = defineErrors()
    const error = errors.classify(validation)
    const labels: Record<string, string> = { password: "Password", reason: "Reason" }
    expect(
      errors.fieldTexts(error, locale, (path) => labels[path], {
        resource: "bookings",
        values: (path, code) => (path === "reason" && code === "too_long" ? { max: 300 } : undefined),
      }),
    ).toEqual({
      password: "Password needs at least 8 characters.",
      end: "This booking ends inside Team sync.",
      reason: "Reason can be at most 300 characters.",
      "lines.2.quantity": "At least 1.",
      notes: "The server's own words.",
    })
    expect(fieldErrorKey("bookings", "end", "overlaps")).toBe("resources.bookings.errors.end.overlaps")
  })

  test("formErrorTexts leaves the root empty when the fields say it all, and words anything else", () => {
    const errors = defineErrors()
    const onFields = formErrorTexts(errors.classify(validation), errors, { locale })
    expect(onFields.root).toBeUndefined()
    expect(onFields.fields.password).toBe("password needs at least 8 characters.")
    const conflict = formErrorTexts(errors.classify(restErrors({ status: 409, body: { message: "Taken." } })), errors, {
      locale,
    })
    expect(conflict).toEqual({ fields: {}, root: "Taken." })
  })
})

const project = z.object({ id: z.number(), name: z.string(), owner: z.string() })

describe("a resource's submit label and success sentence", () => {
  const service = memoryService(project, { rows: [] })

  test("come from the catalog by stage, with the title and the record's plain fields", () => {
    const projects = defineResource("projects", {
      one: "Project",
      other: "Projects",
      service,
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
        owner: textField(),
      },
    })
    const es = defineLocale("es", {
      messages: {
        resources: {
          projects: {
            submit: { create: "Crear proyecto", edit: "Guardar cambios" },
            success: { create: "Proyecto {title} creado para {owner}" },
          },
        },
      },
    })
    const localized = projects.in(es)
    const row = { id: 1, name: "Apollo", owner: "Ana" }
    expect(localized.submitLabel(FormStage.create)).toBe("Crear proyecto")
    expect(localized.submitLabel(FormStage.edit)).toBe("Guardar cambios")
    expect(localized.successText(FormStage.create, row)).toBe("Proyecto Apollo creado para Ana")
    expect(localized.successText(FormStage.edit, row)).toBeUndefined()
    expect(projects.submitLabel(FormStage.create)).toBeUndefined()
  })

  test("the resource's own `submit` and `messages` win, and a message gets the record", () => {
    const invites = defineResource("invites", {
      one: "Invite",
      other: "Invites",
      service,
      title: (row) => row.owner,
      fields: {
        id: data(z.number()),
        name: textField(),
        owner: textField(),
      },
      submit: { create: "Send invite" },
      messages: { created: (row) => msg("invites.sent", { title: row.owner }) },
    })
    const en = defineLocale("en", { messages: { invites: { sent: "Invite sent to {title}." } } })
    const localized = invites.in(en)
    expect(localized.submitLabel(FormStage.create)).toBe("Send invite")
    expect(localized.successText(FormStage.create, { id: 2, name: "x", owner: "gus@tasks.example" })).toBe(
      "Invite sent to gus@tasks.example.",
    )
  })
})

describe("whose words a field error shows", () => {
  const worded = defineLocale("en", {
    base: english,
    messages: {
      errors: { codes: { too_long: "Shorten {field}." } },
      resources: {
        orders: { errors: { customer: { required: "{field}: pick one." }, "lines.quantity": { min: "{min}+" } } },
      },
    },
  })
  const tooLong = { path: "note", code: "too_long", message: "The carrier prints 40 characters." }

  test("the code's by default, and the server's where the app says its backend writes for people", () => {
    expect(defineErrors().fieldText(tooLong, worded)).toBe("Shorten note.")
    for (const options of [
      { messageSource: ErrorMessage.server },
      { reasons: { [ErrorReason.validation]: { messageSource: ErrorMessage.server } } },
      { messageSource: ErrorMessage.catalog, codes: { too_long: { messageSource: ErrorMessage.server } } },
    ])
      expect(defineErrors(options).fieldText(tooLong, worded)).toBe("The carrier prints 40 characters.")
  })

  test("a code sent alone reads as the form's own issue, never as the code", () => {
    const alone = { path: "note", code: "required", message: "required" }
    for (const messageSource of [ErrorMessage.server, ErrorMessage.catalog])
      expect(defineErrors({ messageSource }).fieldText(alone, worded)).toBe("This field is required.")
    expect(defineErrors().fieldText({ path: "note", code: "unheard_of", message: "" }, worded)).toBe("")
  })

  test("the same keys word what the schema refuses, a line's without its index", () => {
    const { issues } = dataLabelsOf(worded, undefined, "orders")
    expect(issues({ code: "required", params: {}, field: "customer", label: "Customer" })).toBe("Customer: pick one.")
    expect(issues({ code: "min", params: { min: 2 }, field: "lines.3.quantity" })).toBe("2+")
    expect(issues({ code: "required", params: {}, field: "note" })).toBe("This field is required.")
    expect(dataLabelsOf(worded).issues({ code: "required", params: {}, field: "customer" })).toBe(
      "This field is required.",
    )
  })
})
