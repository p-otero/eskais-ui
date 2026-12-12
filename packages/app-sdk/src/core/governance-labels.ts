import type { MessageValues } from "../i18n/format.ts"

/** The approval inbox's and the audit log's texts, and how an agent acting for a person is named. */
export type GovernanceLabels = {
  /** An agent with no name of its own. */
  agent: string
  /** An entry or request with no actor. */
  someone: string
  /** "Assistant for Ana Ruiz". */
  onBehalf: (agent: string, person: string) => string
  approvals: string
  approvalsEmpty: string
  approve: string
  reject: string
  /** The buttons' names: "Approve Refund order 7". */
  approveItem: (label: string) => string
  rejectItem: (label: string) => string
  requestedBy: (actors: string) => string
  expires: string
  /** An `ApprovalStatus` in words. */
  status: (status: string) => string
  /** The preview's heading, in a confirmation or an approval. */
  preview: string
  approvalReason: (reason: string) => string
  previewFailed: string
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
  /** Why an agent's grant refuses: it acts read-only, or wasn't granted the use. */
  readOnlyAgent: (agent: string) => string
  notGranted: (agent: string, use: string) => string
  /** Why `preview` can't run. */
  noPreview: string
  /** Why a call that needs approval didn't run yet, or at all. */
  awaiting: string
  rejected: string
  rejectedNote: (note: string) => string
  /** Why a decision can't be made. */
  noApproval: (id: string) => string
  decided: (status: string) => string
  needsPerson: string
  notApprover: string
  noRunner: string
}

type Translate = (key: string, values?: MessageValues) => string

export function governanceLabelsOf(t: Translate): GovernanceLabels {
  const g = (key: string, values?: MessageValues) => t(`governance.${key}`, values)
  return {
    agent: g("agent"),
    someone: g("someone"),
    onBehalf: (agent, person) => g("onBehalf", { agent, person }),
    approvals: g("approvals"),
    approvalsEmpty: g("approvalsEmpty"),
    approve: g("approve"),
    reject: g("reject"),
    approveItem: (label) => g("approveItem", { label }),
    rejectItem: (label) => g("rejectItem", { label }),
    requestedBy: (actors) => g("requestedBy", { actors }),
    expires: g("expires"),
    status: (status) => g("status", { status }),
    preview: g("preview"),
    approvalReason: (reason) => g("approvalReason", { reason }),
    previewFailed: g("previewFailed"),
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
    readOnlyAgent: (agent) => g("readOnlyAgent", { agent }),
    notGranted: (agent, use) => g("notGranted", { agent, use }),
    noPreview: g("noPreview"),
    awaiting: g("awaiting"),
    rejected: g("rejected"),
    rejectedNote: (note) => g("rejectedNote", { note }),
    noApproval: (id) => g("noApproval", { id }),
    decided: (status) => g("decided", { status }),
    needsPerson: g("needsPerson"),
    notApprover: g("notApprover"),
    noRunner: g("noRunner"),
  }
}

const statusEn: Record<string, string> = { pending: "Waiting", approved: "Approved", rejected: "Rejected" }
const outcomeEn: Record<string, string> = {
  done: "Done",
  refused: "Refused",
  failed: "Failed",
  "awaiting-approval": "Waiting for approval",
  approved: "Approved",
}

export const governanceLabelsEn: GovernanceLabels = {
  agent: "Agent",
  someone: "Someone",
  onBehalf: (agent, person) => `${agent} for ${person}`,
  approvals: "Approvals",
  approvalsEmpty: "Nothing is waiting for approval.",
  approve: "Approve",
  reject: "Reject",
  approveItem: (label) => `Approve ${label}`,
  rejectItem: (label) => `Reject ${label}`,
  requestedBy: (actors) => `Asked by ${actors}`,
  expires: "Expires",
  status: (status) => statusEn[status] ?? "Expired",
  preview: "What it changes",
  approvalReason: (reason) => `Why: ${reason}`,
  previewFailed: "The preview couldn't load.",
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
  readOnlyAgent: (agent) => `${agent} acts for you read-only`,
  notGranted: (agent, use) => `${agent} wasn't granted ${use} for you`,
  noPreview: "it has no preview",
  awaiting: "it's waiting for a person's approval",
  rejected: "a person rejected it",
  rejectedNote: (note) => `a person rejected it: ${note}`,
  noApproval: (id) => `there's no approval ${id}`,
  decided: (status) => `it was already ${status}`,
  needsPerson: "only a person can decide an approval",
  notApprover: "you can't decide this approval",
  noRunner: "nothing here can run this approval",
}

const statusEs: Record<string, string> = { pending: "En espera", approved: "Aprobada", rejected: "Rechazada" }
const outcomeEs: Record<string, string> = {
  done: "Hecho",
  refused: "Rechazado",
  failed: "Falló",
  "awaiting-approval": "Esperando aprobación",
  approved: "Aprobado",
}

const decidedEs: Record<string, string> = { approved: "aprobada", rejected: "rechazada" }

export const governanceLabelsEs: GovernanceLabels = {
  agent: "Agente",
  someone: "Alguien",
  onBehalf: (agent, person) => `${agent} en nombre de ${person}`,
  approvals: "Aprobaciones",
  approvalsEmpty: "No hay nada esperando aprobación.",
  approve: "Aprobar",
  reject: "Rechazar",
  approveItem: (label) => `Aprobar ${label}`,
  rejectItem: (label) => `Rechazar ${label}`,
  requestedBy: (actors) => `Pedido por ${actors}`,
  expires: "Caduca",
  status: (status) => statusEs[status] ?? "Caducada",
  preview: "Qué cambia",
  approvalReason: (reason) => `Motivo: ${reason}`,
  previewFailed: "No se pudo cargar la vista previa.",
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
  readOnlyAgent: (agent) => `${agent} actúa por ti solo en lectura`,
  notGranted: (agent, use) => `${agent} no tiene permiso para ${use} en tu nombre`,
  noPreview: "no tiene vista previa",
  awaiting: "está esperando la aprobación de una persona",
  rejected: "una persona lo rechazó",
  rejectedNote: (note) => `una persona lo rechazó: ${note}`,
  noApproval: (id) => `no hay ninguna aprobación ${id}`,
  decided: (status) => `ya estaba ${decidedEs[status] ?? "caducada"}`,
  needsPerson: "solo una persona puede decidir una aprobación",
  notApprover: "no puedes decidir esta aprobación",
  noRunner: "aquí nada puede ejecutar esta aprobación",
}
