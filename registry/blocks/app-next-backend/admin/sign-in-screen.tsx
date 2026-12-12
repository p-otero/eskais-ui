"use client"

import { DataLayer } from "@eskais/app-sdk/react"

import { NavSignIn } from "@/components/ui/nav-sign-in"

import { account } from "./account"
import { errors } from "./backend-errors"
import { appName, locale } from "./messages"

export function SignInScreen({ next }: { next: string }) {
  return (
    <DataLayer locale={locale} errors={errors}>
      <NavSignIn session={account} next={next} logo={<span className="text-title-sm">{appName}</span>} />
    </DataLayer>
  )
}
