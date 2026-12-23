/**
 * Why the microphone couldn't start. `not-allowed`: the person or a policy refused (NotAllowedError, SecurityError).
 * `not-found`: no microphone, or none matching the constraints (NotFoundError, OverconstrainedError). `not-readable`:
 * it exists but couldn't be opened, like another app holding it (NotReadableError, AbortError). `insecure-context`:
 * `getUserMedia` needs HTTPS or localhost. `unsupported`: the browser has no `getUserMedia`.
 */
export const MicrophoneError = {
  notAllowed: "not-allowed",
  notFound: "not-found",
  notReadable: "not-readable",
  insecureContext: "insecure-context",
  unsupported: "unsupported",
  unknown: "unknown",
} as const
export type MicrophoneError = (typeof MicrophoneError)[keyof typeof MicrophoneError]

/** What asking for the microphone gave: a stream, a person's no, or an error. */
export const MicrophoneState = {
  listening: "listening",
  denied: "denied",
  error: "error",
} as const
export type MicrophoneState = (typeof MicrophoneState)[keyof typeof MicrophoneState]

type MicrophoneResult =
  | { state: typeof MicrophoneState.listening; stream: MediaStream }
  | { state: typeof MicrophoneState.denied | typeof MicrophoneState.error; error: MicrophoneError; cause?: unknown }

const defaultConstraints: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
}

function microphoneError(cause: unknown): MicrophoneError {
  const name =
    cause instanceof Error || (typeof DOMException !== "undefined" && cause instanceof DOMException) ? cause.name : ""
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return "not-allowed"
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError") return "not-found"
  if (name === "NotReadableError" || name === "AbortError" || name === "TrackStartError") return "not-readable"
  return "unknown"
}

/**
 * Optional: asks for the microphone and maps the outcome onto a voice input's states. Call it from the press that
 * starts listening (`onStart`), never on page load. `denied` means the person or a policy refused; `error` covers a
 * missing, busy or unsupported device. Stop the stream's tracks when you're done (`stopStream`), or the browser keeps
 * showing that the microphone is in use.
 */
async function requestMicrophone(audio: MediaTrackConstraints | true = defaultConstraints): Promise<MicrophoneResult> {
  // Workaround: `mediaDevices` is missing outside a secure context, which the DOM types leave out.
  const devices: MediaDevices | undefined = typeof navigator === "undefined" ? undefined : navigator.mediaDevices
  if (!devices) {
    const insecure = typeof isSecureContext === "boolean" && !isSecureContext
    return { state: "error", error: insecure ? "insecure-context" : "unsupported" }
  }
  try {
    return { state: "listening", stream: await devices.getUserMedia({ audio }) }
  } catch (cause) {
    const error = microphoneError(cause)
    return { state: error === MicrophoneError.notAllowed ? "denied" : "error", error, cause }
  }
}

/** Stops every track of a stream, which turns the browser's recording indicator off. */
function stopStream(stream: MediaStream | null | undefined) {
  for (const track of stream?.getTracks() ?? []) track.stop()
}

export { microphoneError, requestMicrophone, stopStream }
export type { MicrophoneResult }
