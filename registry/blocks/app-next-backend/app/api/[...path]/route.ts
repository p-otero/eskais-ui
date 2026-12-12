import { backendProxy } from "@eskais/app-sdk/next/server"

import { backendUrl } from "../../../admin/server-backend"

export const { GET, POST, PUT, PATCH, DELETE } = backendProxy({
  baseUrl: backendUrl,
})
