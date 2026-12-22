import { Readable } from "node:stream"

import { viteConfig } from "./measure.mjs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { root } from "./apps.mjs"

const require = createRequire(resolve(root, "apps", "showcase", "package.json"))

/** Serves a materialized state with Vite, its fake backend (`server/backend.ts`) answering `/api`. */
export async function serve(dir, options) {
  const { createServer } = await import(pathToFileURL(require.resolve("vite")).href)
  let backend
  const server = await createServer({
    ...(await viteConfig(dir, options)),
    logLevel: "info",
    plugins: [
      ...(await viteConfig(dir, options)).plugins,
      {
        name: "fake-backend",
        configureServer(vite) {
          const forward = async (request, response) => {
            backend ??= (await vite.ssrLoadModule("/server/backend.ts")).createBackend()
            const body = ["GET", "HEAD"].includes(request.method ?? "GET") ? undefined : Readable.toWeb(request)
            const answer = await backend.fetch(`http://localhost${request.url}`, {
              method: request.method,
              headers: request.headers,
              body,
              duplex: "half",
            })
            response.statusCode = answer.status
            answer.headers.forEach((value, name) => response.setHeader(name, value))
            response.end(Buffer.from(await answer.arrayBuffer()))
          }
          vite.middlewares.use((request, response, next) => {
            if (!request.url?.startsWith("/api")) return next()
            forward(request, response).catch(next)
          })
        },
      },
    ],
  })
  await server.listen()
  server.printUrls()
}
