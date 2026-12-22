import { defineLabels, type LabelsOf } from "../i18n/define-labels.ts"
import { governanceEn } from "../i18n/catalog-en-governance.ts"
import type { MessageValues } from "../i18n/format.ts"

/** The audit log's texts, and how an agent acting for a person is named. */
export type GovernanceLabels = {
  /** An agent with no name of its own. */
  agent: string
  auditLog: string
  auditEmpty: string
  /** A sink that writes but can't list. */
  auditNotListed: string
  /** An `AuditOutcome` in words. */
  outcome: (outcome: string) => string
  outcomeFilter: string
  anyOutcome: string
  actorFilter: string
  anyone: string
  people: string
  agents: string
  searchLog: string
  loadMore: string
  /** What stands for a secret value. */
  redacted: string
  input: string
}

/** `GovernanceLabels` in a locale; `useLabels(governanceLabelsOf)` reads it in the layer's. */
export const governanceLabelsOf: LabelsOf<GovernanceLabels> = /* @__PURE__ */ defineLabels(
  { governance: governanceEn },
  ({ t }) => {
    const g = (key: string, values?: MessageValues) => t(`governance.${key}`, values)
    return {
      agent: g("agent"),
      auditLog: g("auditLog"),
      auditEmpty: g("auditEmpty"),
      auditNotListed: g("auditNotListed"),
      outcome: (outcome) => g("outcome", { outcome }),
      outcomeFilter: g("outcomeFilter"),
      anyOutcome: g("anyOutcome"),
      actorFilter: g("actorFilter"),
      anyone: g("anyone"),
      people: g("people"),
      agents: g("agents"),
      searchLog: g("searchLog"),
      loadMore: g("loadMore"),
      redacted: g("redacted"),
      input: g("input"),
    }
  },
)

const outcomeEn: Record<string, string> = {
  done: "Done",
  refused: "Refused",
  failed: "Failed",
  pending: "Waiting for approval",
}

export const governanceLabelsEn: GovernanceLabels = {
  agent: "Agent",
  auditLog: "Audit log",
  auditEmpty: "No activity recorded.",
  auditNotListed: "This log is kept elsewhere and can't be read here.",
  outcome: (outcome) => outcomeEn[outcome] ?? "Rejected",
  outcomeFilter: "Outcome",
  anyOutcome: "Any outcome",
  actorFilter: "Who",
  anyone: "Anyone",
  people: "People",
  agents: "Agents",
  searchLog: "Search the log",
  loadMore: "Load more",
  redacted: "Hidden",
  input: "Input",
}

const outcomeEs: Record<string, string> = {
  done: "Hecho",
  refused: "Rechazado",
  failed: "Falló",
  pending: "Esperando aprobación",
}

export const governanceLabelsEs: GovernanceLabels = {
  agent: "Agente",
  auditLog: "Registro de actividad",
  auditEmpty: "No hay actividad registrada.",
  auditNotListed: "Este registro se guarda en otro lugar y no se puede leer aquí.",
  outcome: (outcome) => outcomeEs[outcome] ?? "Rechazado por una persona",
  outcomeFilter: "Resultado",
  anyOutcome: "Cualquier resultado",
  actorFilter: "Quién",
  anyone: "Cualquiera",
  people: "Personas",
  agents: "Agentes",
  searchLog: "Buscar en el registro",
  loadMore: "Cargar más",
  redacted: "Oculto",
  input: "Datos",
}
