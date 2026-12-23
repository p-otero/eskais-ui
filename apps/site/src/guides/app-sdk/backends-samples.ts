export const restBackendCode = `import { bodyVersion, ErrorFormat, restService } from "@eskais/app-sdk"

// 422 { message, code, errors: [{ field, code, message }] }, 409 version_conflict with current
export const taskService = restService<Task, number>("/api/tasks", {
  errorFormat: ErrorFormat.rest,
  version: bodyVersion("version"),
})`

export const springBackendCode = `import { ErrorFormat, ifMatchVersion } from "@eskais/app-sdk"
import { springService } from "@eskais/app-sdk/spring"

// 400 { errors: [{ entity, property, invalidValue, message }] }, If-Match with the ETag, 412 when stale
export const productService = springService<Product, number>("/api/products", {
  errorFormat: ErrorFormat.spring,
  version: ifMatchVersion(),
  paths: { list: "/api/products/search/filter", count: "/api/products/search/count" },
})`

export const errorCodesCode = `// locales/es.json: a backend's codes, with the field's label as {field}
{
  "errors": {
    "codes": {
      "required": "{field} es obligatorio.",
      "unknown_email": "No hay ninguna cuenta con este correo.",
      "precondition_required": "Vuelve a abrir el registro antes de guardarlo."
    }
  }
}

// Outside ResourceForm, the same words:
const { errors, locale } = useDataLayer()
const messages = errors.fieldTexts(error, locale, (path) => labels[path])
// { "lines.2.quantity": "Cantidad debe ser al menos 1." }`

export const springHandlerCode = `// app/api/products/[[...id]]/route.ts: your own route can answer in a preset too
export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(products, {
  service: backend.products,
  errorFormat: ErrorFormat.spring,
})`
