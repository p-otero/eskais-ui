export type WorkflowLabels = {
  /** A transition's default label: "Move to Shipped". */
  to: (state: string) => string
  /** The parametrised move's label and the transitions menu's button. */
  change: string
  /** `from` is already joined: "Pending or Paid". */
  notFrom: (transition: string, from: string, state: string) => string
  same: (state: string) => string
  final: (state: string) => string
  noPath: (state: string, to: string) => string
  unknown: (state: string) => string
}

export type AssigneeLabels = {
  me: string
  unassigned: string
  assignToMe: string
  assigned: string
  alreadyYours: string
  signedOut: string
}

export const workflowLabelsEn: WorkflowLabels = {
  to: (state) => `Move to ${state}`,
  change: "Change status",
  notFrom: (transition, from, state) => `${transition} needs ${from}, and this is ${state}.`,
  same: (state) => `It's already ${state}.`,
  final: (state) => `${state} is a final status.`,
  noPath: (state, to) => `It can't go from ${state} to ${to}.`,
  unknown: (state) => `There's no status ${state}.`,
}

export const workflowLabelsEs: WorkflowLabels = {
  to: (state) => `Pasar a ${state}`,
  change: "Cambiar estado",
  notFrom: (transition, from, state) => `${transition} requiere ${from} y está en ${state}.`,
  same: (state) => `Ya está en ${state}.`,
  final: (state) => `${state} es un estado final.`,
  noPath: (state, to) => `No puede pasar de ${state} a ${to}.`,
  unknown: (state) => `No hay ningún estado ${state}.`,
}

export const assigneeLabelsEn: AssigneeLabels = {
  me: "Me",
  unassigned: "Unassigned",
  assignToMe: "Assign to me",
  assigned: "Assigned to you",
  alreadyYours: "It's already assigned to you.",
  signedOut: "Only a signed-in user can take it.",
}

export const assigneeLabelsEs: AssigneeLabels = {
  me: "Yo",
  unassigned: "Sin asignar",
  assignToMe: "Asignármelo",
  assigned: "Asignado a ti",
  alreadyYours: "Ya está asignado a ti.",
  signedOut: "Solo un usuario con sesión iniciada puede asignárselo.",
}
