import type { DetailOptions, ResolvedDetail } from "./resource-types.ts"
import type { ResourceTexts } from "./resource-texts.ts"

export function resolveDetail<T>(declared: DetailOptions<T>, texts: ResourceTexts): ResolvedDetail<T> {
  return {
    tabs: (declared.tabs ?? []).map((tab) => ({
      id: tab.id,
      label: texts.text(tab.label) ?? texts.own(`tabs.${tab.id}`) ?? tab.id,
      content: tab.content,
    })),
    sections: (declared.sections ?? []).map((section) => {
      const heading = texts.text(section.title) ?? texts.own(`sections.${section.id}`)
      return {
        id: section.id,
        ...(heading === undefined ? {} : { title: heading }),
        ...(section.fields ? { fields: section.fields } : {}),
        ...(section.content ? { content: section.content } : {}),
      }
    }),
    ...(declared.aside ? { aside: declared.aside } : {}),
    editable: declared.editable === true,
    ...(declared.primary === undefined ? {} : { primary: declared.primary }),
  }
}
