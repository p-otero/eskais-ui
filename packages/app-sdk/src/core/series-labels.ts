export type SeriesLabels = {
  /** The recurrence field's frequency select, and its choices. */
  frequency: string
  never: string
  daily: string
  weekly: string
  /** How the series ends, and its two ends. */
  ends: string
  until: string
  count: string
  /** The end day's and the number of dates' fields. */
  untilDate: string
  times: string
  /** Under the field: "6 dates, the last on 30 Dec 2026". */
  summary: (count: number, last: string, locale?: string) => string
  /** Over the taken dates a create was refused for. */
  conflicts: (count: number, locale?: string) => string
  /** Retries without them. */
  skip: string
  /** After a series create: "4 saved; 2 dates skipped". */
  created: (count: number, skipped: number, locale?: string) => string
  /** `SeriesScope`'s words, for an act on one record of a series. */
  scope: { single: string; following: string; all: string }
}

const count = (value: number, locale?: string) => new Intl.NumberFormat(locale).format(value)

export const seriesLabelsEn: SeriesLabels = {
  frequency: "Repeats",
  never: "Doesn't repeat",
  daily: "Every day",
  weekly: "Every week",
  ends: "Ends",
  until: "On a date",
  count: "After a number of dates",
  untilDate: "Last date",
  times: "Number of dates",
  summary: (value, last, locale) => `${count(value, locale)} ${value === 1 ? "date" : "dates"}, the last on ${last}`,
  conflicts: (value, locale) =>
    value === 1 ? "This date is already taken:" : `These ${count(value, locale)} dates are already taken:`,
  skip: "Save available dates only",
  created: (value, skipped, locale) =>
    `${count(value, locale)} saved; ${count(skipped, locale)} ${skipped === 1 ? "date" : "dates"} skipped`,
  scope: { single: "This one only", following: "This and the following ones", all: "The whole series" },
}

export const seriesLabelsEs: SeriesLabels = {
  frequency: "Se repite",
  never: "No se repite",
  daily: "Cada día",
  weekly: "Cada semana",
  ends: "Termina",
  until: "En una fecha",
  count: "Tras un número de fechas",
  untilDate: "Última fecha",
  times: "Número de fechas",
  summary: (value, last, locale) => `${count(value, locale)} ${value === 1 ? "fecha" : "fechas"}, la última el ${last}`,
  conflicts: (value, locale) =>
    value === 1 ? "Esta fecha ya está ocupada:" : `Estas ${count(value, locale)} fechas ya están ocupadas:`,
  skip: "Guardar solo las fechas libres",
  created: (value, skipped, locale) =>
    `${value === 1 ? "Se guardó" : "Se guardaron"} ${count(value, locale)}; ${skipped === 1 ? "se omitió" : "se omitieron"} ${count(skipped, locale)} ${skipped === 1 ? "fecha" : "fechas"}`,
  scope: { single: "Solo esta", following: "Esta y las siguientes", all: "Toda la serie" },
}
