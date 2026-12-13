import { defineApp } from "@eskais/app-sdk"

import { locales } from "./messages"
import { nav } from "./nav"
import { permissions } from "./permissions"
import { resources } from "./resources"

export const app = defineApp({ resources, nav, permissions, i18n: locales })
