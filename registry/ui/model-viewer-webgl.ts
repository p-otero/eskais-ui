let webgl: boolean | undefined

/** Whether the browser draws WebGL, asked once per page with a canvas that lets its context go at once. */
function supportsWebGL(doc: Document) {
  if (webgl !== undefined) return webgl
  const canvas = doc.createElement("canvas")
  const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl")
  webgl = context !== null
  context?.getExtension("WEBGL_lose_context")?.loseContext()
  return webgl
}

export { supportsWebGL }
