"use client"

import { defineApp, type Action, type AnyApp } from "@eskais/app-sdk"
import { safeNextPath, type BackendSession, type SignInErrors } from "@eskais/app-sdk/auth"
import { signInErrors, SignInField } from "@eskais/app-sdk/blocks"
import { sessionLabelsOf } from "@eskais/app-sdk"
import { useDataLayer, useErrorText, useLabels } from "@eskais/app-sdk/react"
import { useId, useRef, useState, type ComponentProps, type SyntheticEvent, type ReactNode } from "react"

import { AuthPage } from "@/components/ui/auth-page"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"

type ButtonProps = ComponentProps<typeof Button>

const noErrors: SignInErrors = { form: undefined, fields: {} }

const textOf = (value: FormDataEntryValue | null) => (typeof value === "string" ? value : "")

let openApp: AnyApp | undefined

function useUnguardedSessionAction<Input, Result>(action: Action<undefined, Input, Result>) {
  const { app } = useDataLayer()
  const [isPending, setPending] = useState(false)
  const run = async (input: Input) => {
    setPending(true)
    // Spec: signing in and out comes before any session, so it runs unchecked.
    const result = await (app ?? (openApp ??= defineApp())).as(null).run(action, { input, check: false })
    setPending(false)
    return result
  }
  return { isPending, run }
}

function openPage(href: string) {
  window.location.assign(href)
}

type NavSignInProps<User> = {
  session: BackendSession<User>
  /** Where signing in goes, when it stays on this origin: what the server's `signInPage(searchParams)` resolved. */
  next?: string
  /** Asks for a password besides the email. */
  password?: boolean
  /** A full page load of `next` by default, so the server renders the signed-in app. */
  onSignedIn?: (user: User, next: string) => void
  logo?: ReactNode
  /** The catalog's `session.signIn` by default. */
  title?: ReactNode
  description?: ReactNode
  /** Other ways in, under the button. */
  secondary?: ReactNode
  footer?: ReactNode
  headingLevel?: 1 | 2
  as?: "main" | "div"
  className?: string
}

/**
 * The sign-in page of a backend that owns the session: an email (and a password with `password`), checked here first,
 * then posted through `session.signIn`. The backend's field errors show on their fields and a refusal above the
 * form, worded in the `DataLayer`'s language.
 */
function NavSignIn<User>({
  session,
  next = "/",
  password = false,
  onSignedIn,
  title,
  className,
  ...page
}: NavSignInProps<User>) {
  const { errors } = useDataLayer()
  const labels = useLabels(sessionLabelsOf)
  const text = labels
  const signIn = useUnguardedSessionAction(session.signIn)
  const errorText = useErrorText()
  const titleId = useId()
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const [shown, setShown] = useState<SignInErrors>(noErrors)

  const focusFirstInvalid = (fields: SignInErrors["fields"]) => {
    if (fields[SignInField.email] !== undefined) emailRef.current?.focus()
    else if (fields[SignInField.password] !== undefined) passwordRef.current?.focus()
  }

  const show = (found: SignInErrors) => {
    setShown(found)
    focusFirstInvalid(found.fields)
  }

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const address = textOf(values.get(SignInField.email)).trim()
    const secret = textOf(values.get(SignInField.password))
    const missing = {
      ...(address === "" ? { [SignInField.email]: text.emailRequired } : {}),
      ...(password && secret === "" ? { [SignInField.password]: text.passwordRequired } : {}),
    }
    if (Object.keys(missing).length > 0) {
      show({ form: undefined, fields: missing })
      return
    }
    setShown(noErrors)
    const result = await signIn.run({ email: address, ...(password ? { password: secret } : {}) })
    if (!result.ok) {
      const error = errors.classify(result.error)
      show(signInErrors(error, text, errorText(error)))
      return
    }
    ;(
      onSignedIn ??
      ((_user: User, to: string) => {
        openPage(to)
      })
    )(result.value, safeNextPath(next))
  }

  const emailError = shown.fields[SignInField.email]
  const passwordError = shown.fields[SignInField.password]
  return (
    <AuthPage
      {...page}
      className={className}
      title={<span id={titleId}>{title ?? text.signIn}</span>}
      status={signIn.isPending ? "working" : shown.form === undefined ? "idle" : "error"}
      error={shown.form}
      labels={{ working: text.signIn }}
    >
      <form
        noValidate
        data-slot="nav-sign-in"
        aria-labelledby={titleId}
        className="flex flex-col gap-group"
        onSubmit={(event) => void submit(event)}
      >
        <Field name={SignInField.email} invalid={emailError === undefined ? undefined : true}>
          <FieldLabel>{text.email}</FieldLabel>
          <Input
            ref={emailRef}
            type="email"
            autoComplete="email"
            onValueChange={() => {
              setShown(noErrors)
            }}
          />
          <FieldError>{emailError}</FieldError>
        </Field>
        {password ? (
          <Field name={SignInField.password} invalid={passwordError === undefined ? undefined : true}>
            <FieldLabel>{text.password}</FieldLabel>
            <Input
              ref={passwordRef}
              sensitive
              autoComplete="current-password"
              onValueChange={() => {
                setShown(noErrors)
              }}
            />
            <FieldError>{passwordError}</FieldError>
          </Field>
        ) : null}
        <Button type="submit" size="lg" className="w-full" loading={signIn.isPending}>
          {text.signIn}
        </Button>
      </form>
    </AuthPage>
  )
}

type NavSignOutProps<User> = {
  session: BackendSession<User>
  variant?: ButtonProps["variant"]
  size?: Exclude<ButtonProps["size"], "icon">
  className?: string
  /** A full page load of the sign-in page by default. */
  onSignedOut?: (signInPath: string) => void
  /** The catalog's `session.signOut` by default. */
  children?: ReactNode
}

/**
 * Ends the backend's session through `session.signOut` (drafts flush first), then opens the sign-in page. An agent
 * needs a person's approval to press it.
 */
function NavSignOut<User>({
  session,
  onSignedOut,
  children,
  variant = "ghost",
  size,
  className,
}: NavSignOutProps<User>) {
  const { errors } = useDataLayer()
  const labels = useLabels(sessionLabelsOf)
  const signOut = useUnguardedSessionAction(session.signOut)
  const errorText = useErrorText()
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      loading={signOut.isPending}
      data-agent-confirm={labels.signOut}
      render={(part) => <button {...part} data-slot="nav-sign-out" />}
      onClick={async () => {
        const result = await signOut.run(undefined)
        if (!result.ok) {
          toast.error(errorText(errors.classify(result.error)))
          return
        }
        ;(onSignedOut ?? openPage)(session.signInPath)
      }}
    >
      {children ?? labels.signOut}
    </Button>
  )
}

export { NavSignIn, NavSignOut }
export type { NavSignInProps, NavSignOutProps }
