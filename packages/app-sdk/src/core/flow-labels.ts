/** The texts of a `defineFlow` wizard: its progress, its last button, and why a move an agent asked for can't happen. */
export type FlowLabels = {
  /** "Step 2 of 3". */
  progress: (step: number, total: number, locale?: string) => string
  finish: string
  restart: string
  resumed: (date: Date, locale?: string) => string
  firstStep: string
  lastStep: string
  busy: string
  unknownStep: (step: string) => string
  skippedStep: (step: string) => string
  /** A step's guard said no without a reason of its own. */
  refused: string
  completed: string
}

/** The texts of a `defineConsent` checkbox. `accept` wraps the document's name in `<link>…</link>`. */
export type ConsentLabels = {
  accept: (document: string) => string
  required: (document: string) => string
  version: (version: string) => string
}

const count = (value: number, locale?: string) => new Intl.NumberFormat(locale).format(value)
const day = (date: Date, locale?: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date)

export const flowLabelsEn: FlowLabels = {
  progress: (step, total, locale) => `Step ${count(step, locale)} of ${count(total, locale)}`,
  finish: "Finish",
  restart: "Start over",
  resumed: (date, locale) => `You're continuing what you started on ${day(date, locale)}.`,
  firstStep: "this is the first step",
  lastStep: "this is the last step",
  busy: "a step is being checked",
  unknownStep: (step) => `there is no step ${step}`,
  skippedStep: (step) => `the step ${step} doesn't apply`,
  refused: "this step can't go on",
  completed: "the flow is already finished",
}

export const flowLabelsEs: FlowLabels = {
  progress: (step, total, locale) => `Paso ${count(step, locale)} de ${count(total, locale)}`,
  finish: "Terminar",
  restart: "Empezar de nuevo",
  resumed: (date, locale) => `Sigues con lo que empezaste el ${day(date, locale)}.`,
  firstStep: "es el primer paso",
  lastStep: "es el último paso",
  busy: "se está comprobando un paso",
  unknownStep: (step) => `no hay ningún paso ${step}`,
  skippedStep: (step) => `el paso ${step} no corresponde`,
  refused: "este paso no puede continuar",
  completed: "el proceso ya ha terminado",
}

export const consentLabelsEn: ConsentLabels = {
  accept: (document) => `I accept the <link>${document}</link>`,
  required: (document) => `Accept the ${document} to continue.`,
  version: (version) => `Version ${version}`,
}

export const consentLabelsEs: ConsentLabels = {
  accept: (document) => `Acepto <link>${document}</link>`,
  required: (document) => `Acepta ${document} para continuar.`,
  version: (version) => `Versión ${version}`,
}
