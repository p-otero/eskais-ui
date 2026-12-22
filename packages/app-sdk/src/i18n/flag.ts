const Flag = { yes: "yes", no: "no" } as const

/** A yes or no as a message's `select` reads it. */
export const flag = (value: boolean) => (value ? Flag.yes : Flag.no)
