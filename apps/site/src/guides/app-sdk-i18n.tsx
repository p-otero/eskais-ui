import { AppSdkI18n } from "./app-sdk/i18n"
import { AppSdkDemoLink } from "./app-sdk/areas"
import { Article, DocTitle } from "../docs/prose"

export default function AppSdkI18nGuide() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Languages and formatting"
        description="The shipped catalogs, your own words over them, strict catalogs the compiler checks, and dates and money in one zone."
      />
      <AppSdkDemoLink />
      <AppSdkI18n />
    </Article>
  )
}
