import { data } from "@eskais/app-sdk"

import { text } from "@/components/ui/field-text"
import { number } from "@/components/ui/field-number"
import { money } from "@/components/ui/field-money"
import { date } from "@/components/ui/field-date"
import { datetime } from "@/components/ui/field-datetime"
import { time } from "@/components/ui/field-time"
import { duration } from "@/components/ui/field-duration"
import { color } from "@/components/ui/field-color"
import { tags } from "@/components/ui/field-tags"
import { recurrence } from "@/components/ui/field-recurrence"
import { choice } from "@/components/ui/field-choice"
import { flag } from "@/components/ui/field-flag"
import { file } from "@/components/ui/field-file"
import { image } from "@/components/ui/field-image"
import { relation } from "@/components/ui/field-relation"
import { lines } from "@/components/ui/field-lines"
import { group } from "@/components/ui/field-group"
import { relationTo } from "@/components/ui/field-relation-to"

// Perf: each name comes from its own module, so a screen's JavaScript has only the kinds its resources use.
// Workaround: shadcn adds the file extension to `import … from` and not to `export … from`.
export {
  text,
  number,
  money,
  date,
  datetime,
  time,
  duration,
  color,
  tags,
  recurrence,
  choice,
  flag,
  file,
  image,
  relation,
  lines,
  group,
  relationTo,
  data,
}
