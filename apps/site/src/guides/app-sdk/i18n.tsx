import { i18nCheckCode, messagesJson, nextIntl, plainLocale, shippedJson, strictLocale } from "../app-sdk-samples"
import { formatExamples, localeExamples } from "./examples/i18n"
import { Gallery } from "./gallery"
import { appLocalesCode, localeProviderCode, requestLocaleCode } from "./i18n-samples"
import { formatCode } from "./session-samples"
import { Code, DocTable, H2, P, Pre } from "../../docs/prose"

export function AppSdkI18n() {
  return (
    <>
      <H2 id="i18n">Languages</H2>
      <P>
        The package ships ICU MessageFormat catalogs, <Code>@eskais/app-sdk/locales/en.json</Code>, <Code>es.json</Code>
        , <Code>fr.json</Code>, <Code>de.json</Code> and <Code>pt.json</Code> (European Portuguese): every generic text,
        with plurals and the resource&apos;s grammatical gender. Your own resources need no text in their definitions:
        their key and field names are the message keys.
      </P>
      <P>
        The French, German and Portuguese catalogs are in beta: no native speaker has reviewed them yet, so their
        wording may change. Their keys are stable. English and Spanish aren&apos;t in beta.
      </P>
      <Pre code={shippedJson} language="json" title="@eskais/app-sdk/locales/es.json (excerpt)" />
      <DocTable
        label="Message keys by convention"
        head={["Key", "What it names"]}
        rows={[
          [<Code key="k">resources.orders.one / other / gender</Code>, "the resource, and which gender branch agrees"],
          [
            <Code key="k">resources.orders.fields.placedAt</Code>,
            "a column, field or filter; a nested object takes its label from label",
          ],
          [
            <Code key="k">resources.orders.values.status.pending</Code>,
            "an enum value in pills, badges, radios and filters",
          ],
          [<Code key="k">resources.orders.actions.cancel</Code>, "the action orders.cancel"],
          [<Code key="k">resources.orders.tabs.tracking</Code>, "a tab, or a section, of the record page"],
        ]}
      />
      <P>
        A string in a definition still wins. Any text of a <Code>define…</Code> (a label, a confirmation, a toast, a
        refusal&apos;s reason, a nav group) can be <Code>msg(&quot;key&quot;)</Code> or a function of <Code>t</Code>,
        worded at render in the <Code>DataLayer</Code>&apos;s language. Without a translation library, merge your JSON
        over the shipped one with <Code>defineLocale</Code>:
      </P>
      <Pre code={messagesJson} language="json" title="messages/es.json" />
      <Pre code={plainLocale} />
      <P>
        Reuse the shipped words instead of adding keys. A field&apos;s label falls back from{" "}
        <Code>resources.orders.fields.status</Code> to the schema&apos;s title, then to the shared{" "}
        <Code>fields.status</Code>: the catalogs word the fields most resources have (<Code>name</Code>,{" "}
        <Code>email</Code>, <Code>status</Code>, <Code>createdAt</Code>, <Code>updatedAt</Code>…, listed by{" "}
        <Code>stdField</Code>), so a resource words only the ones that differ. Actions and answers have typed keys:{" "}
        <Code>msg(std.save)</Code>, <Code>t(std.cancel)</Code>, <Code>std.retry</Code>, and <Code>stdState.open</Code>{" "}
        where a state reads differently from its verb.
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
      <P>
        <Code>defineLocale.strict</Code> makes a catalog that misses a key a type error, including each field and enum
        value of the resources you give it.
      </P>
      <Pre code={strictLocale} />
      <Gallery id="i18n-examples" title="Locale examples" examples={localeExamples} />

      <H2 id="locale-provider">The app&apos;s language</H2>
      <P>
        The language is the app&apos;s. <Code>defineLocales</Code> names the languages it ships once, and the{" "}
        <Code>LocaleProvider</Code> or the <Code>DataLayer</Code> takes them as <Code>locales</Code>: every definition,
        method and block then speaks the current one, and app code never passes a locale. <Code>nextLocale</Code>{" "}
        resolves it on the server once per request: the profile&apos;s after sign-in, the cookie a choice left before
        it, then <Code>Accept-Language</Code>. The server and the browser render with the same code, so the text matches
        on hydration, and <Code>NavLocale</Code> or <Code>useLocales().set</Code> switches it without a reload. A page
        with no session takes the <Code>LocaleProvider</Code> alone; <Code>useText</Code> reads either.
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
