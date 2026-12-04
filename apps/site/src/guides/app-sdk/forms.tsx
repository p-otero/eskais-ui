import { lazy } from "react"

import { capabilityCode, consentCode, draftGuard, flowCode, flowScreen } from "./forms-samples"
import { capabilityExamples, consentExamples, draftExamples, flowExamples } from "./examples/forms"
import { Gallery, LivePreview } from "./gallery"
import { Code, H2, H3, P, Pre, Ul } from "../../docs/prose"

const FlowDemo = lazy(() => import("../../examples/resource-flow"))
const ConsentDemo = lazy(() => import("../../examples/resource-consent"))

export function AppSdkForms() {
  return (
    <>
      <H2 id="drafts">Unsaved changes</H2>
      <P>
        A draft remembers what someone typed and asks before it&apos;s lost. With <Code>guard</Code>, leaving through
        the <Code>DataLayer</Code>
        &apos;s router (TanStack Router, the hash and history routers, Next.js through <Code>useNextRouter</Code>) asks
        with <Code>useDialogs</Code>
        &apos; confirm in the catalog&apos;s words, and closing the tab asks the browser. <Code>flushOn</Code> saves at
        once when the person goes back, changes route, is signed out (an idle logout no longer throws the input away) or
        leaves the page. Saves run one at a time, the latest after the one in flight, and none when nothing changed;{" "}
        <Code>status</Code> says where they are.
      </P>
      <Pre code={draftGuard} />
      <Gallery id="drafts-examples" title="Draft examples" examples={draftExamples} />

      <H2 id="flows">Multi-step flows</H2>
      <P>
        <Code>defineFlow</Code> is a wizard over one schema. Each step checks only its own fields, then its async{" "}
        <Code>guard</Code>, which can refuse with a reason from the catalog; <Code>skip</Code> leaves a step out by the
        values. Back and Next keep every value, the progress is a draft (a reload resumes it, leaving a begun flow asks
        first) and <Code>complete</Code> parses everything before <Code>onComplete</Code>.
      </P>
      <Pre code={flowCode} />
      <P>
        The <Code>resource-flow</Code> block renders it with the form components: a progress list, one step&apos;s
        fields, the guard&apos;s refusal under them, and a notice with Start over when progress resumed.
      </P>
      <Pre code={flowScreen} />
      <Ul>
        <li>
          Agents call <Code>next</Code>, <Code>back</Code>, <Code>goTo</Code> and <Code>complete</Code> on the
          flow&apos;s group. A move that can&apos;t happen fails with why:{" "}
          <Code>next isn&apos;t available: email: …</Code> for an invalid step,{" "}
          <Code>next was refused: This email is already registered.</Code> for a guard.
        </li>
        <li>
          Give <Code>progressKey</Code> (or <Code>useFlow</Code>&apos;s <Code>key</Code>) the user&apos;s id so two
          people on one browser don&apos;t share progress, and list a password in <Code>forget</Code>.
        </li>
      </Ul>
      <LivePreview label="Sign-up flow preview">
        <FlowDemo />
      </LivePreview>
      <Gallery id="flows-examples" title="Flow examples" examples={flowExamples} />

      <H2 id="capabilities">Capabilities</H2>
      <P>
        A permission says who may; a capability says whether the record or the app lets it happen now: an invoice needs
        the customer&apos;s tax id, a prescription a verified registration. <Code>defineCapability</Code> asks its{" "}
        <Code>permission</Code> first, then <Code>requires</Code>, and gives <Code>{"{ enabled, reason }"}</Code> for a
        button and its tooltip. An action&apos;s <Code>capabilities</Code> turn it off with the reason in tables,
        records and the palette, and an agent&apos;s call fails with it.
      </P>
      <Pre code={capabilityCode} />
      <Gallery id="capabilities-examples" title="Capability examples" examples={capabilityExamples} />

      <H3 id="consent">Legal consent</H3>
      <P>
        <Code>defineConsent</Code> is a versioned acceptance. The <Code>resource-consent</Code> block&apos;s{" "}
        <Code>ConsentField</Code> renders a checkbox whose label links the document inside the sentence each language
        writes (<Code>RichText</Code> reads the <Code>&lt;link&gt;</Code> tag), submits{" "}
        <Code>{"{ document, version, acceptedAt }"}</Code>, and a required one keeps the form from submitting unchecked.
        A flow step takes it in <Code>consents</Code>.
      </P>
      <Pre code={consentCode} />
      <LivePreview label="Consent preview">
        <ConsentDemo />
      </LivePreview>
      <Gallery id="consent-examples" title="Consent examples" examples={consentExamples} />
    </>
  )
}
