import { Code, CodeBlock } from "@/components/ui/code-block"
import { Link } from "@/components/ui/link"
import { SectionHeading } from "@/components/ui/section-heading"
import { Step, Steps } from "@/components/ui/steps"

import { InstallTabs } from "../docs/install-tabs"
import { registryUrl } from "../release"
import { linkTo } from "../router"
import { shadcnAdd } from "../package-manager"

const stylesheet = `@layer ui-sdk;
@import "tailwindcss";`

function Install() {
  return (
    <section aria-labelledby="install-title" className="flex flex-col gap-section py-section">
      <SectionHeading
        headingId="install-title"
        eyebrow="Install"
        title="Source in your repo, in three steps."
        description="shadcn copies each component into your project, so you own the code. Pick your package manager once; every install command on the site follows it."
      />
      <Steps aria-label="Install steps">
        <Step
          title="Add the registry"
          description="Writes the @eskais namespace into the components.json of shadcn init. The URL pins a release tag, so installs repeat."
        >
          <InstallTabs
            command={(manager) => `${manager.dlx} shadcn@latest registry add "@eskais=${registryUrl}"`}
            className="flex-1"
          />
        </Step>
        <Step
          title="Declare the UI SDK layer"
          description="First line of your global stylesheet, so your styles win over UI SDK's behaviour CSS."
        >
          <CodeBlock code={stylesheet} language="css" title="app.css" className="flex-1" />
        </Step>
        <Step
          title="Add components"
          description="Dependencies come along: utils and every part a component is built from. Add the theme and a font once."
        >
          <InstallTabs
            command={(manager) => shadcnAdd(manager.name, "@eskais/theme @eskais/font-geist @eskais/button")}
            className="flex-1"
          />
        </Step>
      </Steps>
      <p className="text-body text-muted-foreground">
        Then add the{" "}
        <Link variant="inline" {...linkTo("/docs/installation#lint")}>
          lint rules
        </Link>{" "}
        (<Code>@eskais/lint-rules</Code>), the{" "}
        <Link variant="inline" {...linkTo("/docs/agent-skills")}>
          agent skills
        </Link>{" "}
        for your coding agent, and <Code>@eskais/mockup</Code> from npm to sketch screens as offline{" "}
        <Link variant="inline" {...linkTo("/docs/mockups")}>
          mockups
        </Link>{" "}
        of your own components. The setup prompt above does all of it.
      </p>
    </section>
  )
}

export { Install }
