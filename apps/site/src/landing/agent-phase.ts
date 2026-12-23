/** The steps of the landing's scripted agent run, in order. */
export const RunPhase = { read: "read", act: "act", confirm: "confirm", result: "result" } as const
export type RunPhase = (typeof RunPhase)[keyof typeof RunPhase]
