import {
  i18nCheckCode,
  messagesJson,
  nextIntl,
  plainLocale,
  shippedJson,
  translateCode,
  wordsCode,
} from "../app-sdk-samples"
import { formatExamples, localeExamples } from "./examples/i18n"
import { Gallery } from "./gallery"
import {
  appLocalesCode,
  localeProviderCode,
  namesFromKeyCode,
  namesWrittenCode,
  requestLocaleCode,
} from "./i18n-samples"
import { formatCode } from "./session-samples"
import { Code, DocTable, H2, P, Pre } from "../../docs/prose"

export function AppSdkI18n() {
  return (
    <>
      <H2 id="i18n">Languages</H2>
      <P>
        Write each word where you declare what it names: a field&apos;s <Code>label</Code>, a resource&apos;s{" "}
        <Code>one</Code> and <Code>other</Code>, an action&apos;s <Code>label</Code>, a refusal&apos;s{" "}
        <Code>reason</Code>. That is the app&apos;s source language. A screen&apos;s own sentences go in{" "}
        <Code>defineWords</Code>, and <Code>useText</Code> reads them. A sentence with a placeholder is a call with its
        values; one without is the value.
      </P>
      <P>
        In English a resource can leave out <Code>one</Code> and <Code>other</Code>, both or neither: its key says them.
      </P>
      <Pre code={namesFromKeyCode} />
      <P>
        Irregular plurals (<Code>people</Code>) and any other language need them written, since a key has no accents and
        follows English&apos;s rules. <Code>app-sdk check</Code> warns of a resource that would show its key&apos;s
        words in another language.
      </P>
      <Pre code={namesWrittenCode} />
      <Pre code={wordsCode} />
      <P>
        Another language gives one <Code>translate</Code> per definition, and its locale says which file has each
        one&apos;s words. They load with the language, not with the app. The compiler asks for every word and every
        placeholder, so a language can&apos;t fall behind.
      </P>
      <Pre code={translateCode} />
      <Gallery id="i18n-examples" title="Locale examples" examples={localeExamples} />

      <H2 id="package-words">The package&apos;s words</H2>
      <P>
        Buttons, empty states, errors and confirmations are the package&apos;s: ICU MessageFormat catalogs,{" "}
        <Code>@eskais/app-sdk/locales/en.json</Code>, <Code>es.json</Code>, <Code>fr.json</Code>, <Code>de.json</Code>{" "}
        and <Code>pt.json</Code> (European Portuguese), with plurals and the resource&apos;s grammatical gender.
      </P>
      <P>
        The French, German and Portuguese catalogs are in beta: no native speaker has reviewed them yet, so their
        wording may change. Their keys are stable. English and Spanish aren&apos;t in beta.
      </P>
      <Pre code={shippedJson} language="json" title="@eskais/app-sdk/locales/es.json (excerpt)" />
      <P>
        To say one of them another way, put it in the locale&apos;s <Code>messages</Code>, for the whole app or for one
        resource. Yours win:
      </P>
      <DocTable
        label="Message keys by convention"
        head={["Key", "What it changes"]}
        rows={[
          [<Code key="k">resources.orders.create</Code>, "the New button, when “New order” doesn't fit"],
          [<Code key="k">resources.orders.notFound</Code>, "a record that isn't there"],
          [<Code key="k">resources.orders.confirmRemove</Code>, "the delete confirmation"],
          [<Code key="k">resources.orders.gender</Code>, "the gender the package's sentences agree with"],
          [<Code key="k">errors.codes.card_declined</Code>, "a backend's error code, for any resource"],
        ]}
      />
      <Pre code={messagesJson} language="json" title="messages/en.json" />
      <Pre code={plainLocale} />
      <P>
        Your own controls can reuse them: <Code>t(std.save)</Code>, <Code>t(std.cancel)</Code>,{" "}
        <Code>t(std.retry)</Code>, and <Code>stdState.open</Code> where a state reads differently from its verb. An app
        that keeps its words in JSON already can go on: <Code>msg(&quot;orders.title&quot;)</Code> names a message of
        the catalog wherever a definition takes a text.
      </P>
      <P>
        <Code>app-sdk i18n check</Code> keeps the catalogs in step, offline and the same on every run, for CI: it fails
        on a key one language lacks, a key the code uses that no catalog has, ICU syntax and placeholders that differ,
        and warns about keys that repeat a shipped word or a short text worded twice.
      </P>
      <Pre code={i18nCheckCode} language="bash" title="Terminal" />
      <P>
        With next-intl, put the shipped catalog under a namespace and yours over it, then hand <Code>fromNextIntl</Code>{" "}
        the translator, in the browser and on the server (titles from <Code>generateMetadata</Code>).{" "}
        <Code>fromI18next(i18n)</Code> (with <Code>i18next-icu</Code>) and <Code>fromIntl(intl)</Code> (FormatJS, flat
        keys from <Code>flattenCatalog</Code>) work the same way; none depends on its library.
      </P>
      <Pre code={nextIntl} />
      <H2 id="locale-provider">The app&apos;s language</H2>
      <P>
        The language is the app&apos;s. <Code>defineApp</Code> names the languages it ships once, the default first, the{" "}
        <Code>LocaleProvider</Code> takes them as <Code>locales={"{app.locales}"}</Code> and the <Code>DataLayer</Code>{" "}
        given the app reads them itself: every definition, method and block then speaks the current one, and app code
        never passes a locale. <Code>nextLocale</Code> resolves it on the server once per request: the profile&apos;s
        after sign-in, the cookie a choice left before it, then <Code>Accept-Language</Code>. The server and the browser
        render with the same code, so the text matches on hydration, and <Code>NavLocale</Code> or{" "}
        <Code>useLocales().set</Code> switches it without a reload. A page with no session takes the{" "}
        <Code>LocaleProvider</Code> alone; <Code>useText</Code> reads either.
      </P>
      <Pre code={appLocalesCode} />
      <Pre code={requestLocaleCode} />
      <Pre code={localeProviderCode} />

      <H2 id="formatting">Formatting</H2>
      <P>
        <Code>useFormat()</Code> and <Code>format(locale)</Code> format dates, times, relative times, durations,
        numbers, currencies, percents, file sizes and lists with <Code>Intl</Code>, in the language and time zone of the{" "}
        <Code>Locale</Code> (<Code>defineLocale(code, {"{ timeZone }"})</Code>, <Code>fromNextIntl</Code>) or the{" "}
        <Code>DataLayer</Code>&apos;s <Code>timeZone</Code>; <Code>UTC</Code> without one, never the runtime&apos;s, so
        the server and the browser print the same text. A relative time depends on when it renders: until the page has
        hydrated <Code>useFormat</Code> prints the date, then the words. <Code>fmt.duration(ms)</Code> writes &quot;1h
        29m&quot; through <Code>Intl.DurationFormat</Code>, or the same CLDR units where the runtime lacks it.
        Messages&apos; <Code>{"{d, date}"}</Code> use the same zone.
      </P>
      <Pre code={formatCode} />
      <Gallery id="formatting-examples" title="Formatting examples" examples={formatExamples} />
    </>
  )
}
