import { defineUpload, UploadTransportKind, type UploadSendContext } from "@eskais/app-sdk"
import { useState } from "react"

import { ResourceUpload } from "@/components/ui/resource-upload"

import { Backoffice } from "./app-sdk-backoffice"

function sendSlowly(file: File, { onProgress, signal }: UploadSendContext) {
  return new Promise<string>((resolve, reject) => {
    let sent = 0
    const timer = setInterval(() => {
      sent = Math.min(file.size, sent + Math.max(1, file.size / 20))
      onProgress(sent, file.size)
      if (sent < file.size) return
      clearInterval(timer)
      resolve(URL.createObjectURL(file))
    }, 100)
    signal.addEventListener("abort", () => {
      clearInterval(timer)
      reject(new DOMException("Aborted", "AbortError"))
    })
  })
}

const invoices = defineUpload<string>({
  accept: [".pdf", "image/*"],
  maxSize: 5_000_000,
  maxFiles: 3,
  transport: { kind: UploadTransportKind.custom, send: sendSlowly },
})

function Invoices() {
  const [value, setValue] = useState<unknown>([])
  return <ResourceUpload upload={invoices} value={value} onValueChange={setValue} label="Invoices" multiple />
}

export default function ResourceUploadDemo() {
  return <Backoffice>{() => <Invoices />}</Backoffice>
}
