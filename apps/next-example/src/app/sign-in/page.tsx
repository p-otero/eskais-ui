import type { SearchParams } from "@eskais/app-sdk/next/server"
import { getTranslations } from "next-intl/server"

import { signInPage } from "../../admin/session"
import { SignInScreen } from "../../admin/sign-in-screen"

export async function generateMetadata() {
  const t = await getTranslations("eskais.session")
  return { title: t("signIn") }
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <SignInScreen next={await signInPage(searchParams)} />
}
