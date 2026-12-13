import type { CallContext } from "../core/contracts.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { HttpMethod } from "../services/rest-service.ts"
import { UploadAuth } from "./request.ts"
import {
  UploadTransportKind,
  type CustomTransport,
  type MultipartTransport,
  type MultipartValue,
  type RawTransport,
  type SignedPostTransport,
  type SignedUrlTransport,
  type UploadTransportContext,
} from "./transport.ts"

/** A transport with its `send`, as every factory returns it. */
export type Sending<Ref> = { send(file: File, context: UploadTransportContext): Promise<Ref> }

/** A transport's options: everything but the `kind` its factory sets and the `send` it makes. */
export type TransportOptions<T> = Omit<T, "kind" | "send">

export const callOf = (context: CallContext): CallContext => ({
  signal: context.signal,
  session: context.session,
  idempotencyKey: context.idempotencyKey,
})

/** Later sets win, whatever the case of a name: two spellings of one header would reach the server joined. */
export function mergeHeaders(...sets: readonly (Readonly<Record<string, string>> | undefined)[]) {
  const merged = new Map<string, [string, string]>()
  for (const set of sets)
    for (const [name, value] of Object.entries(set ?? {})) merged.set(name.toLowerCase(), [name, value])
  return Object.fromEntries(merged.values())
}

export const typeHeader = (file: File): Record<string, string> =>
  file.type === "" ? {} : { "content-type": file.type }

const azureHost = /\.blob\.core\.windows\.net$/iu

// Spec: Azure's Put Blob refuses a request without `x-ms-blob-type`.
function azureHeader(url: string): Record<string, string> {
  try {
    return azureHost.test(new URL(url).hostname) ? { "x-ms-blob-type": "BlockBlob" } : {}
  } catch {
    return {}
  }
}

const authOf = (auth: UploadAuth | undefined) => (auth === undefined ? {} : { auth })

const urlOf = (url: string | ((file: File, target: unknown) => string), file: File, target: unknown) =>
  isFunction(url) ? url(file, target) : url

export async function sendSignedUrl<Ref>(
  transport: TransportOptions<SignedUrlTransport<Ref>>,
  file: File,
  context: UploadTransportContext,
): Promise<Ref> {
  const call = callOf(context)
  const target = await transport.sign(file, call)
  const method = target.method ?? HttpMethod.put
  const response = await context.request({
    method,
    url: target.url,
    body: file,
    headers: mergeHeaders(typeHeader(file), method === HttpMethod.put ? azureHeader(target.url) : {}, target.headers),
    auth: UploadAuth.none,
  })
  return transport.complete ? transport.complete(target, { response, file }, call) : target.ref
}

export async function sendSignedPost<Ref>(
  transport: TransportOptions<SignedPostTransport<Ref>>,
  file: File,
  context: UploadTransportContext,
): Promise<Ref> {
  const call = callOf(context)
  const target = await transport.sign(file, call)
  const form = new FormData()
  for (const [name, value] of Object.entries(target.fields)) form.append(name, value)
  // Spec: S3 ignores every field after the file.
  form.append(target.field ?? "file", file, file.name)
  const response = await context.request({
    method: HttpMethod.post,
    url: target.url,
    body: form,
    auth: UploadAuth.none,
  })
  return transport.complete ? transport.complete(target, { response, file }, call) : target.ref
}

function appendPart(form: FormData, name: string, value: MultipartValue) {
  if (isString(value)) form.append(name, value)
  else if (value instanceof Blob) form.append(name, value)
  else if (isRecord(value)) form.append(name, new Blob([JSON.stringify(value.json)], { type: "application/json" }))
}

export async function sendMultipart<Ref>(
  transport: TransportOptions<MultipartTransport<Ref>>,
  file: File,
  context: UploadTransportContext,
): Promise<Ref> {
  const form = new FormData()
  for (const [name, value] of Object.entries(transport.fields?.(file, context.target) ?? {}))
    appendPart(form, name, value)
  form.append(transport.field ?? "file", file, file.name)
  const response = await context.request({
    method: transport.method ?? HttpMethod.post,
    url: urlOf(transport.url, file, context.target),
    body: form,
    headers: (await transport.headers?.(callOf(context), file)) ?? {},
    ...authOf(transport.auth),
  })
  return transport.read(response.body, file)
}

export async function sendRaw<Ref>(
  transport: TransportOptions<RawTransport<Ref>>,
  file: File,
  context: UploadTransportContext,
): Promise<Ref> {
  const response = await context.request({
    method: transport.method ?? HttpMethod.put,
    url: urlOf(transport.url, file, context.target),
    body: file,
    headers: mergeHeaders(typeHeader(file), await transport.headers?.(callOf(context), file)),
    ...authOf(transport.auth),
  })
  return transport.read(response.body, file)
}

/** A presigned `PUT` (S3, R2, GCS V4, Azure SAS, Supabase's signed upload URL), with progress. */
export function signedUrlTransport<Ref>(
  options: TransportOptions<SignedUrlTransport<Ref>>,
): SignedUrlTransport<Ref> & Sending<Ref> {
  return {
    ...options,
    kind: UploadTransportKind.signedUrl,
    send: (file, context) => sendSignedUrl(options, file, context),
  }
}

/** An S3 or R2 presigned POST policy: the signed fields, then the file. */
export function signedPostTransport<Ref>(
  options: TransportOptions<SignedPostTransport<Ref>>,
): SignedPostTransport<Ref> & Sending<Ref> {
  return {
    ...options,
    kind: UploadTransportKind.signedPost,
    send: (file, context) => sendSignedPost(options, file, context),
  }
}

/** A `multipart/form-data` request to your backend: Spring's `MultipartFile`, a Next route handler. */
export function multipartTransport<Ref>(
  options: TransportOptions<MultipartTransport<Ref>>,
): MultipartTransport<Ref> & Sending<Ref> {
  return {
    ...options,
    kind: UploadTransportKind.multipart,
    send: (file, context) => sendMultipart(options, file, context),
  }
}

/** The file itself as the body of a request to your backend. */
export function rawTransport<Ref>(options: TransportOptions<RawTransport<Ref>>): RawTransport<Ref> & Sending<Ref> {
  return { ...options, kind: UploadTransportKind.raw, send: (file, context) => sendRaw(options, file, context) }
}

/** Your own `send`: a provider's SDK (Firebase, UploadThing) or a protocol of your own. */
export function customTransport<Ref>(
  options: TransportOptions<CustomTransport<Ref>> & Sending<Ref>,
): CustomTransport<Ref> {
  return { ...options, kind: UploadTransportKind.custom }
}
