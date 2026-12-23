import { backendSession } from "@eskais/app-sdk/auth"
import { z } from "zod"

export const accountSchema = z.looseObject({
  id: z.union([z.number(), z.string()]),
  email: z.string().optional(),
  name: z.string().optional(),
})
export type Account = z.infer<typeof accountSchema>

const sessionBody = z.object({ user: accountSchema })

export const account = backendSession<Account>({
  user: (body) => {
    const parsed = sessionBody.safeParse(body)
    return parsed.success ? parsed.data.user : null
  },
})
