import { getUser } from "../../../admin/session"

export const dynamic = "force-dynamic"

// Spec: who is signed in and what they may do, as the backend answers `GET /me`: the role's `permissions`, which every
// `can` reads with `has`.
export async function GET() {
  const user = await getUser()
  return user
    ? Response.json(user)
    : Response.json({ message: "Not signed in.", code: "unauthenticated" }, { status: 401 })
}
