import { lazy } from "react"

import { cooldownCode, jobCode, leaseCode, liveCode, pollCode } from "./async-samples"
import { countdownCode } from "./polling-samples"
import { cooldownExamples, jobExamples, leaseExamples, liveExamples, nowExamples, pollExamples } from "./examples/async"
import { Gallery, LivePreview } from "./gallery"
import { Code, H2, P, Pre, Ul } from "../../docs/prose"

const JobsDemo = lazy(() => import("../../examples/nav-jobs"))

export function AppSdkAsync() {
  return (
    <>
      <H2 id="background-work">Live data and background work</H2>
      <P>
        Back offices wait on servers: a payment that settles after its webhook, an export that takes a minute, a lock on
        the order someone is editing, a code that can&apos;t be sent again yet. These hooks cover each one through the{" "}
        <Code>DataLayer</Code>&apos;s error policy, worded from the catalog&apos;s <Code>work</Code> messages, and safe
        under StrictMode and server rendering.
      </P>
      <H2 id="background-poll">Polling until it&apos;s done</H2>
      <P>
        <Code>usePollUntil</Code> reads until <Code>isDone</Code> says the result is final. Waits grow by{" "}
        <Code>backoff</Code>, reading pauses while the tab is hidden, transient failures retry, and <Code>timeout</Code>{" "}
        gives up after one last read with a worded error. It reports <Code>status</Code>, <Code>data</Code>,{" "}
        <Code>error</Code> and <Code>attempts</Code>, and <Code>cancel</Code> stops it.
      </P>
      <Pre code={pollCode} />
      <Gallery id="background-poll-examples" title="Polling examples" examples={pollExamples} />
      <H2 id="background-lease">Holding a lock</H2>
      <P>
        <Code>useLease</Code> takes a server lock once, renews it with heartbeats that back off on a transient failure,
        and gives it back on unmount, <Code>pagehide</Code>, a new <Code>key</Code> or a sign-out. StrictMode&apos;s
        second mount keeps the same lock instead of ending and taking it again. Losing it is a status, with its reason.
      </P>
      <Pre code={leaseCode} />
      <Gallery id="background-lease-examples" title="Lock examples" examples={leaseExamples} />
      <H2 id="background-cooldown">Clocks and cooldowns</H2>
      <P>
        <Code>useNow</Code> shares one timer per granularity across the page, so a table of 200 countdowns runs one
        interval, and it&apos;s <Code>undefined</Code> on the server so hydration agrees. <Code>useCooldown</Code>{" "}
        counts down to when something may run again: a <Code>Retry-After</Code> header, a body&apos;s{" "}
        <Code>retryAfter</Code> or a Firebase callable&apos;s <Code>details.retryAfter</Code> arrive as the error&apos;s{" "}
        <Code>retryAt</Code>. A countdown to a deadline, like a ticket&apos;s SLA, is <Code>useNow</Code> and{" "}
        <Code>fmt.duration</Code>: &quot;1h 29m left&quot;, then overdue in words and a destructive tone. The
        registry&apos;s <Code>TimeLeft</Code> is the same as a component; <Code>smallestUnit=&quot;minute&quot;</Code>{" "}
        keeps whole minutes to the end for an SLA that never shows seconds.
      </P>
      <Pre code={cooldownCode} />
      <Pre code={countdownCode} />
      <Gallery id="background-now-examples" title="Clock examples" examples={nowExamples} />
      <Gallery id="background-cooldown-examples" title="Cooldown examples" examples={cooldownExamples} />
      <H2 id="background-live">Live data</H2>
      <P>
        <Code>defineLive</Code> takes a push source (Firestore&apos;s <Code>onSnapshot</Code>, an{" "}
        <Code>EventSource</Code>, a WebSocket) and writes its changes into the resource&apos;s cache;{" "}
        <Code>useLive</Code> keeps it open while a component shows, one subscription for all of them.
      </P>
      <Ul>
        <li>A changed row updates in place wherever it shows.</li>
        <li>
          Lists and counts reload as a background refresh would: a list under <Code>NewRows.hold</Code> keeps a new row
          behind its &quot;1 new row&quot; button instead of moving, and the nav&apos;s counts follow.
        </li>
        <li>
          A failure is <Code>LiveStatus.error</Code> with its reason, never a spinner for ever; it subscribes again with
          backoff, or as soon as the browser is back online.
        </li>
      </Ul>
      <Pre code={liveCode} />
      <Gallery id="background-live-examples" title="Live data examples" examples={liveExamples} />
      <H2 id="background-jobs">Server jobs</H2>
      <P>
        <Code>defineJob</Code> describes a long job: <Code>start</Code> gives its id, <Code>status</Code> is polled for
        progress, <Code>cancel</Code> stops it and <Code>result</Code> reads what it made. The running ids stay in the
        tab&apos;s <Code>sessionStorage</Code>, so a reload follows them again. An action starts one from its{" "}
        <Code>run</Code>, and the <Code>NavJobs</Code> block shows the runs with their progress, Cancel and Download,
        with a toast when one ends.
      </P>
      <Pre code={jobCode} />
      <LivePreview label="Background jobs preview">
        <JobsDemo />
      </LivePreview>
      <Gallery id="background-jobs-examples" title="Job examples" examples={jobExamples} />
    </>
  )
}
