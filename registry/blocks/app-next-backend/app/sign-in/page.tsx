import type { SearchParams } from "@eskais/app-sdk/next/server"

import { sessionGuard } from "../../admin/session"
import { SignInScreen } from "../../admin/sign-in-screen"

export default async function SignInPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <SignInScreen next={await sessionGuard.signInPage(searchParams)} />
}
