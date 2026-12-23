import { Code, CodeBlock } from "@/components/ui/code-block"
import { Link } from "@/components/ui/link"
import { Step, Steps } from "@/components/ui/steps"

import { InstallTabs } from "../docs/install-tabs"
import { linkTo } from "../router"
import { shadcnAdd, shadcnRegistryAdd } from "../package-manager"

const stylesheet = `@layer ui-sdk;
@import "tailwindcss";`

function Install() {
  return (
    <div className="flex flex-col gap-group">
      <p className="max-w-2xl text-body text-pretty text-muted-foreground">
        Three steps after <Code>shadcn init</Code>, once the package manager saves exact versions and tsconfig.json has
        an <Code>@/</Code> alias (the{" "}
        <Link
          variant="plain"
          className="text-foreground underline decoration-border hover:decoration-foreground"
          {...linkTo("/docs/installation#exact-pins")}
        >
          installation guide
        </Link>{" "}
        has both, and the appearance setup). shadcn copies each component into your project, so you own the code. Pick
        your package manager once; every install command on the site follows it.
      </p>
      <Steps aria-label="Install steps">
        <Step
          title="Add the registry"
          description="Writes the @eskais namespace into the components.json of shadcn init. The URL pins a release tag, so installs repeat."
        >
          <InstallTabs wrap command={(manager) => shadcnRegistryAdd(manager.name)} className="flex-1" />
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
            wrap
            command={(manager) => shadcnAdd(manager.name, "@eskais/theme @eskais/font-geist @eskais/button")}
            className="flex-1"
          />
        </Step>
      </Steps>
      <p className="text-body text-muted-foreground">
        Then add the{" "}
        <Link
          variant="plain"
          className="text-foreground underline decoration-border hover:decoration-foreground"
          {...linkTo("/docs/installation#lint")}
        >
          lint rules
        </Link>{" "}
        (<Code>@eskais/lint-rules</Code>), the{" "}
        <Link
          variant="plain"
          className="text-foreground underline decoration-border hover:decoration-foreground"
          {...linkTo("/docs/agent-skills")}
        >
          agent skills
        </Link>{" "}
        for your coding agent, and <Code>@eskais/mockup</Code> from npm to sketch screens as offline{" "}
        <Link
          variant="plain"
          className="text-foreground underline decoration-border hover:decoration-foreground"
          {...linkTo("/docs/mockups")}
        >
          mockups
        </Link>{" "}
        of your own components. The setup prompt does all of it.
      </p>
    </div>
  )
}

export { Install }
