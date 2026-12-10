import { ArrowRightIcon } from "lucide-react"

import { ButtonLink } from "@/components/ui/button-link"
import { CodeBlock } from "@/components/ui/code-block"
import { SectionHeading } from "@/components/ui/section-heading"

import tsxDark from "../guides/mockups/tsx-dark.webp"
import tsxLight from "../guides/mockups/tsx-light.webp"
import { version } from "../release"
import { followTo } from "../router"

const brief = `Mock up an API keys screen: a page header with an action; Active and Revoked tabs with counts; a six-column table with scope badges and a row menu; a create-key dialog with required-name validation, scope checkboxes, an expiry select and a show-once key with Copy; a revoke confirmation dialog that moves rows between tabs; an empty state; light and dark from prefers-color-scheme.`

const commands = `npm install -D -E @eskais/mockup@${version}
npx eskais-mockup validate api-keys`

const captures = [
  {
    scheme: "Light",
    src: tsxLight,
    alt: "The API keys screen built from Eskais UI components in light mode: a page header with Create key, Active and Revoked tabs, and a card with a table of four keys, scope badges and row menus.",
  },
  {
    scheme: "Dark",
    src: tsxDark,
    alt: "The same API keys screen in dark mode.",
  },
]

function Mockup() {
  return (
    <section aria-labelledby="mockup-title" className="flex flex-col gap-section py-section">
      <SectionHeading
        headingId="mockup-title"
        eyebrow="Mockups"
        title="Ask for a screen, review it before anyone builds it."
        description="The mockup CLI builds a screen your agent writes as TSX, with your project's own components and fixture data, into one offline page, and checks it. What the project can't build yet is listed, not faked."
      />
      <div className="grid grid-cols-5 gap-section max-lg:grid-cols-1">
        <div className="col-span-2 flex flex-col gap-group max-lg:col-span-1">
          <CodeBlock
            code={brief}
            language="plaintext"
            title="Brief, as the benchmark summarises it"
            wrap
            labels={{ copy: "Copy brief" }}
          />
          <CodeBlock code={commands} language="bash" title="Terminal" wrap />
          <ButtonLink variant="outline" className="group self-start" {...followTo("/docs/mockups")}>
            How mockups work
            <ArrowRightIcon className="transition-transform rtl:-scale-x-100 duration-micro ease-standard group-hover:translate-x-0.5" />
          </ButtonLink>
        </div>
        <div className="col-span-3 flex flex-col gap-group max-lg:col-span-1">
          {captures.map((capture) => (
            <figure key={capture.scheme} className="flex min-w-0 flex-col gap-items">
              <img
                src={capture.src}
                alt={capture.alt}
                width={1200}
                height={458}
                loading="lazy"
                decoding="async"
                className="h-auto w-full rounded-surface border bg-card"
              />
              <figcaption className="text-caption text-muted-foreground">
                {capture.scheme}: the page the CLI built from that brief, captured in the 2026-11-17 benchmark.
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}

export { Mockup }
