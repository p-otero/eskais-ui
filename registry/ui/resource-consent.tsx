"use client"

import { ConsentIssue, type Consent } from "@eskais/app-sdk"
import { RichText, useDataLayer } from "@eskais/app-sdk/react"
import type { ComponentProps, ReactNode } from "react"

import { Checkbox, CheckboxIndicator } from "@/components/ui/checkbox"
import { FormField } from "@/components/ui/form"
import type { FormIssue } from "@/components/ui/form-messages"
import { Link } from "@/components/ui/link"

type ConsentCheckboxProps = Omit<ComponentProps<typeof Checkbox>, "checked" | "onCheckedChange"> & {
  consent: Consent
  checked?: unknown
  onCheckedChange?: (record: unknown) => void
}

/** A checkbox whose value is a consent's record: checking it records the version and the time. */
function ConsentCheckbox({ consent, checked, onCheckedChange, ...props }: ConsentCheckboxProps) {
  return (
    <Checkbox
      {...props}
      data-consent={consent.document}
      data-consent-version={consent.version}
      checked={consent.isAccepted(checked)}
      onCheckedChange={(next) => onCheckedChange?.(next === true ? consent.accept() : null)}
    >
      <CheckboxIndicator />
    </Checkbox>
  )
}

type ConsentFieldProps = {
  consent: Consent
  /** The form field; the consent's own `field` by default. */
  name?: string
  description?: ReactNode
  showVersion?: boolean
  className?: string
}

/**
 * A versioned legal acceptance inside a `Form`, worded by the catalog's `consent.accept`, that submits
 * `{ document, version, acceptedAt }`. Validate its field with `consent.schema`; a required one refuses to submit
 * unchecked with the catalog's `consent.required`.
 */
function ConsentField({
  consent,
  name = consent.field,
  description,
  showVersion = false,
  className,
}: ConsentFieldProps) {
  const { labels, locale } = useDataLayer()
  const title = consent.title(locale)
  const messages = (issue: FormIssue) =>
    issue.code === ConsentIssue.required ? labels.consent.required(title) : undefined
  return (
    <FormField
      name={name}
      bind="checked"
      required={consent.required}
      messages={messages}
      className={className}
      label={<RichText text={labels.consent.accept(title)} tags={{ link: <Link href={consent.href} newTab /> }} />}
      description={
        showVersion ? (
          <>
            {description}
            {description === undefined ? null : " "}
            {labels.consent.version(consent.version)}
          </>
        ) : (
          description
        )
      }
    >
      <ConsentCheckbox consent={consent} />
    </FormField>
  )
}

export { ConsentCheckbox, ConsentField }
export type { ConsentCheckboxProps, ConsentFieldProps }
