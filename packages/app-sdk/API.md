# App SDK: diseño de la API

> Estado: **implementado (fase 1)**; lo marcado como fase 2 aún no existe. Los nombres de código van en inglés; el texto, en español.

App SDK (`@eskais/app-sdk`) es una capa declarativa sobre Eskais UI. Describes **qué datos** tiene tu aplicación y **qué se puede hacer con ellos**, y la capa te da pantallas completas: listas, formularios, fichas, navegación, acciones, permisos, importaciones o ajustes. Esas pantallas ya resuelven lo que todas las aplicaciones acaban resolviendo a mano.

```tsx
<ResourcePage resource={customers} />
```

---

## 1. Propósito y capas

```
┌──────────────────────────────────────────────────────────────┐
│ Tu aplicación                                                │
├──────────────────────────────────────────────────────────────┤
│ App SDK            qué datos y qué hacer con ellos           │
│   núcleo (npm)     define*, contratos, servicios, errores    │
│   React (npm)      hooks: useResourceList, useAction…        │
│   bloques (shadcn) Resource…, Nav…                           │
├──────────────────────────────────────────────────────────────┤
│ Eskais UI          cómo se ve: ServerDataTable, FormDialog…  │
├──────────────────────────────────────────────────────────────┤
│ UI SDK             cómo se comporta: foco, teclado, ARIA,    │
│                    acciones para agentes                     │
└──────────────────────────────────────────────────────────────┘
```

La relación es la misma que entre UI SDK y Eskais UI. UI SDK resuelve una vez el comportamiento accesible y Eskais UI solo lo viste. App SDK resuelve una vez el comportamiento de la aplicación: cargar, filtrar, guardar, confirmar, deshacer, permisos o navegación. Eskais UI lo pinta.

De ahí el nombre:

- **UI SDK** es el SDK para construir la **interfaz**: componentes accesibles, teclado y agentes.
- **App SDK** es el SDK para construir la **aplicación**: datos, acciones, permisos y navegación.

Eskais UI está entre los dos.

### Reglas

1. **Las dependencias solo bajan.** Eskais UI nunca importa App SDK. `ServerDataTable`, `FormDialog` o `Shell` siguen funcionando sin la capa, con su `PageSource` y sus props de hoy.
2. **Un prefijo por capa:**
   - **`Server…`** (Eskais UI): recibe una **fuente** (`PageSource`) y no sabe nada de recursos.
   - **`Resource…`** (App SDK): recibe un **recurso** y envuelve un componente de Eskais UI.
   - **`Nav…`** (App SDK): recibe el **manifiesto de navegación**.
   - **`define…`**: declara un comportamiento. Devuelve un controlador sin interfaz, sus acciones para agentes y un hook.
3. **Una salida en cada nivel.** Una pantalla puede usar `ResourcePage`, piezas sueltas (`ResourceTable`, `ResourceForm`), solo los hooks (`useResourceList`) o el contrato (`ResourceService`) directamente. Nada obliga a subir un nivel.
4. **Sin backend fijo.** El contrato es genérico. REST y Spring son adaptadores, igual que lo son hoy `page-source-rest` y `page-source-spring`.
5. **Sin esquema fijo y sin Effect.** Valida con [Standard Schema](https://standardschema.dev) (Zod, Valibot, ArkType o Effect Schema). Quien use Effect implementa un servicio con el adaptador opcional `fromEffect`.
6. **Preparada para agentes.** Cada `define…` expone sus acciones al puente de UI SDK. Una acción que no se ejecuta lanza el motivo con `action-refusal` (`unavailable` y `settled`), igual que los componentes de hoy.
7. **Sin literales semánticos sueltos.** App SDK activa `p-otero/no-loose-semantic-literals` (de `@p-otero/oxlint-rules`): "Semantic strings come from exported `as const` objects, not literals or literal unions."
   - Cada conjunto de valores con significado (tipos de error, modos, tipos de columna, acciones) se exporta como un objeto `as const` y un tipo con el mismo nombre (§2.0).
   - Los miembros de las uniones discriminadas se tipan con `typeof X.member`.
   - El código, incluidos los ejemplos de este documento, compara con `X.member` y nunca con `"member"`.

### Distribución

| Paquete                 | Dónde                                                                                                                                                                          | Qué lleva                                                                                                                                                                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@eskais/app-sdk`       | npm (organización `eskais`), desde `packages/app-sdk`; se publica en cada release, como `eskais-mockup`                                                                        | Núcleo en TypeScript, sin React y sin dependencias: `define*`, contratos, constantes, adaptadores (`restService`, `springService`, `memoryService`, `fromEffect`), errores, consultas e idiomas (`defineLocale`, catálogos en `locales/*.json`). Su `bin` es el comando `app-sdk` (`app-sdk routes`) |
| `@eskais/app-sdk/react` | El mismo paquete, entrada `react`                                                                                                                                              | Hooks y proveedor, sobre TanStack Query (dependencia fija, §8). Reutiliza `server-data` (`DataProvider`, `createDataClient`)                                                                                                                                                                         |
| `@eskais/app-sdk/next`  | El mismo paquete, entradas `next` (cliente) y `next/server`                                                                                                                    | Next.js App Router: `useNextRouter`, `ScreenHydration`, `navPage`, `resourcePage`, `nextSession` y `resourceHandler`. `next` es un peer opcional                                                                                                                                                     |
| Bloques                 | Items del registry (`resource-page`, `resource-table`, `resource-form`, `resource-combobox`, `resource-list`, `resource-detail`, `nav-shell`, `nav-command`, `nav-breadcrumb`) | Componentes de interfaz copiados al proyecto con `shadcn add`. Cada proyecto los puede modificar                                                                                                                                                                                                     |

¿Por qué separarlo así? El núcleo es lógica que no se toca en cada proyecto: contratos, caché, consultas y errores, y se actualiza con una versión. Los bloques son interfaz y cada aplicación acaba ajustándolos, así que se copian como el resto de Eskais UI.

### Ideas tomadas de Effect UI

- **Servicios con esquema:** argumentos, respuesta y **error tipado** se declaran una vez.
- **Cancelación:** toda llamada recibe un `AbortSignal`. Una petición que queda obsoleta, por ejemplo al seguir escribiendo en un filtro, se aborta.
- **`staleTime` por recurso:** cuánto tiempo se consideran frescos los datos.
- **Servicio en memoria de serie:** sirve para tests, documentación, el CLI de mockup y prototipos sin backend.

---

## 2. Contratos

Son los tipos que implementas tú, o que implementa un adaptador. Todos son promesas con un `CallContext`.

### 2.0 Constantes

Todas siguen el mismo patrón: un objeto `as const` y un tipo con el mismo nombre.

```ts
export const ServiceErrorKind = {
  validation: "validation",
  conflict: "conflict",
  forbidden: "forbidden",
  notFound: "not-found",
  network: "network",
  server: "server",
  aborted: "aborted",
} as const
export type ServiceErrorKind = (typeof ServiceErrorKind)[keyof typeof ServiceErrorKind]
```

| Constante            | Valores                                                                                                                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SortDirection`      | `asc`, `desc` (las mismas cadenas que `page-source`; App SDK las exporta como constante)                                                                                                                 |
| `CursorDirection`    | `forward`, `backward`                                                                                                                                                                                    |
| `PagePositionKind`   | `page`, `cursor` (para `capabilities.position`)                                                                                                                                                          |
| `TotalKind`          | `exact`, `estimate`, `none` (para `capabilities.total`)                                                                                                                                                  |
| `ServiceErrorKind`   | `validation`, `conflict`, `forbidden`, `notFound`, `network`, `server`, `aborted`                                                                                                                        |
| `TargetKind`         | `ids`, `query`                                                                                                                                                                                           |
| `ActionTargetKind`   | `none`, `row`, `rows`, `query`                                                                                                                                                                           |
| `ResourceAction`     | `list`, `get`, `create`, `update`, `remove`, `restore`, `export`, `import` (las acciones que reciben `can`)                                                                                              |
| `ColumnKind`         | `text`, `number`, `currency`, `date`, `datetime`, `relativeTime`, `boolean`, `status`, `badge`, `avatar`, `link`, `tags`                                                                                 |
| `FieldKind`          | `text`, `textarea`, `email`, `password`, `number`, `currency`, `date`, `datetime`, `time`, `duration`, `select`, `radio`, `checkbox`, `switch`, `tags`, `color`, `file`, `image`, `markdown`, `resource` |
| `FilterKind`         | `select`, `multiSelect`, `resource`, `dateRange`, `numberRange`, `boolean`, `search`                                                                                                                     |
| `Align`              | `start`, `end`                                                                                                                                                                                           |
| `MobileSlot`         | `title`, `description`, `meta`                                                                                                                                                                           |
| `FormStage`          | `create`, `edit`                                                                                                                                                                                         |
| `ActionScope`        | `row`, `bulk`, `global`                                                                                                                                                                                  |
| `Concurrency`        | `block`, `switch`, `queue`                                                                                                                                                                               |
| `SelectionMode`      | `none`, `single`, `multiple`                                                                                                                                                                             |
| `SelectionKind`      | `ids`, `query`                                                                                                                                                                                           |
| `DraftPersist`       | `memory`, `local`                                                                                                                                                                                        |
| `FlowPersist`        | `url`, `local`                                                                                                                                                                                           |
| `DraftStatus`        | `idle`, `dirty`, `saving`, `saved`, `error` (dónde están los últimos valores de un borrador)                                                                                                             |
| `FlushOn`            | `back`, `routeChange`, `sessionEnd`, `pagehide` (cuándo guarda un borrador al momento)                                                                                                                   |
| `FlowStatus`         | `editing`, `checking`, `completing`, `completed`                                                                                                                                                         |
| `FlowStepState`      | `complete`, `current`, `upcoming` (un paso respecto al actual, para el progreso)                                                                                                                         |
| `ConsentIssue`       | `required` (`consent.required`: el código del error de un consentimiento sin aceptar)                                                                                                                    |
| `FileFormat`         | `csv`, `xlsx`                                                                                                                                                                                            |
| `ImportMode`         | `create`, `upsert`                                                                                                                                                                                       |
| `JobState`           | `queued`, `running`, `done`, `failed`, `cancelled`                                                                                                                                                       |
| `LiveEventType`      | `created`, `updated`, `removed`, `restored`, `invalidate`                                                                                                                                                |
| `MetricCompare`      | `previous`, `year`                                                                                                                                                                                       |
| `SettingsSave`       | `section`, `field`                                                                                                                                                                                       |
| `NavMatch`           | `exact`, `prefix`                                                                                                                                                                                        |
| `RouterKind`         | `tanstack`, `hash`, `history`, `memory`, `react`, `next`                                                                                                                                                 |
| `VersionRead`        | `etag`, `field`                                                                                                                                                                                          |
| `VersionSend`        | `ifMatch`, `field`                                                                                                                                                                                       |
| `ResourceFormMode`   | `inline`, `dialog`, `drawer`, `page`                                                                                                                                                                     |
| `ResourceDetailMode` | `page`, `drawer`                                                                                                                                                                                         |
| `FormLayout`         | `stack`, `grid`                                                                                                                                                                                          |
| `CreateMode`         | `text`, `form` (cómo crea `ResourceCombobox` lo que se escribe)                                                                                                                                          |
| `RelationKind`       | `belongsTo`, `hasMany`, `manyToMany`, `embeds`                                                                                                                                                           |
| `RelationDenied`     | `showId`, `hide` (qué muestra una relación que la sesión no puede leer)                                                                                                                                  |
| `RowsMode`           | `tab`, `inline` (dónde se edita un `hasMany`)                                                                                                                                                            |
| `ReadAll`            | `all` (para `FeedService.markRead`)                                                                                                                                                                      |
| `Gender`             | `feminine` (`"f"`), `masculine` (`"m"`), `neuter` (`"n"`): el género de un recurso para un `select` (§2.10)                                                                                              |
| `IssueCode`          | `required`, `minLength`, `maxLength`, `minItems`, `maxItems`, `min`, `max`, `email`, `url`, `pattern`, `invalid` (los `issues.*` de un catálogo)                                                         |
| `ErrorReason`        | `network`, `timeout`, `unauthorized`, `sessionExpired`, `forbidden`, `notFound`, `conflict`, `editConflict`, `validation`, `rateLimited`, `server`, `unknown`, `aborted`                                 |
| `Feedback`           | `toast`, `inline`, `dialog`, `silent` (dónde se cuenta el resultado)                                                                                                                                     |
| `Operation`          | `query`, `mutation`                                                                                                                                                                                      |
| `Idempotency`        | `none`, `idempotent`, `key`                                                                                                                                                                              |
| `ActionStatus`       | `idle`, `pending`, `success`, `error`                                                                                                                                                                    |
| `NewRows`            | `hold`, `show` (qué hace una recarga con filas nuevas)                                                                                                                                                   |
| `ResourceScreen`     | `list`, `create`, `detail`, `edit`                                                                                                                                                                       |
| `ConflictChoice`     | `mine`, `theirs` (qué lado conserva un campo de un conflicto de edición, §3.5)                                                                                                                           |
| `ConflictChange`     | `mine`, `theirs`, `both` (quién cambió un campo desde la versión de partida)                                                                                                                             |

`Tone` ya existe en `@/lib/tone` y se usa igual (`Tone.success`).

### 2.1 Contexto de cada llamada: `CallContext`

```ts
type CallContext = {
  signal: AbortSignal
  session?: Session
  idempotencyKey?: string // una por envío con Idempotency.key, la misma en cada reintento
}
```

Es un **parámetro explícito** que recibe cada método del servicio. Funciona como el `context.Context` de Go o la opción `signal` de `fetch`. No es estado global ni `AsyncLocalStorage`, porque este último no existe en el navegador y oculta de dónde vienen los datos.

- **`signal`:** cancela las peticiones que quedan obsoletas: escribir en un filtro, cambiar de página antes de que llegue la anterior o cerrar un diálogo. TanStack Query ya pasa un `signal` a cada `queryFn`, y la capa lo reenvía. Un servicio que lo pasa a `fetch` aborta la petición de red de verdad.
- **`session`:** el servicio lee el usuario, la organización o el token **sin variables globales**. Esto lo hace:
  - **compatible con el renderizado en servidor,** porque cada petición tiene su sesión y no se mezclan usuarios;
  - **fácil de probar,** porque un test pasa la sesión que quiera sin tocar módulos.

```ts
class InvoiceService implements ResourceService<Invoice, string> {
  capabilities = { position: PagePositionKind.page }

  async list(query: Query<InvoiceFilter>, { signal, session }: CallContext) {
    const response = await fetch(`/api/orgs/${session?.organization ?? ""}/invoices?${toParams(query)}`, {
      signal,
      headers: { authorization: `Bearer ${await session?.token()}` },
    })
    if (!response.ok) throw await problemDetailError(response) // un ServiceFailure con su ServiceError
    return (await response.json()) as Page<Invoice>
  }
  // get, create, update, remove…
}
```

### 2.2 Consultas y páginas

Se apoyan en `PageSource` (item `page-source`), así que todo `ResourceService` también sirve como fuente para `ServerDataTable`, `ServerList` y `ServerCombobox`.

```ts
type SortSpec = { field: string; direction: SortDirection }
type PagePosition = { page: number } | { cursor: string | null; direction: CursorDirection }

type Query<F = Record<string, unknown>> = {
  filter: F // valores de filtro, tipados por el recurso
  search?: string // búsqueda libre
  sort: readonly SortSpec[]
  size: number
  position: PagePosition
  include?: readonly string[] // las relaciones que muestra la pantalla, para que el servidor las incluya
}

type Page<T> = PageResult<T> // items, total | totalEstimate, hasMore, next/prevCursor

type Version = string | number // etag, columna version, updatedAt…
```

### 2.3 `ResourceService<T, Id, F>`

```ts
interface ResourceService<T, Id = string, F = Record<string, unknown>, Create = Partial<T>, Update = Partial<T>> {
  capabilities: SourceCapabilities & {
    restore?: boolean // borrado lógico con restaurar
    versioned?: boolean // envía y comprueba la versión (conflictos)
    bulkByQuery?: boolean // acciones masivas sobre una consulta, no sobre ids
  }
  list(query: Query<F>, ctx: CallContext): Promise<Page<T>>
  count?(filter: F, ctx: CallContext): Promise<number>
  get(id: Id, ctx: CallContext): Promise<T>
  getMany?(ids: readonly Id[], ctx: CallContext): Promise<T[]> // combobox: cargar lo elegido
  create(input: Create, ctx: CallContext): Promise<T>
  update(id: Id, patch: Update, ctx: CallContext & { version?: Version }): Promise<T>
  remove(target: Target<Id, F>, ctx: CallContext & { version?: Version }): Promise<void> // version: al borrar un registro de un recurso versionado
  restore?(target: Target<Id, F>, ctx: CallContext): Promise<void>
  export?(query: Query<F>, format: FileFormat, ctx: CallContext): Promise<{ download: string } | { job: string }>
  versionOf?(row: T): Version
}

type Target<Id, F> =
  | { kind: typeof TargetKind.ids; ids: readonly Id[] }
  | { kind: typeof TargetKind.query; filter: F; search?: string; except: readonly Id[] } // "todos los que cumplen el filtro"
```

Un servicio que no escribe se envuelve con `readOnlyService` (§2.9) en lugar de dejar `create`, `update` y `remove` opcionales: el contrato no cambia para quien ya lo implementa o llama a `service.create`, y el recurso sabe por `capabilities.readOnly` que debe rechazarlos con su motivo.

Si el servicio no tiene `bulkByQuery`, la capa recorre las páginas y envía los ids por lotes. Esa operación va como tarea, con progreso (ver `JobService`).

### 2.4 `ServiceError`: errores normalizados

Cualquier error de un servicio se convierte en esto. Los adaptadores traducen el formato de su backend: Spring Validation, `ProblemDetail` (RFC 9457), JSON:API o GraphQL.

```ts
type ServiceError = {
  kind: ServiceErrorKind
  message: string // para la persona; puede venir del servidor
  retryable: boolean // network y 5xx sí; validation, forbidden o conflict no
  fields?: readonly { path: string; message: string; code?: string }[] // para FormServerError / toFormErrors
  current?: unknown // en un conflict: la fila del servidor
  status?: number
  reason?: ErrorReason // por qué falló, cuando el transporte dice más que `kind`
  code?: string // el código propio del backend (`card_declined`), que `defineErrors({ codes })` redacta
  cause?: unknown
}

function toServiceError(error: unknown): ServiceError

if (isEditConflict<Customer>(error)) showConflict(error.current, error.base, error.mine) // §3.5
```

Los formularios colocan `fields` en su campo, con el `FormServerError` y el `toFormErrors` que ya tiene `form`. Las acciones ofrecen reintentar cuando `retryable` es verdadero. `isTransientError` de `server-data` lee `retryable`.

**¿Por qué no existe ya?**

- RFC 9457 (`ProblemDetail`) solo define cómo viaja el error por la red, no cómo se usa en la interfaz.
- TanStack Query entrega los errores como `unknown`.
- React Hook Form tiene `setError`, pero nadie traduce la respuesta del servidor a campos.

Cada aplicación acaba escribiendo ese puente a mano. Aquí es un tipo más un traductor por backend, y reutiliza `FormServerError` y `toFormErrors` de `form`.

### 2.5 `Session` y permisos

```ts
interface Session<User = unknown> {
  user: User | null
  organization?: string
  token?(): Promise<string | undefined>
  can(action: ResourceAction | string, subject?: { resource: string; row?: unknown }): boolean | Refusal
  subscribe?(listener: () => void): () => void // cambia al iniciar o cerrar sesión, o al cambiar de organización
}

type Refusal = { allowed: false; reason: string } // el motivo llega a la persona (tooltip) y al agente (throw)
```

`can` es el único sitio donde viven los permisos. Lo consultan tablas, formularios, acciones, navegación y agentes. Devolver un `Refusal` en lugar de `false` da el motivo.

**La `Session` solo lee.** Iniciar sesión, cerrarla o refrescar el token se quedan en la librería de autenticación. La capa solo pregunta quién eres y qué puedes hacer.

#### Adaptadores

| Adaptador                                 | Para        | Cómo traduce `can`                                                                                                                                                 |
| ----------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `betterAuthSession(authClient)`           | Better Auth | Lee el usuario y la organización activa de su `useSession` o de su store de sesión. Comprueba los permisos con el control de acceso de su plugin de organizaciones |
| `fromCasl(ability)`                       | CASL        | `can(action, subject)` encaja uno a uno con `ability.can(action, subject)`; la fila se pasa como sujeto                                                            |
| `clerkSession(clerk)`                     | Clerk       | Usuario y organización de Clerk; `can` usa `has({ permission })`                                                                                                   |
| `createSession({ user, can, subscribe })` | Genérico    | Para auth propia: tú das el usuario y la función `can`                                                                                                             |

Los nombres exactos de las APIs de cada librería se verificarán al implementarlo; esta tabla describe la correspondencia, no firmas definitivas.

**Better Auth, tal como está construido.** Sin dependencia: los tipos son estructurales.

- `betterAuthSession(data, options)` recibe el `data` de `authClient.useSession()` o lo que devuelve `auth.api.getSession({ headers })`; `useBetterAuthSession(authClient.useSession(), options)` lo memoriza en React.
- `betterAuthStoreSession(store, options)` lee el store del cliente sin React (`authClient.useSession` de `better-auth/client`) y avisa con `subscribe` al entrar, salir o cambiar de organización.
- `betterAuthServerSession(auth, headers, options)` en el servidor.
- `can(action, { resource })` pregunta a los roles de la persona (`user.role` del plugin admin por defecto, o `role` para el miembro de la organización) con el control de acceso de Better Auth: `roles` (los de `ac.newRole`, cuyo `authorize` da el motivo) o `checkRolePermission`. `customers.block` pide `{ customers: ["block"] }` y `create` sobre clientes `{ customers: ["create"] }`.

```ts
const session = fromCasl(ability, { user: currentUser })
session.can(ResourceAction.remove, { resource: "customers", row }) // → ability.can("remove", subject("customers", row))
```

#### Fin de la sesión e inactividad

```ts
const SessionEndReason = { idle: "idle", logout: "logout", expired: "expired" } as const
function onSessionEnd(
  listener: (ending: { reason: SessionEndReason; waitUntil(work: Promise<unknown>): void }) => void,
): () => void
function endSession(reason?: SessionEndReason): Promise<void> // espera a los waitUntil; un fallo no detiene el cierre

function createIdleTimeout(options: {
  after: number // ms sin actividad hasta el cierre
  warnFor?: number // ms de aviso antes; por defecto 60 000, nunca más que after
  crossTab?: boolean | string // por defecto true; un texto nombra el canal
  onIdle?: () => void | Promise<void> // cierra la sesión, tras los onSessionEnd
  holds?: SessionHolds // por defecto sessionHolds
  events?: readonly string[]
}): IdleTimeout

type IdleTimeout = {
  getSnapshot(): { phase: IdlePhase; deadline: number | undefined; holds: readonly string[] }
  subscribe(listener: () => void): () => void
  activity(): void // no cuenta mientras se ve el aviso
  stay(): Allowed // "Seguir conectado"; rechazado si ya terminó
  end(reason?: SessionEndReason): Promise<void>
  hold(name: string): () => void
  onIdle(listener: () => void | Promise<void>): () => void
  attach(target?: EventTarget): () => void
}
```

- **Un solo temporizador** espera al siguiente cambio (el aviso, luego el cierre); la actividad solo apunta la hora. La cuenta atrás del aviso avanza cada segundo solo mientras se ve.
- **Entre pestañas** (`BroadcastChannel`, o eventos de `localStorage` si falta; `tabChannel(name)`): la actividad de una cuenta en todas, "Seguir conectado" sigue en todas y una que termina cierra todas.
- **Retenciones con nombre** (`sessionHolds.hold("upload")`, `useIdleHold`, `timeout.hold`): mientras haya una, no termina en ninguna pestaña.
- **Al terminar** llama a `endSession(SessionEndReason.idle)`, de modo que los borradores se guardan, y después a `onIdle`. Un botón "Cerrar sesión" propio hace lo mismo con `endSession()` antes de cerrar.

#### `definePermissions`: un vocabulario propio

Cada aplicación habla de sus operaciones: una tiene `read` y `write` (que cubre crear, editar y borrar), otra `create`, `edit`, `delete`, `export` y `approve`. `definePermissions` las toma como objeto `as const` y da una `Session` cuyo `can` responde con ellas.

```ts
const Op = { read: "read", write: "write", approve: "approve" } as const

const permissions = definePermissions({
  operations: Op,
  // la operación que pide cada uso; get, restore e import siguen a list, remove y create
  uses: { create: Op.write, update: Op.write, remove: Op.write, list: Op.read, export: Op.read },
  roles: (claims: Claims) => claims.roles, // los roles de los claims
  grants: (claims) => claims.grants, // operaciones que el servidor concede: { orders: ["approve"], "*": ["read"] }
  rules: {
    roles: { admin: { read: true, write: true, approve: true }, clerk: { read: true, write: true } },
    // las reglas de un recurso estrechan lo que dan los roles; con fila, por registro
    resources: { orders: { write: (ctx, row?: Order) => row === undefined || row.ownerId === ctx.claims.id } },
  },
})

defineAction({ id: "orders.approve", requires: Op.approve, … }) // se pregunta "approve", no el id
permissions.check(Op.approve, { claims, resource: orders, row }) // true | Refusal
const session = permissions.session({ user, claims, locale }) // para el DataLayer, el servidor y los agentes
```

- Una regla es `true`, `false` o una función `(ctx, row?)` que puede devolver un `Refusal` con un `msg()` del catálogo. Sin fila responde por el recurso entero (el botón Nuevo, una columna, una ruta).
- Sin `rules.roles` ni `grants`, los roles no limitan nada y solo cuentan las reglas de cada recurso. Un uso que nada mapea (el id de una acción sin `requires`) se rechaza.
- Columnas y campos aceptan `requires`: sin ella no están (tablas, listas, formularios, ficha, exportación de agentes). `permitted(items, session, resource)` y `allows(session, op, { resource, row })` lo preguntan desde código propio, y `usePermission(op, target)` desde React.
- Tipado: `declare module "@eskais/app-sdk" { interface Register { permissions: typeof permissions } }` hace que `requires` solo acepte esas operaciones.
- Desde el servidor: `nextPermissionSession(permissions, read)` (en `./next/server`) lee usuario y claims una vez por petición; su `payload()` es JSON que un componente de servidor pasa al cliente, y `usePermissionSession(permissions, payload, locale)` rehace allí la misma sesión. `sessionPayload(session)` hace lo mismo sin Next.
- Rutas: `nav.checkPath(path, session)` pide el uso de la pantalla (`list`, `create`, `get`, `update`) o el `can` de su entrada. `NavScreen` y `NavGuard` muestran `forbiddenPage` del catálogo, y `navPage` no lee los datos de una pantalla prohibida.

### 2.6 `RouterAdapter`

```ts
interface RouterAdapter {
  kind: RouterKind
  location(): { pathname: string; search: string; hash: string }
  subscribe(listener: () => void): () => void
  navigate(to: string, options?: { replace?: boolean }): void
  href(to: string): string
  block?(when: () => boolean, ask: () => Promise<boolean>): () => void // cambios sin guardar
}

function tanstackRouter(router: AnyRouter): RouterAdapter // fase 1
function hashRouter(options?: { prefix?: string }): RouterAdapter // fase 1; "#/…", como Shell hoy
function historyRouter(options?: { base?: string }): RouterAdapter // fase 1; pushState sin librería
function reactRouter(): RouterAdapter // fase 2

// @eskais/app-sdk/next, en un componente de cliente
function useNextRouter(options?: { base?: string }): RouterAdapter // Next.js App Router (15 o 16)
```

`useNextRouter` es un hook y no una función de módulo: en Next el router solo existe dentro de un componente de cliente, y un adaptador a nivel de módulo mezclaría las peticiones de distintos usuarios en el servidor.

- **Ubicación:** sale de `usePathname` y `useSearchParams`, así que el render del servidor y el primero del cliente leen la misma.
- **Navegar:** una ruta nueva va por `useRouter().push` (o `replace`); un cambio solo de la consulta (filtro, orden o página de una vista) va por la History API, que Next mantiene sincronizada con sus hooks sin volver a pedir la página al servidor.
- **`block`:** Next no tiene bloqueo de navegación, así que solo se protegen las navegaciones que pasan por el adaptador, más `beforeunload`.
- Lee `useSearchParams`, así que va en un layout dinámico (que lea la sesión o llame a `connection()`). No dentro de un `<Suspense>` por encima de la página: la respuesta empezaría a llegar antes del `notFound()` y una ruta desconocida daría 200 en vez de 404.

#### ¿Qué router elegir?

| Router                             | Cuándo                                               | A favor                                                                            | En contra                                                                                                                                                                                                            |
| ---------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hashRouter` (`/#/customers/7`)    | Hosting estático sin configurar, Electron, `file://` | Sin configuración en el servidor. Recargar, atrás y los enlaces directos funcionan | Sin renderizado en servidor ni precarga: el servidor nunca ve la ruta. La analítica tiene que leer el fragmento. Choca con el flujo implícito de OAuth, que devuelve el token en el fragmento. Las URLs son más feas |
| `historyRouter` (`/customers/7`)   | Una SPA sin librería de rutas                        | URLs limpias, sin dependencias                                                     | El servidor tiene que devolver `index.html` para cualquier ruta (reescritura de SPA). Sin ella, recargar en `/customers/7` da un 404                                                                                 |
| `tanstackRouter` / `useNextRouter` | Aplicaciones que ya usan uno                         | Renderizado en servidor, precarga con loaders, rutas y enlaces tipados             | Hay que adoptar la librería y su estructura de rutas                                                                                                                                                                 |

### 2.7 Almacenes

```ts
interface PreferencesStore {
  // favoritos, recientes, columnas, grupos plegados
  get<T>(key: string): Promise<T | undefined> | T | undefined
  set<T>(key: string, value: T): Promise<void> | void
}
function localPreferences(prefix?: string): PreferencesStore // por defecto
function remotePreferences(service: { get; set; }): PreferencesStore
function cookiePreferences(options?: { prefix?; maxAge?; path? }): CookiePreferences // también la lee el servidor
function servicePreferences(service: { get(id, ctx); update(id, patch, ctx) }): PreferencesStore // la forma de un ResourceService

interface ViewStore<F> {
  // vistas guardadas
  list(resource: string, ctx: CallContext): Promise<SavedView<F>[]>
  save(view: SavedView<F>, ctx: CallContext): Promise<SavedView<F>>
  remove(id: string, ctx: CallContext): Promise<void>
}
type SavedView<F> = {
  id: string
  label: string
  resource: string
  state: ViewState<F>
  shared?: boolean
  isDefault?: boolean
}
```

**¿Por qué no Zustand?** Estos tipos son **contratos de persistencia**: dicen dónde se guardan los favoritos o las vistas, no cómo se maneja el estado en el cliente. El estado ya tiene su sitio:

| Estado                                   | Dónde vive                 |
| ---------------------------------------- | -------------------------- |
| Del servidor (filas, contadores)         | La caché de TanStack Query |
| De la vista (filtros, orden, página)     | La URL                     |
| De la interfaz (abierto o cerrado, foco) | React                      |

No queda un estado global que justifique otra librería. Quien ya use Zustand puede implementar `PreferencesStore` sobre su middleware `persist` en pocas líneas.

### 2.8 Servicios de la segunda fase

```ts
interface FeedService<E = FeedEntry> {
  // notificaciones e historial de un registro
  list(
    query: { subject?: { resource: string; id: unknown }; unread?: boolean; cursor?: string },
    ctx: CallContext,
  ): Promise<Page<E>>
  markRead?(ids: readonly string[] | typeof ReadAll.all, ctx: CallContext): Promise<void>
  subscribe?(listener: (entry: E) => void): () => void
}
type FeedEntry = {
  id: string
  at: string
  actor?: { id: string; name: string }
  title: string
  subject?: { resource: string; id: unknown }
  changes?: { field: string; from: unknown; to: unknown }[]
  read?: boolean
}

interface JobService {
  // tareas largas: exportar, importar, masivas
  start(kind: string, input: unknown, ctx: CallContext): Promise<{ id: string }>
  status(id: string, ctx: CallContext): Promise<JobStatus>
  watch?(id: string, listener: (status: JobStatus) => void): () => void // SSE o WebSocket, en vez de sondeo
  cancel?(id: string, ctx: CallContext): Promise<void>
}
type JobStatus =
  | {
      state: typeof JobState.queued | typeof JobState.running
      progress?: { done: number; total?: number }
      message?: string
    }
  | { state: typeof JobState.done; result?: unknown; download?: string }
  | { state: typeof JobState.failed; error: ServiceError }
  | { state: typeof JobState.cancelled }

interface UploadService {
  upload(
    file: File,
    ctx: CallContext & { onProgress?(loaded: number, total: number): void },
  ): Promise<{ id: string; url?: string; name: string; size: number; type: string }>
  remove?(id: string, ctx: CallContext): Promise<void>
}

interface SearchProvider {
  // búsqueda global en NavCommand
  id: string
  label: string
  search(
    text: string,
    ctx: CallContext,
  ): Promise<{ id: string; title: string; description?: string; to: string; icon?: Icon }[]>
}

interface MetricSource<P = unknown> {
  // paneles
  query(params: { range: DateRange; compare?: MetricCompare; params?: P }, ctx: CallContext): Promise<MetricResult>
}
type MetricResult = {
  value: number
  previous?: number
  unit?: string
  series?: { at: string; value: number; previous?: number }[]
}

interface SettingsService<S> {
  get(ctx: CallContext): Promise<S>
  patch(section: string, values: Partial<S>, ctx: CallContext & { version?: Version }): Promise<S>
}

interface LiveSource {
  // tiempo real y presencia
  subscribe(topic: LiveTopic, listener: (event: LiveEvent) => void): () => void
  presence?(
    subject: { resource: string; id: unknown },
    me: { id: string; name: string; editing?: boolean },
  ): {
    others(): readonly PresenceEntry[]
    subscribe(listener: () => void): () => void
    leave(): void
  }
}
type LiveTopic = { resource: string; id?: unknown }
type LiveEvent =
  | { type: typeof LiveEventType.created | typeof LiveEventType.updated; id: unknown; row?: unknown }
  | { type: typeof LiveEventType.removed | typeof LiveEventType.restored; id: unknown }
  | { type: typeof LiveEventType.invalidate }
type PresenceEntry = { id: string; name: string; editing: boolean; since: string }

// uso
live.subscribe({ resource: "orders" }, (event) => {
  if (event.type === LiveEventType.updated) patchRow(event.id, event.row)
})
```

### 2.9 Adaptadores incluidos

| Adaptador                          | Para                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `restService(base, options)`       | REST genérico: `GET /x?page=&size=&sort=`, `GET /x/:id`, `POST`, `PATCH`/`PUT`, `DELETE`. Paginación por página, offset o cursor; nombres de parámetros configurables; reutiliza `page-source-rest` y `page-source-cursor`                                                                                                                                                                                          |
| `springService(base, options)`     | Spring Data `Pageable` (`page` desde 0, `size`, `sort=campo,asc` repetido), `Page`, `PagedModel` (`page: {…}`) y `Slice` (`slice: true`); el filtro como parámetros del data binder (`springParams`) o `filter=` de spring-filter (`springFilter: true`); `ProblemDetail` y errores de Bean Validation con sus campos. Está construido sobre `restService`, porque el núcleo no puede importar `page-source-spring` |
| `memoryService(resource, options)` | En memoria, con datos generados desde el esquema (ver 3.12)                                                                                                                                                                                                                                                                                                                                                         |
| `fromEffect(effects, runtime)`     | Implementa el contrato con programas de Effect; el error tipado de Effect se convierte en `ServiceError`                                                                                                                                                                                                                                                                                                            |
| `readOnlyService(service)`         | Un servicio que solo lee (una API de terceros, un informe, un log): basta con `capabilities`, `list` y `get`. El recurso rechaza `create`, `update`, `remove`, `restore` e `import` con el motivo (`capabilities.readOnly`), así que sus botones no salen y el paso de un agente falla diciéndolo; una escritura que llegue al servicio lanza un `ServiceError` `forbidden`                                         |
| `fromPageSource(source, crud)`     | Convierte una `PageSource` existente en un `ResourceService`, añadiendo `get`, `create`…                                                                                                                                                                                                                                                                                                                            |

### 2.10 Idiomas

Ninguna pantalla trae texto en un idioma concreto: el idioma es un `Locale` que se da a `DataLayer`.

```ts
type Locale = {
  code: string // BCP 47, para Intl: "es", "en-GB"
  t: (key: string, values?: Record<string, unknown>) => string
  has: (key: string) => boolean
}
```

**Catálogos del paquete.** `@eskais/app-sdk/locales/en.json` y `es.json` son catálogos ICU MessageFormat con todos los textos genéricos: los de `DataLabels`, los de los controles de Eskais UI que pintan los bloques (`controls.*`) y los de los errores de esquema (`issues.*`). Usan plurales y `select` por género:

```json
{
  "create": "{gender, select, f {Nueva {one}} other {Nuevo {one}}}",
  "importRows": "Importar {count} {count, plural, one {fila} other {filas}}",
  "range": "{shape, select, partial {Mostrando {from}–{to}} estimate {Mostrando {from}–{to} de unos {total}} other {Mostrando {from}–{to} de {total}}}"
}
```

`{one}` y `{other}` son el nombre del recurso en minúsculas y `{One}` y `{Other}` tal como se escribe (para idiomas que no lo pasan a minúsculas). `gender` es el del recurso (`Gender.feminine`, `"f"`). Un test comprueba que los catálogos tienen las mismas claves que `DataLabels` y dicen lo mismo que `dataLabelsEn` y `dataLabelsEs`.

**`defineLocale(code, { base, messages })`.** Une un catálogo propio sobre una base clave a clave: lo que falta sale de `base`, así que una clave nueva de una versión no rompe la aplicación. Comprueba cada mensaje al arrancar.

```ts
import es from "@eskais/app-sdk/locales/es.json"
import mine from "./messages/es.json"

export const locale = defineLocale("es", { base: es, messages: mine })

<DataLayer locale={locale}>…</DataLayer>
```

`defineLocale.strict(code, { resources, messages, base? })` exige por tipos cada clave: todos los mensajes genéricos y, de cada recurso de `resources`, su nombre, cada campo de sus filas y cada valor de sus enums. El formateador es propio y pequeño (≈1,9 KB gzip): argumentos, `number` (`integer`, `percent`), `date` y `time` con `Intl`, `plural` (con `offset` y `=N`), `selectordinal` y `select`.

**Recursos por convención.** La `key` del recurso y los nombres de sus campos son las claves:

| Clave                                        | Qué nombra                                                                                   |
| -------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `resources.<key>.one`, `other`, `gender`     | El recurso y la rama de género que concuerda                                                 |
| `resources.<key>.create`                     | El botón Nuevo cuando "Nuevo {one}" no encaja                                                |
| `resources.<key>.fields.<campo>`             | Columna, campo y filtro. Un objeto anidado (`shipping`, `customer.country`) lleva su `label` |
| `resources.<key>.descriptions.<campo>`       | La ayuda de un campo                                                                         |
| `resources.<key>.values.<campo>.<valor>`     | Un valor de un enum en pastillas, badges, radios y filtros                                   |
| `resources.<key>.groups.<grupo>`             | La leyenda de un `FieldGroup`                                                                |
| `resources.<key>.actions.<id>`               | La acción `<key>.<id>` (`orders.cancel` lee `resources.orders.actions.cancel`)               |
| `resources.<key>.tabs.<id>`, `sections.<id>` | Pestañas y secciones propias de la ficha (`detail`)                                          |

Un texto escrito en la definición sigue funcionando y gana. Cualquier texto visible de un `define…` (etiquetas, confirmaciones, toasts, motivos de un `can`, grupos y elementos de navegación, ámbitos y presets) acepta además `msg("clave", valores?)` o una función `(t, locale) => string`, que se resuelven al pintar con el idioma del `DataLayer`. Sin `Locale`, `msg` muestra la clave.

```ts
can: (row) => (row?.status === OrderStatus.pending ? true : { allowed: false, reason: msg("orders.onlyPending") }),
success: msg("orders.cancelled"), // recibe { count }
```

Por dentro, `resource.in(locale)` y `action.in(locale)` dan el mismo recurso o acción con sus textos en ese idioma, cacheado por idioma; los bloques los piden con `useResourceLayer(resource)` y `useLocalized(x)`.

**Adaptadores para la librería de la aplicación.** Son estructurales: no dependen de la librería.

| Adaptador                            | Para                    | Notas                                                                                                                                                   |
| ------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fromNextIntl(t, { locale, base? })` | next-intl               | `useTranslations("eskais")` en el cliente o `await getTranslations("eskais")` en el servidor (`navPage`, `generateMetadata`). next-intl formatea el ICU |
| `fromI18next(i18n, { namespace? })`  | i18next con i18next-icu | El espacio de nombres es `eskais` por defecto                                                                                                           |
| `fromIntl(intl, { prefix? })`        | FormatJS (react-intl)   | Claves planas con prefijo `eskais.`; `flattenCatalog(es, "eskais")` aplana el catálogo                                                                  |

Con next-intl, el catálogo del paquete va bajo un espacio de nombres y el de la aplicación encima, en `i18n/request.ts`:

```ts
import es from "@eskais/app-sdk/locales/es.json"
import mine from "../messages/es.json"

export default getRequestConfig(async () => ({
  locale: "es",
  messages: { ...mine, eskais: { ...es, ...mine.eskais } },
}))

// en el cliente
const locale = fromNextIntl(useTranslations("eskais"), { locale: useLocale() })
// en la página del servidor
navPage(nav, {
  render,
  locale: async () => fromNextIntl(await getTranslations("eskais"), { locale: await getLocale() }),
})
```

`locale` es obligatorio en los adaptadores que no lo saben (next-intl): sin él, `Intl` formatearía con el idioma del proceso y el servidor y el navegador no coincidirían.

**Compatibilidad.** `DataLayer labels` sigue funcionando y está obsoleto en favor de `locale`; `DataLabels`, `dataLabelsEn` y `dataLabelsEs` siguen exportados. `DataLayer locale` acepta también un código BCP 47 solo (formatea números y fechas, con `labels` para las palabras), como antes.

**Zona horaria.** `defineLocale(code, { timeZone })`, `fromNextIntl(t, { locale, timeZone })` (y los demás adaptadores) y `DataLayer timeZone` dicen en qué zona IANA se ven las fechas; sin ninguna, `UTC`, nunca la del proceso. Los mensajes (`{d, date}`, `{d, time}`) la usan también.

### 2.11 Formato: `format` y `useFormat`

```ts
function format(locale: string | Locale, options?: { timeZone?: string; currency?: string }): Formatter

type Formatter = {
  date(value: Date | number | string, length?: DateLength): string // DateLength.medium por defecto
  time(value, length?: DateLength): string
  dateTime(value, length?: DateLength): string
  relative(value, options?: { now?; numeric?: RelativeNumeric }): string // "hace 3 minutos", "ayer"
  number(value: number, options?: Intl.NumberFormatOptions): string
  currency(value: number, currency?: string): string // sin código ni options.currency lanza un TypeError
  percent(value: number, fractionDigits?: number): string
  fileSize(bytes: number): string // "1,5 MB"
  list(items: readonly string[], join?: ListJoin): string // ListJoin.and, or, unit
}

function useFormat(options?: { timeZone?: string; currency?: string }): Formatter // el idioma y la zona del DataLayer
```

Sobre `Intl`, con los formatos en caché. Da el mismo texto en el servidor y en el navegador porque la zona nunca es la del proceso. Un tiempo relativo depende de cuándo se pinta: `useFormat` escribe la fecha hasta que la página se hidrata (o usa `now` si se le da) y después las palabras.

---

## 3. Los `define…`

Cada `define…` funciona igual que `definePrimitive`: declara estado y acciones, da un controlador sin interfaz y un hook, y expone acciones a los agentes. Los componentes `Resource…` y `Nav…` solo lo pintan.

Las acciones para agentes siguen `action-refusal`:

- Una acción que el estado actual no permite lanza `unavailable` con el motivo.
- Una acción que la app o un permiso rechaza lanza `settled` con el motivo.
- Una pulsación de una persona que no aplica devuelve `false`, sin lanzar.

Las acciones que nombran un estado final (`open`, `select`) devuelven `true` si ya están en él.

### 3.1 `defineResource`

```ts
function defineResource<T>(): <Id, F, const C extends ColumnDef<T>[], const Fi extends FieldDef<T>[]>(
  options: ResourceOptions<T, Id, F, C, Fi>,
) => Resource<T, Id, F>
```

Se invoca dos veces (`defineResource<T>()({ … })`) para poder dar `T` a mano e inferir lo demás.

| Opción                         | Tipo                                                                                  | Por defecto                                  | Qué hace                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `key`                          | `string`                                                                              | requerido                                    | Nombre estable: clave de caché, ids de agente, URL de vistas guardadas                                                                                                                                                                                                                                                                                                                                                                         |
| `service`                      | `ResourceService<T, Id, F>`                                                           | requerido                                    | De dónde salen y adónde van los datos                                                                                                                                                                                                                                                                                                                                                                                                          |
| `schema`                       | Standard Schema de `T`                                                                | opcional                                     | Valida formularios, deduce etiquetas y tipos de campo (ver §6)                                                                                                                                                                                                                                                                                                                                                                                 |
| `createSchema`, `updateSchema` | Standard Schema                                                                       | `schema` sin `id` ni campos de solo lectura  | Cuando alta y edición validan distinto                                                                                                                                                                                                                                                                                                                                                                                                         |
| `id`                           | `(row: T) => Id`                                                                      | `row.id`                                     |                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `label`                        | `{ one: Text; other: Text; create?: Text; gender?: string }` o `(count, t) => string` | `resources.<key>` del idioma                 | Nombre del recurso; no hay texto por defecto en ningún idioma. Sin `label`, sale del `Locale` (§2.10). `gender` elige la rama de género de los mensajes; `create` nombra el botón cuando "Nuevo {one}" no encaja                                                                                                                                                                                                                               |
| `icon`                         | `Icon`                                                                                | —                                            | En navegación, ⌘K y cabeceras                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `title`                        | `(row: T) => string`                                                                  | primer campo de texto                        | Cómo se nombra una fila: migas, combobox, confirmaciones, toasts                                                                                                                                                                                                                                                                                                                                                                               |
| `description`                  | `(row: T) => string`                                                                  | —                                            | Segunda línea en combobox, listas y búsqueda                                                                                                                                                                                                                                                                                                                                                                                                   |
| `columns`                      | `ColumnDef<T>[]`                                                                      | todos los campos del esquema                 | Columnas de la tabla                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `fields`                       | `FieldDef<T>[]` o `FieldGroup<T>[]`                                                   | todos los editables del esquema              | Campos del formulario                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `filters`                      | `FilterDef<T, F>[]`                                                                   | —                                            | Filtros; se convierten en el `filter` de `Query`                                                                                                                                                                                                                                                                                                                                                                                               |
| `searchable`                   | `boolean`                                                                             | `true`                                       | Caja de búsqueda; el texto llega como `query.search`                                                                                                                                                                                                                                                                                                                                                                                           |
| `defaultSort`                  | `SortSpec[]`                                                                          | —                                            |                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `can`                          | `(action: ResourceAction, row?) => boolean \| Refusal`                                | —                                            | Se combina con `Session.can(action, { resource: key, row })`. El motivo puede ser un `msg(…)`, que se resuelve en el idioma del `DataLayer`                                                                                                                                                                                                                                                                                                    |
| `actions`                      | `Action<T>[]`                                                                         | —                                            | Acciones propias (ver `defineAction`)                                                                                                                                                                                                                                                                                                                                                                                                          |
| `routes`                       | `{ base?; list?; create?; detail?; edit? }`                                           | `base: key`, `create: "new"`, `edit: "edit"` | Segmentos y pantallas: `/customers`, `/customers/new`, `/customers/$id`, `/customers/$id/edit`. `create` y `edit` son un segmento (`"nuevo"`), un componente que sustituye esa pantalla o los dos (`{ segment, screen }`); `list` y `detail`, un componente. Los usan `NavScreen`, `nav.routes()`, `resourceRoutes`, `resourceRoute.*`, `ResourcePage`, `navPage`/`resourcePage`, `navItem` y la búsqueda. `resource.paths.edit(id)` da la URL |
| `detail`                       | `{ tabs?; sections?; aside? }`                                                        | —                                            | Añade a la ficha, sin sustituirla, pestañas (antes de las de `hasMany`, cada una en su ruta: `/customers/7/tickets`), secciones tras los campos del registro (campos o contenido propio) y una columna lateral                                                                                                                                                                                                                                 |
| `staleTime`                    | `number` (ms)                                                                         | 30 000                                       | Cuánto se consideran frescos los datos                                                                                                                                                                                                                                                                                                                                                                                                         |
| `concurrency`                  | `{ version: (row: T) => Version }`                                                    | el `versionOf` del servicio                  | Concurrencia optimista: las actualizaciones y los borrados envían la versión y una más nueva en el servidor es un `EditConflict` (§3.5)                                                                                                                                                                                                                                                                                                        |
| `refresh`                      | `RefreshPolicy`                                                                       |                                              | Recarga al enfocar, al reconectar y por sondeo, y qué hace con filas nuevas (§4.10)                                                                                                                                                                                                                                                                                                                                                            |
| `idempotency`                  | `Partial<Record<ResourceAction, Idempotency>>`                                        | ninguna                                      | Qué escrituras pueden repetirse tras un fallo                                                                                                                                                                                                                                                                                                                                                                                                  |
| `relations`                    | `Relations`                                                                           |                                              | `belongsTo`, `hasMany`, `manyToMany` y `embeds` (§3.1.1)                                                                                                                                                                                                                                                                                                                                                                                       |
| `introspect`                   | `Introspect`                                                                          | Zod 4                                        | Cómo se leen las propiedades del esquema                                                                                                                                                                                                                                                                                                                                                                                                       |
| `softDelete`                   | `boolean`                                                                             | `capabilities.restore`                       | Muestra el filtro "ver eliminados" y la acción restaurar                                                                                                                                                                                                                                                                                                                                                                                       |
| `audit`                        | `{ createdAt?; createdBy?; updatedAt?; updatedBy? }` (claves de `T`)                  | —                                            | Columnas de auditoría, ocultas por defecto, y el pie de `ResourceDetail`                                                                                                                                                                                                                                                                                                                                                                       |
| `search`                       | `false` o `{ to?: (row) => string }`                                                  | `{}`                                         | Aporta un `SearchProvider` a `NavCommand`                                                                                                                                                                                                                                                                                                                                                                                                      |
| `exportLimit`                  | `number`                                                                              | 10 000                                       | Máximo de filas que se exportan en el cliente (§8, decisión 7)                                                                                                                                                                                                                                                                                                                                                                                 |
| `shortcuts`                    | `{ list?: string; create?: string }`                                                  | —                                            | `list` lo toma `navItem` (`"g c"`); `create` pulsa "Nuevo" en su `ResourcePage` (`"n"`)                                                                                                                                                                                                                                                                                                                                                        |
| `labels`                       | `ResourceLabels`                                                                      | —                                            | Textos accesibles y de interfaz que se pueden sobrescribir (ver §6.3)                                                                                                                                                                                                                                                                                                                                                                          |

```ts
type ColumnDef<T> = {
  key: Path<T>                                     // tipado: "name", "country.name"…
  label?: Text                                     // si no, resources.<key>.fields.<columna>, el esquema o la clave
  as?: ColumnKind
  tones?: Partial<Record<string, Tone>>            // para ColumnKind.status/badge, con claves de un as const del dominio
  cell?: (row: T) => ReactNode                     // salida: celda propia
  sortable?: boolean | string                      // string: el campo de orden en el servidor
  hidden?: boolean                                 // oculta por defecto, se puede activar
  width?: string; align?: Align
  mobile?: MobileSlot | false                      // cómo se ve en ResourceList y en pantallas estrechas
}

type FieldDef<T> = {
  key: Path<T>
  label?: Text; description?: Text; placeholder?: Text   // Text = string | msg("clave") | (t) => string
  as?: FieldKind
  resource?: () => Resource<any, any>             // FieldKind.resource → ResourceCombobox (función: permite ciclos)
  create?: boolean | CreateMode                   // FieldKind.resource: crear lo que se escribe (CreateMode.text o .form)
  multiple?: boolean
  options?: readonly { value: string; label: string }[] | (() => Promise<…>)
  readOnly?: boolean | ((row: T | undefined) => boolean)
  hidden?: boolean | ((values: Partial<T>) => boolean)   // condicional
  only?: FormStage
  render?: (field: FormFieldState) => ReactNode   // salida: control propio dentro de FormField
  colSpan?: 1 | 2
}
type FieldGroup<T> = { group: string; label?: Text; description?: Text; fields: FieldDef<T>[] }   // FieldSet

type FilterDef<T, F> = {
  key: keyof F & string
  label?: string
  as?: FilterKind
  resource?: () => Resource<any, any>
  options?: readonly { value: string; label: string }[]
  default?: F[keyof F]
}
```

**Qué da:**

- **Una `PageSource` del recurso** (`resource.source`), para cualquier componente `Server…`.
- **Hooks:** `useResourceList`, `useResource`, `useResourceMutations` (§4.10).
- **Invalidación cruzada:** guardar en un formulario refresca toda tabla, lista o combobox del mismo recurso.
- **Una actualización optimista** al editar, con deshacer en el toast.
- **Acciones estándar** (`ResourceAction.create`, `update`, `remove`, `restore`, `export`) ya construidas con `defineAction`, que respetan `can`.

**Acciones para agentes** (herramienta `resource.<key>`):

| Acción    | Argumentos                           | Rechazo                                                                                                                                            |
| --------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list`    | `{ filter?, search?, sort?, page? }` | `` `list` isn't available: <motivo de can>. ``                                                                                                     |
| `get`     | `{ id }`                             | `` `get` failed: <mensaje del ServiceError>. ``                                                                                                    |
| `create`  | `{ values }`                         | validación: lanza con los campos y sus mensajes; permiso: `unavailable` con el motivo                                                              |
| `update`  | `{ id, values }`                     | igual; conflicto: `` `update` was refused: the record changed since it was read. ``                                                                |
| `remove`  | `{ id \| ids \| query }`             | lleva `data-agent-confirm`; sin aprobación de la persona: `settled`                                                                                |
| `restore` | `{ id \| ids }`                      | `` `restore` isn't available: this resource has no soft delete. ``                                                                                 |
| `export`  | `{ format, filter? }`                | sobre el límite sin `service.export` ni `JobService`: `` `export` isn't available: 23,410 rows exceed the 10,000-row limit of a browser export. `` |

```ts
export const CustomerStatus = { active: "active", blocked: "blocked" } as const
export type CustomerStatus = (typeof CustomerStatus)[keyof typeof CustomerStatus]

export const customers = defineResource<Customer>()({
  key: "customers",
  label: { one: "Cliente", other: "Clientes" },
  icon: UsersIcon,
  service: restService("/api/customers"),
  schema: customerSchema,
  title: (c) => c.name,
  description: (c) => c.email,
  columns: [
    { key: "name", sortable: true },
    { key: "email" },
    { key: "country.name", label: "País" },
    {
      key: "status",
      as: ColumnKind.status,
      tones: { [CustomerStatus.active]: Tone.success, [CustomerStatus.blocked]: Tone.destructive },
    },
    { key: "createdAt", as: ColumnKind.relativeTime, hidden: true },
  ],
  fields: [
    { key: "name" },
    { key: "email", as: FieldKind.email },
    { key: "countryId", as: FieldKind.resource, resource: () => countries },
    { key: "status", only: FormStage.edit },
  ],
  filters: [
    { key: "status", as: FilterKind.select },
    { key: "country", as: FilterKind.resource, resource: () => countries },
  ],
  can: (action, row) =>
    action === ResourceAction.remove && row?.status === CustomerStatus.active
      ? { allowed: false, reason: msg("customers.blockFirst") }
      : true,
})
```

Ni `label` ni las etiquetas de columnas, campos o valores hacen falta si el `Locale` tiene `resources.customers` (§2.10); los textos de arriba en la definición ganan al catálogo.

```ts
export const customers = defineResource<Customer>()({
  key: "customers",
  // …
  detail: {
    tabs: [{ id: "tickets", content: (c) => <SupportTickets email={c.email} /> }], // /customers/7/tickets
    sections: [{ id: "billing", content: (c) => <BillingSummary customerId={c.id} /> }],
    aside: (c) => <CustomerHealth customer={c} />,
  },
  routes: { create: { segment: "nuevo", screen: CustomerWizard } }, // el resto de pantallas siguen siendo las del bloque
})
```

### 3.1.1 Relaciones

Una relación dice cómo un registro se une a otros. Se declaran en el recurso y las leen las columnas, los formularios, los filtros, la ficha, la caché y los agentes.

```ts
export const orders = defineResource<Order>()({
  key: "orders",
  // …
  relations: {
    customer: belongsTo(() => customers, { key: "customerId" }),
    lines: hasMany(() => orderLines, { foreignKey: "orderId", mode: RowsMode.inline }),
    tags: manyToMany(() => tags, { key: "tagIds" }),
    shipping: embeds(addressSchema), // un subdocumento guardado dentro del registro (NoSQL)
    items: embeds(z.array(lineSchema)), // una lista guardada dentro, editada en línea
  },
  columns: [{ key: "number" }, { key: "customer" }, { key: "customer.country.name" }, { key: "tags" }],
})
```

| Relación                           | Qué guarda el registro        | Columna                                      | Formulario                                              | Ficha                                          |
| ---------------------------------- | ----------------------------- | -------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------- |
| `belongsTo(() => r, { key })`      | el id (`customerId`)          | título enlazado a su ficha, con vista previa | `ResourceCombobox` con alta en línea                    | enlace y vista previa                          |
| `manyToMany(() => r, { key })`     | una lista de ids (`tagIds`)   | los títulos                                  | combobox múltiple con chips                             | los títulos                                    |
| `hasMany(() => r, { foreignKey })` | nada: los otros guardan su id | —                                            | con `RowsMode.inline`, filas editables guardadas con él | una pestaña con su tabla en `/orders/12/lines` |
| `embeds(schema)`                   | el subdocumento o la lista    | `shipping.city`                              | campos anidados o filas editables                       | sus campos                                     |

**Formato heredado.** Una columna que atraviesa una relación (`product.price`) toma el tipo y el formato del campo relacionado (moneda, fecha, estado con sus `tones` y `valueLabels`), salvo que `as` diga otro; también al exportar. Un `embeds` se ve en la ficha como una sección (subdocumento) o una tabla (lista).

**Perezosas y tipadas.**

- Los `() =>` permiten ciclos en tiempo de ejecución. Cuando dos recursos se apuntan entre sí (clientes tienen pedidos y un pedido tiene cliente), TypeScript no puede inferir el tipo de cada uno a partir del otro: el lado `hasMany` nombra el recurso por su clave, `hasMany("orders", { foreignKey: "customerId" })`, y el tipo sigue saliendo del otro lado.
- `defineResource` devuelve el recurso con cada relación añadida a la fila (`customer?: Customer`), así que las claves de columna son rutas tipadas hasta tres niveles (`"customer.country.name"`) y una ruta mal escrita es un error de tipos.

**Orden de resolución, nunca N+1.** Lo que se muestra (columnas visibles, campos de la ficha) decide qué relaciones se leen:

1. **El servidor las incrusta.** `Query.include` lleva los nombres (`["customer", "tags"]`). `restService` los manda como `?include=customer,tags` y `springService` como `?projection=customer,tags`; los dos se configuran (`includeParams`, `projection`) y un servicio puede ignorarlo. Lo que llega incrustado no se vuelve a pedir.
2. **Por lotes.** Se juntan los ids distintos de la página y se llama a `getMany(ids)` una vez por relación, en trozos de `capabilities.batchSize` (Firestore `in` admite 30, DynamoDB `BatchGetItem` 100, SQL prácticamente sin límite). Cada registro leído se guarda en la caché de su ficha, y uno que ya está en ella no se pide. Las relaciones anidadas (`customer.country`) hacen lo mismo con los clientes leídos: una petición más, no una por cliente.
3. **Sin `getMany`.** Un `get` por id distinto, nunca repetido, con un aviso en desarrollo.

`resolveRelations(resource, rows, paths, context)` es esa función; `resource.listWith(query, context, paths)` y `resource.sourceFor(session, { paths })` la usan, y los bloques también.

**Copias desnormalizadas (NoSQL).** `belongsTo(() => customers, { key: "customerId", snapshot: ["name"] })`: el registro guarda `customer: { name }` y se muestra sin pedir nada. Solo se pide si hace falta un campo que la copia no tiene (`customer.email`) o al abrir el registro relacionado.

**Filtrar y ordenar.**

- `filters: [{ key: "customer" }]` filtra con el combobox del recurso relacionado y llega al servicio como `customerId` con los ids elegidos (`customerId in [...]`). Un servicio con un límite en `in` parte la lista con `chunkIds(ids, batchSize)`.
- Ordenar por un campo relacionado (`customer.name`) solo se ofrece si el servicio declara `capabilities.relationSort`; si no, la columna no se puede ordenar.

**Invalidación.** Cambiar un registro refresca y actualiza las listas que lo muestran a través de una relación: `dependentsOf(customers)` da los recursos que apuntan a él, `writeRow` sustituye la copia en sus páginas en caché e `invalidateResource` las vuelve a pedir.

**Permisos.** Si la sesión no puede leer el recurso relacionado (`ResourceAction.get`), no se pide; la columna muestra el id, o se oculta con `denied: RelationDenied.hide`, y el combobox queda desactivado.

**Agentes.** Las celdas nombran el registro relacionado ("Cliente: Acme"), `get` añade `related: { customer: "Acme" }` y `openRelated({ id, relation })` abre el registro relacionado (o la pestaña de un `hasMany`).

**En Next.js.** `navPage` y `resourcePage` precargan en el servidor las relaciones de la lista (con los `services` del servidor, un `getMany` por relación), el registro con las de su ficha y la primera página de la pestaña `hasMany` de la ruta (`/customers/7/orders`), con las claves que leen los bloques: la página se hidrata sin pedir nada. `restService("/api/x", { batch: true })` pide varios ids en una llamada (`GET /x?ids=1&ids=2`), que `resourceHandler` sirve con `getMany`.

#### Cómo encaja con cada base de datos

| Backend           | Incrustar (paso 1)                                                                | Por lotes (paso 2)                                     | Notas                                                                                         |
| ----------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| SQL a mano        | `JOIN` de las tablas de `include`                                                 | `WHERE id IN (…)` en `getMany`                         | `relationSort` es un `ORDER BY` sobre la tabla unida                                          |
| Prisma            | `findMany({ include: { customer: true, tags: true } })` desde `query.include`     | `findMany({ where: { id: { in: ids } } })`             | `orderBy: { customer: { name: "asc" } }` para `relationSort`                                  |
| Drizzle           | `db.query.orders.findMany({ with: { customer: true } })`                          | `inArray(table.id, ids)`                               |                                                                                               |
| JPA / Spring Data | un `@EntityGraph` elegido por `projection` (o una proyección de Spring Data REST) | `findAllById(ids)`                                     | `springService` manda `?projection=customer,tags`; evita el N+1 de `@ManyToOne(fetch = LAZY)` |
| MongoDB           | `$lookup` en la agregación de la lista                                            | `find({ _id: { $in: ids } })`                          | Los subdocumentos son `embeds`; las copias de campos (`customer.name`) son `snapshot`         |
| Firestore         | no tiene uniones: copias en el documento (`snapshot`)                             | `where(documentId(), "in", chunk)` con `batchSize: 30` | Los subdocumentos y las listas pequeñas son `embeds`                                          |
| DynamoDB          | elementos de una misma partición (una sola tabla) o copias (`snapshot`)           | `BatchGetItem` con `batchSize: 100`                    |                                                                                               |

### 3.2 `defineAction`

Cualquier operación con consecuencias: confirmar, quedar pendiente, actualizar de forma optimista, avisar, reintentar, deshacer, comprobar permisos y exponerse a agentes.

```ts
function defineAction<T, I = void, R = void>(options: ActionOptions<T, I, R>): Action<T, I, R>
```

| Opción                         | Tipo                                                                          | Qué hace                                                                                                 |
| ------------------------------ | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `id`                           | `string`                                                                      | `"customers.block"`; también es el nombre de la herramienta para agentes                                 |
| `label`, `icon`, `description` | `Text`                                                                        | En menús, botones, ⌘K y tooltips. Sin `label`, `resources.<recurso>.actions.<id>` del idioma             |
| `resource`                     | `Resource<T>`                                                                 | Dónde aparece: fila, ficha y acciones masivas                                                            |
| `scope`                        | `ActionScope` o `ActionScope[]`                                               | `ActionScope.row` por defecto si hay `resource`                                                          |
| `input`                        | Standard Schema de `I`                                                        | Si existe, pide los datos en un `FormDialog` antes de ejecutar                                           |
| `confirm`                      | `boolean \| { title?: Text; description?: Text; tone?; confirmLabel?: Text }` | `ConfirmDialog`; con `Tone.destructive` lleva `data-agent-confirm`                                       |
| `can`                          | `(row?: T) => boolean \| Refusal`                                             | Se combina con `Session.can(id, …)`. Si rechaza, el botón se desactiva y el motivo aparece en un tooltip |
| `capabilities`                 | `Capability<T>[]`                                                             | Lo que debe cumplir la fila o la app (§3.13), tras el permiso: desactiva con el motivo                   |
| `run`                          | `(target: ActionTarget<T>, input: I, ctx: CallContext) => Promise<R>`         | La operación                                                                                             |
| `optimistic`                   | `(row: T, input: I) => T`                                                     | Cada copia en caché (listas, feeds, la ficha) cambia al momento; si falla se revierte y el toast lo dice |
| `undo`                         | `(target, result, ctx) => Promise<void>`                                      | Botón "Deshacer" en el toast                                                                             |
| `invalidates`                  | `Resource[]` o `() => Resource[]`                                             | Qué recursos se refrescan al terminar `run` y al deshacer, además del propio y de los que lo muestran    |
| `success`, `failure`           | `string \| msg(…) \| ((result) => string) \| false`                           | Textos del toast; sin valor por defecto en ningún idioma. Un `msg` recibe `{ count }`                    |
| `shortcut`                     | `string`                                                                      | `"mod+b"`; se registra con `appShortcuts`                                                                |
| `concurrency`                  | `Concurrency`                                                                 | Si se lanza otra vez mientras va: `block` no lo permite, `switch` cancela la anterior, `queue` la encola |
| `job`                          | `boolean`                                                                     | Lo ejecuta como tarea en `JobService`, con progreso                                                      |

```ts
type ActionTarget<T> =
  | { kind: typeof ActionTargetKind.none }
  | { kind: typeof ActionTargetKind.row; row: T }
  | { kind: typeof ActionTargetKind.rows; rows: readonly T[] }
  | { kind: typeof ActionTargetKind.query; filter: unknown; search?: string; except: readonly unknown[] }
```

**Qué da:**

- un botón o elemento de menú en `ResourceTable` (fila y barra de selección), en `ResourceDetail` y en `ResourcePage`;
- una entrada en `NavCommand`;
- un atajo de teclado;
- `useAction(action)` para cualquier otro sitio;
- el estado `pending`, que desactiva el disparador y marca `aria-busy`.

**Acción para agentes:** `run` con `{ target, input }`.

- **Permiso:** `` `customers.block` isn't available: <motivo>. ``
- **Confirmación rechazada por la persona:** `` `customers.block` was refused. ``
- **Input inválido:** lanza con los mensajes del esquema.
- **Error del servicio:** lanza con `ServiceError.message`.

```ts
export const blockCustomer = defineAction({
  id: "customers.block",
  label: "Bloquear",
  icon: BanIcon,
  resource: customers,
  scope: [ActionScope.row, ActionScope.bulk],
  input: z.object({ reason: z.string().min(3) }),
  confirm: { tone: Tone.destructive },
  can: (c) => (c?.status === CustomerStatus.blocked ? { allowed: false, reason: "Ya está bloqueado." } : true),
  run: (target, { reason }, { signal }) => api.block(idsOf(target), reason, { signal }),
  optimistic: (c) => ({ ...c, status: CustomerStatus.blocked }),
  undo: (target, _, { signal }) => api.unblock(idsOf(target), { signal }),
  invalidates: [orders],
  success: (_, n) => `${String(n)} bloqueados`,
})

function idsOf(target: ActionTarget<Customer>) {
  if (target.kind === ActionTargetKind.row) return [target.row.id]
  if (target.kind === ActionTargetKind.rows) return target.rows.map((row) => row.id)
  return []
}
```

### 3.3 `defineView`: estado de la consulta, vistas guardadas y selección

```ts
function defineView<T, F>(resource: Resource<T, any, F>, options?: ViewOptions<F>): View<T, F>

type ViewState<F> = {
  filter: F
  search: string
  sort: SortSpec[]
  page: number | { cursor: string | null }
  size: number
  columns?: string[] // visibles y en orden
  scope?: string // la pestaña elegida
}
```

| Opción      | Por defecto              | Qué hace                                                                                                                                     |
| ----------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `url`       | `true`                   | Sincroniza el estado con la URL (`?status=blocked&sort=name.asc&page=2`), a través del `RouterAdapter`, igual que hoy `createPageController` |
| `urlPrefix` | —                        | Para tener dos tablas en una página sin que choquen                                                                                          |
| `scopes`    | —                        | Pestañas: `{ id, label, filter, count?: boolean }[]`                                                                                         |
| `presets`   | —                        | Vistas fijas del código                                                                                                                      |
| `store`     | `localViews()`           | `ViewStore`. Sin uno propio, las vistas se guardan en el navegador y se marcan "solo en este navegador" (§8, decisión 6)                     |
| `size`      | 25                       |                                                                                                                                              |
| `selection` | `SelectionMode.multiple` | `SelectionMode`                                                                                                                              |

**Selección.** El controlador `view.selection` lleva `{ kind: SelectionKind.ids, ids }` o `{ kind: SelectionKind.query, except }`. "Seleccionar los 3.214 que cumplen el filtro" convierte la selección en una consulta, y las acciones masivas reciben un `ActionTarget` con `ActionTargetKind.query`. Si el filtro cambia, la selección por consulta se vacía.

**Vistas guardadas: un ejemplo.**

1. Cada mañana alguien revisa los clientes bloqueados de España. Filtra por estado "Bloqueado" y país "España", ordena por fecha de alta de más reciente a más antiguo y deja visibles solo nombre, email y alta.
2. Pulsa "Guardar vista" y la llama "Bloqueados ES".
3. La vista aparece como una pestaña más, junto a los ámbitos. Al día siguiente, un clic recupera el filtro, el orden y las columnas.

Dónde se guarda:

- **Sin `ViewStore`:** con `localViews()`, la pestaña muestra "solo en este navegador". No se ve en otro equipo ni la ven los compañeros.
- **Con `ViewStore`:** la vista se guarda en el servidor, se puede marcar como compartida (todo el equipo la ve) y como vista por defecto del recurso.

```ts
// estado que se guarda
{
  filter: { status: CustomerStatus.blocked, country: 34 },
  sort: [{ field: "createdAt", direction: SortDirection.desc }],
  columns: ["name", "email", "createdAt"],
}
```

**Qué da:**

- el estado tipado con URL compartible;
- la barra de vistas: guardar, guardar cambios, renombrar, borrar y marcar por defecto. La vista aplicada queda en `?view=` (estado de la vista, §8, decisión 5) aunque el estado cambie, y `views.modified()` dice si se ha movido de ella: la barra muestra "Modificada". La vista por defecto se aplica al abrir la lista sin estado propio;
- el selector de columnas, que se recuerda en `PreferencesStore`;
- la selección entre páginas.

**Acciones para agentes:**

| Acción                                                   | Rechazo                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `filter`                                                 | campo desconocido: `` `filter` isn't available: no filter named "x". ``        |
| `search`, `sort`, `page`                                 | página fuera de rango: `` `page` isn't available: there are 4 pages. ``        |
| `applyView`                                              |                                                                                |
| `saveView`, `updateView`, `renameView`, `setDefaultView` | un preset: `` `renameView` isn't available: "es" is a preset from the code. `` |
| `removeView` (grupo aparte, con `data-agent-confirm`)    | vista desconocida: `` `removeView` isn't available: no view named "x". ``      |
| `select`, `selectAllMatching`, `clearSelection`          |                                                                                |

```ts
const customersView = defineView(customers, {
  scopes: [
    { id: "active", label: "Activos", filter: { status: CustomerStatus.active }, count: true },
    { id: "blocked", label: "Bloqueados", filter: { status: CustomerStatus.blocked }, count: true },
  ],
  presets: [{ id: "es", label: "España", state: { filter: { country: 34 } } }],
  store: remoteViews("/api/views"),
})
```

### 3.4 `defineDraft`: cambios sin guardar

`ResourceForm` lo usa por defecto, y también sirve para un formulario propio.

```ts
function defineDraft<V>(options: {
  key: string | (() => string)
  persist?: DraftPersist | PreferencesStore // por defecto DraftPersist.memory
  ttl?: number
  ask?: () => Promise<boolean>
  guard?: boolean // pregunta antes de perder cambios, también al navegar dentro de la app
  flushOn?: readonly FlushOn[] // guarda al momento en estos eventos
}): Draft<V>
```

**Qué da:**

- **Aviso antes de perder cambios** al:
  - navegar (`RouterAdapter.block`): con `guard: true`, `useDraft` pregunta con el `confirm` de `useDialogs` y los textos del catálogo (`unsavedChanges`, `discard`, `keepEditing`), con los adaptadores de TanStack Router, hash, history y Next.js (las navegaciones que pasan por el adaptador; un `<Link>` de Next no pasa por él);
  - cerrar el diálogo (lo que ya hace `FormDialog`);
  - cerrar la pestaña (`beforeunload`).
  - `guard: false` no pregunta nada; sin `guard`, solo la pestaña (y el router si hay `ask`).
- **Guardado en serie y sin repetir:** `save(values)` devuelve una promesa; hay un guardado en curso como mucho, y de los pedidos mientras tanto solo el último corre después. Unos valores iguales a los guardados no se guardan otra vez.
- **`change(values)` y `flush()`:** `change` apunta los últimos valores (el estado pasa a `dirty`) y `flush` los guarda si cambiaron. `ResourceForm` llama a `change` en cada cambio y a `flush` 400 ms después.
- **`flushOn`:** `FlushOn.back` (`popstate`), `routeChange` (el router cambia de ruta o el formulario se desmonta), `sessionEnd` (la sesión pasa a no tener usuario, como en un cierre de sesión por inactividad) y `pagehide`. `draft.watch({ router, session })` los escucha; `useDraft` lo hace solo.
- **`status`** en la instantánea: `DraftStatus.idle`, `dirty`, `saving`, `saved` o `error` (con `error`).
- **Con `DraftPersist.local`,** el borrador se guarda mientras escribes. Al volver aparece la opción de recuperarlo, con la fecha.

```tsx
<ResourceForm
  resource={orders}
  id={7}
  draft={{
    guard: true,
    persist: DraftPersist.local,
    flushOn: [FlushOn.routeChange, FlushOn.sessionEnd, FlushOn.pagehide],
  }}
/>
```

**Acciones para agentes:** `discard` y `restore`. Sin borrador: `` `restore` isn't available: there is no draft. ``

### 3.5 Conflictos de edición

No es un `define…` aparte: se activa con la opción `concurrency` del recurso, o cuando el servicio tiene `capabilities.versioned` y `versionOf`.

```ts
export const products = defineResource<Product>()({
  key: "products",
  service: restService<Product, number>("/api/products"),
  concurrency: { version: (row) => row.updatedAt }, // o un número de versión, o un ETag
})
```

1. `resource.versionOf(row)` lee la versión (`concurrency.version`, o el `versionOf` del servicio) y `resource.versioned` dice si la hay. `useResource` devuelve la versión que se leyó.
2. `useResourceMutations().update(id, patch, { version })` y `remove(target, { version })` la envían. `restService` y `springService` la mandan como `If-Match` en actualizaciones y borrados, o como campo del cuerpo en las actualizaciones con `version: { send: VersionSend.field }`.
3. `resourceHandler`, con la `concurrency` del recurso, compara `If-Match` con la versión guardada y responde 412 con el registro actual en `current`, sea cual sea el servicio de detrás. `memoryService({ versioned: true })` hace lo mismo con su número de versión.
4. Solo un conflicto de verdad cuenta como tal (`isEditConflictError(error, versioned)`): un 412 a una escritura que envió su versión, un conflicto que trae `current`, o la razón `ErrorReason.editConflict` (también desde `defineErrors({ codes })`). Un 409 por un slug repetido o un `failed-precondition` de Firebase siguen siendo `ErrorReason.conflict`.
5. La escritura rechaza con un `EditConflict<T>` (un `ServiceFailure` con `current`, `base` y `mine`); si el servidor no mandó `current`, se lee.
6. `ResourceForm` abre `ResourceConflictDialog` (ítem `resource-conflict`):
   - cada campo que difiere, con "tuyo", "suyo" y el original;
   - "mantener lo mío" (reintenta con la versión nueva), "usar lo suyo" o "guardar combinado" eligiendo campo a campo; un campo que solo cambió el otro empieza en "suyo".

```ts
function conflictFields<T>(records: ConflictRecords<T>, keys?: readonly string[]): ConflictField[] // { key, base, mine, theirs, changed: ConflictChange }
function defaultChoices(fields: readonly ConflictField[]): Record<string, ConflictChoice>
function mergeConflict<T>(records: ConflictRecords<T>, choices?: Record<string, ConflictChoice>): Partial<T>
function isEditConflict<T>(value: unknown): value is EditConflict<T>
```

**Agentes:** el grupo del diálogo tiene `choose(field, "mine" | "theirs")`, `keepMine()`, `takeTheirs()` y `merge()`; `choose` rechaza un campo que no difiere (`` `choose` isn't available: no field named "color" differs. ``) y todo se rechaza mientras guarda. El `update` del agente del recurso rechaza con `` `update` was refused: the record changed since it was read. `` y el agente vuelve a leer y reintenta.

### 3.6 `defineFlow`: asistentes por pasos

```ts
function defineFlow<V>(options: {
  id: string
  schema: StandardSchema<unknown, V> // el del flujo entero
  steps: {
    id: string
    label?: Text // por defecto flows.<flujo>.steps.<paso> del catálogo
    description?: Text // por defecto flows.<flujo>.descriptions.<paso>
    fields?: (keyof V)[] // los campos que comprueba el paso, con el esquema del flujo
    schema?: StandardSchema // o un esquema propio del paso
    consents?: Consent[] // aceptaciones legales del paso (§3.14)
    guard?: (values, { signal, session, locale }) => boolean | Refusal | TextRefusal | undefined | Promise<…>
    skip?: (values: Partial<V>) => boolean
  }[]
  initial?: Partial<V>
  persist?: DraftPersist | PreferencesStore // por defecto DraftPersist.memory
  ttl?: number
  forget?: (keyof V)[] // campos que nunca se guardan con el progreso (una contraseña)
  guard?: boolean // pregunta antes de salir de un flujo empezado; por defecto true
  flushOn?: FlushOn[]
  onComplete: (values: V, ctx: CallContext) => Promise<unknown>
}): Flow<V>

flow.start({ locale?, labels?, session?, key? }): FlowRun<V>
flow.stepSchema(step): StandardSchema // el esquema de formulario de un paso: sus campos y sus consentimientos
```

`FlowRun<V>` tiene `getSnapshot()`/`subscribe()` (`values`, `step`, `index`, `steps` con su `FlowStepState`, `first`, `last`, `status`, `issues`, `refusal`, `resumed`), `change(values)`, `next()`, `back()`, `goTo(step)`, `complete()`, `resume()`, `restart()` y `guard(router, ask)`. Cada movimiento devuelve `true` o un `FlowRefusal` (`{ allowed: false, reason, kind, issues }`); `flowRefusalError(action, refusal)` lo convierte en el error de un agente.

**Qué da:**

- cada paso valida solo sus campos (`fieldsSchema` sobre el esquema del flujo) y sus consentimientos;
- el `guard` de un paso corre después, puede ser asíncrono y rechazar con un motivo del catálogo (`msg("customers.emailTaken")`); uno a la vez, y Atrás lo detiene;
- `skip` deja fuera un paso según los valores;
- Atrás y Siguiente conservan todo lo escrito;
- el progreso se guarda como un borrador (`flow:<id>`, o `flow:<id>:<key>` por persona): una recarga lo retoma y salir de un flujo empezado pregunta;
- `complete` va al último paso por `next`, comprueba todos los pasos, analiza los valores con el esquema (más los registros de consentimiento) y llama a `onComplete`; su error se lanza y el flujo sigue editable.

`useFlow(flow, { key })` hace una ejecución por componente con el idioma, la sesión, el router y los diálogos del `DataLayer`. Lo pinta `ResourceFlow` (§4.11).

**Acciones para agentes** (en `ResourceFlow`):

- `next`: con errores, `` `next` isn't available: email: Enter a valid email address. ``; si el `guard` rechaza, `` `next` was refused: This email is already registered. ``
- `back`: en el primer paso, `` `back` isn't available: this is the first step. ``
- `goTo`: a un paso que no existe o no corresponde, lanza con el motivo; hacia delante pasa por `next` paso a paso.
- `complete`.

### 3.7 `defineImport`: importar CSV o Excel

```ts
function defineImport<T>(
  resource: Resource<T>,
  options?: {
    formats?: FileFormat[] // FileFormat.xlsx carga su lector bajo demanda
    match?: Record<string, Path<T>> // alias de cabeceras: "E-mail" → email
    mode?: ImportMode
    key?: Path<T> // ImportMode.upsert por clave natural
    chunk?: number // filas por petición (por defecto 100)
    run?: (rows: T[], ctx) => Promise<{ ok: number; failed: { row: number; error: ServiceError }[] }> // por defecto, create en lotes
  },
): Import<T>
```

**Qué da:** un `ImportDialog` en cuatro pasos:

1. Subir el fichero.
2. Emparejar columnas con campos, automático por nombre y etiqueta.
3. Vista previa con las filas validadas contra el esquema, los errores por celda y la opción de descargar los errores.
4. Ejecutar como tarea, con progreso, cancelación y un resumen al terminar.

**Agentes:** `import` con `{ rows }`. Con errores de validación, lanza con el número de filas inválidas y las tres primeras.

**Tal como está construido.**

- CSV (`parseCsv`: comillas, saltos de línea en celdas, BOM, y coma, punto y coma o tabulador) y Excel (`.xlsx`). `formats` es `[FileFormat.csv, FileFormat.xlsx]` por defecto; `checkFormat` rechaza con el motivo un formato que la importación no admite.
- El lector de `.xlsx` no tiene dependencias: lee el zip con `DecompressionStream("deflate-raw")` y un lector del directorio central, y el XML con un recorrido cuidadoso (sin `DOMParser`, así funciona también en Node). Entiende cadenas compartidas (con texto enriquecido), cadenas en línea, números, booleanos (`true`, `false`), fórmulas por su valor y fechas por el formato de su estilo (los integrados y los propios), en el sistema de 1900 (con el 29 de febrero de 1900 que Excel cuenta y no existió) o el de 1904. Una fecha sin hora llega como `2026-03-05`; con hora, como el instante ISO de esa hora local. Se carga con `import()` la primera vez, así que quien solo importa CSV no lo descarga. No lee ZIP64 ni libros cifrados: lo rechaza con un `FileReadError`.
- `defineImport(resource, options)` devuelve un controlador sin interfaz: `read` (texto CSV), `readFile(file, { sheet })` (CSV o `.xlsx`, con la hoja por nombre o posición; da `{ format, table, sheets, sheet }`), `accept` (para un `FileInput`), `match`, `recordsOf`, `check`, `run` (lotes de `chunk`, progreso, cancelación con el `signal`, resumen con creadas, actualizadas, fallidas y si se detuvo) y `errorsCsv`. `options.fields` limita los campos importables.
- La interfaz es `ResourceImport` (item `resource-import`), no `ImportDialog`, con el prefijo `Resource…` de los bloques; `ResourcePage importer` la pone en la cabecera ("Importar archivo", o "Importar CSV" si solo admite CSV). Un libro con varias hojas deja elegir la hoja en el paso de columnas. Los pasos son los cuatro de arriba; la tarea corre en el navegador, sin `JobService`.
- Fuera de la importación: `readImportFile(file, { sheet })`, `readXlsx(bytes)` (`{ sheets, table(sheet?) }`) y `fileFormatOf(file)`.

### 3.7.1 `defineUpload`: ficheros con progreso, cancelación y reintento

Un campo que guarda un fichero guarda la referencia al fichero ya subido, nunca sus bytes.

```ts
const UploadTransportKind = { signedUrl: "signed-url", multipart: "multipart", custom: "custom" } as const
const UploadIssueCode = {
  type: "file-type",
  size: "file-too-large",
  count: "too-many-files",
  invalid: "invalid",
} as const

function defineUpload<Ref>(options: {
  accept?: string[] // como el accept de un input: ".pdf", "application/pdf", "image/*"
  maxSize?: number // bytes, de lo que se envía (tras transform)
  maxFiles?: number // cuenta los que el campo ya tiene; 1 = un solo fichero
  validate?(file: File): boolean | TextRefusal
  transform?(file: File, ctx: { signal }): File | Blob | Promise<File | Blob> // comprimir, HEIC → JPEG: el códec lo pone la app
  transport:
    | {
        kind: UploadTransportKind.signedUrl
        sign(file, ctx: CallContext): Promise<{ url; method?; headers?; ref: Ref }>
      }
    | { kind: UploadTransportKind.multipart; url; field?; fields?(file); headers?(ctx); read(body, file): Ref }
    | { kind: UploadTransportKind.custom; send(file, ctx: CallContext & { onProgress(loaded, total?) }): Promise<Ref> }
  retry?: RetryOptions | false // 2 reintentos con espera exponencial por defecto
  concurrency?: number // 3 a la vez por defecto
  describe?(ref: Ref): UploadedFile // { name, url?, size?, type? }; por defecto lee una URL o { url, name }
}): Upload<Ref>

function useUpload<Ref>(
  upload: Upload<Ref>,
  options?: { existing?: number; onDone?(item: UploadItem<Ref>): void },
): {
  items: UploadItem<Ref>[] // { id, name, size, type, state: JobState, loaded, total, progress, attempts, ref?, error?, message? }
  rejected: UploadIssue[] // { code: UploadIssueCode, file, message }, en el idioma del DataLayer
  busy: boolean
  refs: Ref[]
  add(files: File[]): UploadCheck
  cancel(id): Allowed
  retry(id): Allowed
  remove(id): Allowed
  clear(): void
  idle(): Promise<UploadSnapshot<Ref>>
}
```

```ts
export const invoicePdf = defineUpload<string>({
  accept: [".pdf", "application/pdf"],
  maxSize: 10_000_000,
  maxFiles: 1,
  transport: {
    kind: UploadTransportKind.signedUrl,
    async sign(file, { signal }) {
      const response = await fetch("/api/uploads", { method: "POST", body: JSON.stringify({ name: file.name }), signal })
      if (!response.ok) throw await problemDetailError(response)
      return response.json() // { url, method: "PUT", ref }
    },
  },
})

defineResource<Order>()({ …, fields: [{ key: "number" }, { key: "invoice", upload: invoicePdf }] })
```

**Qué da:**

- El transporte de URL firmada pide la URL al servicio y envía el fichero con `XMLHttpRequest`, la única API del navegador que informa del progreso de una subida. El multipart lo envía como `multipart/form-data` con el token de la sesión (`Authorization: Bearer …`) y la clave (`Idempotency-Key`). El propio (`custom`) es para Firebase Storage (`uploadBytesResumable`), un cliente tus o el SDK de tu almacenamiento.
- Cada fichero lleva su progreso, se cancela con su `signal` y se reintenta con espera exponencial: la maquinaria de `defineErrors().run`, con una clave de idempotencia por fichero, la misma en cada intento y en un reintento a mano. Un error que reintentar no arregla (`forbidden`, `validation`) falla a la primera. Con el `errors` de la app (`useUpload` toma el del `DataLayer`), los fallos se clasifican y se redactan como los demás.
- `check` rechaza por tipo, tamaño, número y `validate`, con el motivo en el idioma (`upload.issues.*` del catálogo). Con `transform`, el tamaño se mide sobre lo que produce.
- Un campo con `upload` es `FieldKind.file` por defecto (`as: FieldKind.image` para imágenes, `multiple` para una lista). `ResourceForm` lo dibuja con `ResourceUpload` (item `resource-upload`) y guarda la referencia al terminar cada fichero.
- `ResourceUpload`: zona para soltar y selector, el progreso de cada fichero con Cancelar, Reintentar y Quitar, los ficheros guardados y los rechazados. **Agentes:** el grupo "Subidas de <campo>": `cancel`, `retry` y `remove` por id o nombre de fichero; lo que no se puede, falla con el motivo (`cancel isn't available: factura.pdf isn't waiting or uploading.`).
- Sin servidor propio: la firma y el almacenamiento son de la app. En `apps/next-example`, un route handler firma la URL y otro recibe el `PUT`.

### 3.8 `defineShortcuts`

```ts
function defineShortcuts(
  entries: { keys: string; label: string; run: () => void; when?: () => boolean; group?: string }[],
): Shortcuts
```

Las acciones (`shortcut`) y los elementos de navegación (`shortcut: "g c"`) se registran solos.

**Tal como está construido.**

```ts
function defineShortcuts(entries: ShortcutDef[]): Shortcuts

type ShortcutDef = {
  id: string // "orders.new"; dos con el mismo id lanzan
  keys: string // "n", "mod+k" (⌘ en Apple, Ctrl en el resto), "g o" (secuencia de 1,2 s)
  run(context: { router: RouterAdapter | undefined; event: KeyboardEvent | undefined }): void
  when?: () => boolean | Refusal // se comprueba en cada pulsación
  label: Text
  group?: Text
  palette?: boolean // por defecto true
}

type Shortcuts = {
  entries: readonly ShortcutDef[]
  find(id): ShortcutDef | undefined
  check(id): Allowed
  run(id, context?): Allowed // como la paleta y los agentes
  conflicts(): ShortcutConflict[]
  with(more: Shortcuts | ShortcutDef[]): Shortcuts
  attach(options?: { target?; router? }): () => void // sin interfaz, para una app sin NavShell ni NavCommand
}
```

Un manifiesto mueve las teclas, `ShortcutsDialog` y la paleta. `defineNav({ shortcuts })` lo recibe y `nav.shortcuts()` pone delante los atajos de las páginas (`NavItem.shortcut`, `ResourceOptions.shortcuts`), agrupados con `goTo` del catálogo y fuera de la paleta, que ya lista las páginas; todos corren con el router del nav (`nav.withRouter`). `NavShell` y `NavCommand` los registran mientras están montados, sobre `shortcuts` del registry: `ShortcutsDialog` los agrupa por `group` y la paleta los lista como comandos. Uno cuyo `when` rechaza deja pasar la tecla, sale de la paleta y `run(id)` devuelve el motivo. Las acciones siguen registrando su `shortcut`. `appShortcuts` avisa en la consola, fuera de producción, cuando dos dueños comparten una tecla donde los dos pueden ejecutarse; `defineShortcuts` avisa de sus propios choques.

**Qué da:**

- detección de conflictos en desarrollo (un aviso en consola con las dos definiciones);
- el atajo visible con `Kbd` en menús, ⌘K y tooltips;
- una ventana de ayuda con `?`, por grupos;
- en un campo de texto no se dispara ningún atajo sin ⌘, Ctrl o ⌥, ni durante la composición de un IME.

### 3.9 `defineLive`: tiempo real y presencia

```ts
function defineLive<T, Id, F>(resource: Resource<T, Id, F>, options: LiveOptions<T, Id>): Live<T, Id, F>

type LiveOptions<T, Id> = {
  subscribe(sink: LiveSink<T, Id>, ctx: CallContext): (() => void) | void // abre la fuente y devuelve cómo cerrarla
  retry?: (attempt: number) => number // espera antes de suscribirse otra vez; exponencial de 1 s a 30 s
  timeout?: number // lo que puede tardar en conectar antes de fallar con `timeout`; 20 s
  coalesce?: number // lo que se juntan los cambios antes de recargar las listas; 100 ms
}
type LiveSink<T, Id> = {
  emit(events: LiveEvent<T, Id> | readonly LiveEvent<T, Id>[]): void // un cambio o un lote (`docChanges()`)
  ready(): void // conectada: primer snapshot, `open` de un EventSource
  fail(error: unknown): void // se cierra y se suscribe otra vez con backoff, o al volver la red
}
type LiveEvent<T, Id> =
  | { type: typeof LiveEventType.created | typeof LiveEventType.updated; row: T }
  | {
      type:
        | typeof LiveEventType.created
        | typeof LiveEventType.updated
        | typeof LiveEventType.removed
        | typeof LiveEventType.restored
      id: Id
    }
  | { type: typeof LiveEventType.invalidate }

function useLive(
  live: Live,
  options?: { enabled?: boolean },
): {
  status: LiveStatus // connecting, live, error, closed
  error?: AppError
  errorText?: string // el motivo y `work.liveReconnecting`
  lastEventAt?: number
}
```

Es un `define…` aparte y no una opción de `defineResource`: el recurso se importa en el servidor (páginas, `resourceHandler`) y la fuente solo existe en el navegador, y su vida es la de los componentes que la usan, no la del recurso.

**Qué da:**

- Una fila (`row`) se escribe en la caché: cambia en su sitio en cada lista y ficha que la muestra.
- Después, las consultas del recurso se recargan como una recarga en segundo plano: una lista con `NewRows.hold` deja la fila nueva tras su botón "N filas nuevas" en lugar de moverse, y los contadores (`count` de la navegación) se actualizan. Un id sin fila recarga su ficha.
- Los componentes que usan la misma fuente comparten una suscripción, que se cierra un tick después del último (el segundo montaje de StrictMode no se suscribe dos veces).
- Un fallo no se queda cargando: es `LiveStatus.error` con su motivo, y se suscribe otra vez con backoff, o en cuanto vuelve la red (`online`). Una fuente que no conecta falla con `timeout`.

```ts
export const ordersLive = defineLive(orders, {
  subscribe(sink) {
    const source = new EventSource("/api/live/orders")
    source.addEventListener("open", () => sink.ready())
    source.addEventListener("message", (event) => sink.emit(JSON.parse(event.data)))
    source.addEventListener("error", () => sink.fail(new TypeError("The stream dropped.")))
    return () => source.close()
  },
})

// Firestore
defineLive(orders, {
  subscribe: (sink) =>
    onSnapshot(
      collection(db, "orders"),
      (snapshot) => {
        sink.emit(
          snapshot.docChanges().map((change) =>
            change.type === "removed"
              ? { type: LiveEventType.removed, id: change.doc.id }
              : {
                  type: change.type === "added" ? LiveEventType.created : LiveEventType.updated,
                  row: toOrder(change.doc),
                },
          ),
        )
      },
      sink.fail,
    ),
})
```

La presencia ("Ana está editando") sigue pendiente; `useLease` (§3.13) cubre el bloqueo de edición.

### 3.10 `defineSettings`

```ts
function defineSettings<S>(options: {
  key: string
  service: SettingsService<S>
  schema: StandardSchema<S>
  sections: { id: string; label: string; description?: string; fields: FieldDef<S>[]; danger?: DangerAction[] }[]
  save?: SettingsSave // SettingsSave.section (botón) o SettingsSave.field (al cambiar)
}): Settings<S>
```

**Qué da:**

- `<SettingsResourcePage settings={…} />`, sobre `SettingsPage`, `SettingsSection` y `SettingsRow`;
- un guardado por sección con el aviso de cambios sin guardar;
- "restablecer valores por defecto";
- la zona peligrosa con `SettingsDangerAction`, que lleva `data-agent-confirm`.

**Agentes:** `set` y `reset`. Para una acción peligrosa sin aprobación, `settled`.

**Tal como está construido.** Más sencillo que el diseño: un esquema, unos valores por defecto y un almacén; las secciones salen del esquema.

```ts
function defineSettings<Values>(options: {
  key: string // se guarda en settings.<key>; sus textos, en settings.<key> del catálogo
  schema: StandardSchema<unknown, Values> // valida cada escritura y lo leído: un campo rechazado toma su valor por defecto
  defaults: Values
  storage?: PreferencesStore // localPreferences() por defecto; cookiePreferences(), servicePreferences(service)…
  scope?: SettingsScope // SettingsScope.user (por defecto) o app, que pregunta can(SettingsAction.update)
  crossTab?: boolean // por defecto true
  label?: Text // por defecto settings.<key>.title, si no settingsScreen.title
}): Settings<Values>

type Settings<Values> = {
  getSnapshot(): { values: Values; loaded: boolean; saving: boolean; error: ServiceError | undefined }
  subscribe(listener): () => void
  read(raw: unknown): Values
  fromCookies(cookies: { get(name): { value } | undefined }): Values // en un componente de servidor
  load(): Promise<Values>
  check(options?: { session?; notAllowed? }): Allowed
  set(patch: Partial<Values>, options?): Promise<Allowed> // optimista; si el almacén falla, vuelve atrás y guarda el error
  apply(input: unknown, options?): Promise<Allowed> // lo mismo para valores de un formulario o un agente
  checkApply(input: unknown, options?): Allowed // síncrono
  reset(options?): Promise<Allowed>
  attach(): () => void // lee lo guardado y sigue a las otras pestañas
}

function settingsItem(settings, item: Partial<NavItem> & { to: string }): NavItem
function useSettings<Values>(settings: Settings<Values>): SettingsSnapshot<Values> & { allowed; set; reset }
function readSettings(...settings): Promise<Record<string, unknown>> // @eskais/app-sdk/next/server, para SettingsHydration
```

El almacén es el mismo `PreferencesStore` de las vistas guardadas, los borradores y el sidebar: no hay un segundo mecanismo. Con `cookiePreferences`, un layout de Next.js lee los valores con `readSettings` y se los da a `SettingsHydration`, de modo que el primer render ya muestra lo elegido. `NavSettings` (registry) dibuja la pantalla desde el esquema con los campos de `ResourceForm`, con las etiquetas de `settings.<key>.fields`, `descriptions` y `values`; los agentes leen `values()` y llaman a `set({...})`, que falla con el motivo del esquema o del permiso.

### 3.11 `defineNav`: el manifiesto de navegación

Un manifiesto alimenta el sidebar, la navegación móvil, las migas, la paleta ⌘K y el título de la página.

```ts
function defineNav(options: {
  router: RouterAdapter
  items: (NavGroup | NavItem)[]
  session?: Session
  preferences?: PreferencesStore // favoritos, recientes, grupos plegados
  title?: (trail: NavItem[]) => string // document.title
  shortcuts?: Shortcuts | ShortcutDef[] // los atajos propios; nav.shortcuts() añade los de las páginas
}): Nav

type NavItem = {
  id: string
  label: Text // msg("nav.settings"); navItem(resource) da el nombre del recurso en el idioma
  to: string
  icon?: Icon
  match?: NavMatch | ((pathname: string) => boolean) // por defecto NavMatch.prefix
  children?: NavItem[]
  badge?: NavBadge
  can?: ResourceAction | string | (() => boolean | Refusal) // sin permiso, el elemento no aparece
  shortcut?: string // "g c"
  keywords?: string[] // para ⌘K
  mobile?: boolean | { order: number } // como ShellRoute
  placements?: ShellPlacement[]
  crumb?: (params: Record<string, string>) => string | Promise<string> // migas con el nombre del registro
}
type NavGroup = { group: string; label?: Text; collapsible?: boolean; items: NavItem[] }
type NavBadge = ReactNode | { count: () => Promise<number>; refresh?: number; tone?: Tone }

function navItem(resource: Resource, overrides?: Partial<NavItem>): NavItem // label, icon, to, can, crumb y search salen del recurso
function count(resource: Resource, filter?: object): NavBadge // contador en vivo, con la caché del recurso
```

**Qué da:**

- el elemento activo según la ruta, con prefijos y rutas anidadas;
- grupos plegables que se recuerdan;
- contadores que se refrescan cuando cambia el recurso;
- los elementos sin permiso desaparecen;
- favoritos y recientes;
- migas con el nombre del registro (`Clientes › Acme S.L.`);
- `document.title`.

El manifiesto se traduce a las `ShellRoute` de `Shell`, así que `NavShell` es una envoltura fina.

`nav.routes()` genera las rutas de TanStack Router (basado en código) para cada recurso del manifiesto: lista, alta, ficha y edición, anidadas y tipadas. La aplicación escribe `rootRoute.addChildren(nav.routes())` una sola vez (§8, decisión 5).

**Acciones para agentes:**

| Acción         | Rechazo                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `navigate`     | id desconocido: `` `navigate` isn't available: no page named "x". `` · sin permiso: `` `navigate` isn't available: <motivo>. `` |
| `pin`, `unpin` |                                                                                                                                 |
| `pages`        | (devuelve el árbol visible)                                                                                                     |

```ts
export const nav = defineNav({
  router: tanstackRouter(router),
  session,
  preferences: localPreferences("backoffice"),
  items: [
    {
      group: "operations",
      label: "Operación",
      items: [
        navItem(customers, { shortcut: "g c" }),
        navItem(orders, { badge: count(orders, { status: OrderStatus.pending }), shortcut: "g o" }),
      ],
    },
    { group: "reference", label: "Datos maestros", collapsible: true, items: [navItem(countries)] },
    {
      group: "system",
      label: "Sistema",
      items: [{ id: "settings", label: "Ajustes", icon: SettingsIcon, to: "/settings", can: "settings.read" }],
    },
  ],
})
```

### 3.12 `memoryService`

```ts
function memoryService<T, Id>(
  resource: { schema: StandardSchema<T> } | StandardSchema<T>,
  options?: {
    seed?: number // el mismo seed da los mismos datos
    count?: number // por defecto 50
    rows?: T[] // o datos tuyos
    generate?: Partial<Record<Path<T>, (rng: Rng, i: number) => unknown>>
    latency?: number | [min: number, max: number] // para ver los estados de carga
    failRate?: number // para ver los errores
    versioned?: boolean
    softDelete?: boolean
  },
): ResourceService<T, Id>
```

Genera filas válidas a partir del esquema: emails, nombres, fechas en rango, enums y referencias a otro `memoryService`. Filtra, ordena, pagina y busca en memoria, igual que hoy `arraySource`. Sirve para:

- tests;
- documentación;
- el CLI de mockup;
- prototipos de pantallas antes de tener backend.

### 3.13 Trabajo en segundo plano: sondeo, bloqueos, reloj y tareas

```ts
function usePollUntil<T>(
  read: (ctx: CallContext) => Promise<T>,
  isDone: (data: T) => boolean,
  options?: {
    interval?: number
    backoff?: number
    maxInterval?: number
    timeout?: number
    whileHidden?: boolean
    enabled?: boolean
    key?: string | number
  },
): {
  status: PollStatus
  data?: T
  error?: AppError
  errorText?: string
  attempts: number
  cancel(): void
  restart(): void
}

function useLease(options: {
  start(ctx: LeaseContext): Promise<LeaseGrant> // rechaza si otro lo tiene
  heartbeat(ctx: LeaseContext): Promise<LeaseGrant>
  end(ctx: LeaseContext & { unloading: boolean }): Promise<void> | void
  every?: number // por defecto, la mitad del tiempo que le queda, o 30 s
  backoff?: (attempt: number) => number
  attempts?: number // fallos seguidos que lo pierden si la concesión no trae `expiresAt`; 5
  enabled?: boolean
  key?: string | number
}): { status: LeaseStatus; expiresAt?: Date; error?: AppError; errorText?: string; release(): void; acquire(): void }
type LeaseGrant = { expiresAt?: number | Date | string; token?: string } | void
type LeaseContext = CallContext & { token?: string }

function useNow(granularity?: Granularity): number | undefined // undefined en el servidor y al hidratar
function useCooldown(nextAvailableAt: number | Date | string | undefined): { ready: boolean; remainingMs?: number }

function defineJob<I, R>(options: {
  id: string // "orders.export": dónde se guardan sus ids y su texto por defecto, `jobs.<id>`
  label?: Text
  start(input: I, ctx: CallContext): Promise<string | { id: string }>
  status(id: string, ctx: CallContext): Promise<JobStatus<R>>
  cancel?(id: string, ctx: CallContext): Promise<void>
  result?(id: string, ctx: CallContext): Promise<R>
  poll?: { interval?; backoff?; maxInterval?; timeout? } // cada segundo, ×1,5 hasta 10 s
  store?: PreferencesStore // `sessionPreferences("app-sdk-jobs")`
  invalidates?: Resource[] | (() => Resource[])
}): Job<I, R>
function useJob(job): { runs; latest; start(input); canCancel(key); cancel(key); dismiss(key) }
function useJobs(jobs, options?: { onSettled?(run, job): void }): readonly JobRun[]
```

| Constante     | Valores                                                               |
| ------------- | --------------------------------------------------------------------- |
| `PollStatus`  | `idle`, `polling`, `paused`, `done`, `error`, `cancelled`             |
| `LeaseStatus` | `idle`, `acquiring`, `held`, `renewing`, `lost`, `released`, `failed` |
| `LiveStatus`  | `connecting`, `live`, `error`, `closed`                               |
| `Granularity` | `second`, `minute`                                                    |

- **`usePollUntil`** lee hasta que `isDone` dice que el resultado es final: verificar un pago al volver de la pasarela mientras el webhook no ha llegado. Lee a través de la política de errores del `DataLayer` (reintenta lo transitorio), las esperas crecen con `backoff`, se pausa con la pestaña oculta (`paused`) y `timeout` se rinde tras una última lectura con el texto `work.pollTimedOut`. La primera lectura espera un tick, así que el doble montaje de StrictMode no lee dos veces. `pollUntil` es el mismo bucle sin React.
- **`useLease`** mantiene un bloqueo del servidor mientras la pantalla está abierta. Se toma una vez (StrictMode incluido: la liberación del desmontaje espera un tick y el montaje siguiente la cancela), se renueva con `heartbeat`, que reintenta con backoff un fallo transitorio hasta que caduca, y se devuelve al desmontar, en `pagehide` (`unloading: true`, para un `fetch` con `keepalive`), con otra `key` o al cerrar la sesión. Un fallo permanente (`conflict`, `forbidden`, `not-found`) lo pierde: `LeaseStatus.lost`. `createLease()` es el controlador sin React.
- **`useNow`** comparte un temporizador por granularidad en toda la página: 200 filas con cuenta atrás no arrancan 200 intervalos. **`useCooldown`** cuenta segundos enteros hasta que algo puede volver a ejecutarse y deja de latir al llegar. `ServiceError.retryAt` lo alimenta desde `Retry-After` (cabecera, `retryAfter` del cuerpo o `details.retryAfter` de Firebase): `useCooldown(action.error?.retryAt)`.
- **`defineJob`** describe una tarea larga del servidor: `start` da su id, `status` se sondea con `pollUntil` y da el progreso, `cancel` la para y `result` lee lo que produjo. Los ids en curso se guardan en `sessionStorage`, así que una recarga los sigue. Una acción la lanza desde su `run`: `run: (_target, input, ctx) => exportOrders.start(input, ctx)`.
- **`NavJobs`** (item `nav-jobs`) pinta las tareas en un popover desde un botón de icono: barra de progreso, Cancelar, Descargar y Descartar, y un toast al terminar. Los agentes cancelan o descartan por su etiqueta, y un paso que no puede (sin `cancel`, una tarea en curso) falla con el motivo.

### 3.14 `defineCapability`: lo que permite el estado, no el rol

```ts
function defineCapability<S = void>(options: {
  id: string
  requires: (subject: S) => boolean // (doctor) => doctor.registration.verified
  reason: Text // msg("prescriptions.unverified")
  permission?: RegisteredOperation // la operación de definePermissions que se pregunta antes
}): Capability<S>

capability.check(subject, { session?, target?, locale?, notAllowed? }): Allowed
capability.state(subject, options): { enabled: boolean; reason: string | undefined }
useCapability(capability, subject, target?): { enabled; reason } // con la sesión y el idioma del DataLayer
```

- Primero el permiso (`permission`, con la sesión), después la capacidad: el primer rechazo gana y su motivo va al tooltip.
- `defineAction({ capabilities: [invoiceable] })` la pregunta por cada fila del objetivo, después de `can` y de la sesión (sin fila, en una acción sin recurso): el botón se apaga con el motivo y la llamada de un agente lanza `` `customers.issueInvoice` isn't available: Add the customer's tax id to invoice them. ``

### 3.15 `defineConsent`: aceptaciones legales con versión

```ts
function defineConsent(options: {
  document: string // "terms"
  version: string // "2026-11"
  href: string // dónde se lee
  required?: boolean // por defecto true
  title?: Text // por defecto consents.<document> del catálogo
  field?: string // el campo del formulario; por defecto el documento
}): Consent

consent.accept(at?): { document, version, acceptedAt } // lo que se envía
consent.isAccepted(value) // un registro de esta versión
consent.check(value, { locale?, labels? }): Allowed // consent.required del catálogo si falta
consent.schema // Standard Schema del campo; su error lleva el código ConsentIssue.required
withConsents(schema, [terms]) // el esquema de un formulario con sus consentimientos
```

`ConsentField` (§4.12) lo pinta dentro de un `Form`; un paso de `defineFlow` lo pide con `consents`. El texto es `consent.accept` del catálogo con el nombre del documento dentro de `<link>…</link>`, y `RichText` (de `@eskais/app-sdk/react`) pone el enlace dentro de la frase que escribe cada idioma, sin concatenar.

### 3.16 `defineUrlState` y `useUrlState`: estado en la URL

```ts
function defineUrlState<Values>(
  schema: StandardSchema<unknown, Values>,
  options?: { key?: string },
): {
  parse(search: string | URLSearchParams | Record<string, string | readonly string[] | undefined>): Values
  write(values: Values, search?: string): string // "" o "?…", sin los valores por defecto y con los demás parámetros
  defaults(): Values
}

function useUrlState<Values>(
  schema: StandardSchema<unknown, Values>,
  options?: { key?: string; push?: boolean },
): readonly [Values, (next: Partial<Values> | ((current: Values) => Partial<Values>)) => void]
```

Para filtros y pestañas fuera de una vista de recurso. Lee cada parámetro según el tipo del esquema (números, booleanos, listas repetidas); uno que el esquema rechaza se descarta y toma su valor por defecto, así que cada campo necesita `.default()` o ser opcional. `key` añade un prefijo (`orders.status`) para dos estados en una página. El hook va sobre el router del `DataLayer` (hash, TanStack Router o Next.js) y reemplaza la entrada del historial salvo con `push`. En Next.js, un componente de servidor lee lo mismo con `defineUrlState(schema).parse(await searchParams)`.

---

## 4. Componentes y hooks

Todos son items del registry y envuelven componentes de Eskais UI. Cualquier prop del componente envuelto se puede pasar.

| Componente         | Envuelve                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `ResourcePage`     | `PageLayout`, `PageHeader`, `Tabs` (ámbitos), `ResourceTable`, `ResourceForm`, `ConfirmDialog` |
| `ResourceTable`    | `ServerDataTable` (+ `FilterScope`, `FilterSearch`, barra de selección)                        |
| `ResourceList`     | `ServerList` + `ListItem`                                                                      |
| `ResourceForm`     | `Form` / `FormDialog` / `Drawer` + `FormField` + `FieldSet`                                    |
| `ResourceCombobox` | `ServerCombobox`                                                                               |
| `ResourceDetail`   | `PageHeader`, `Card`, `DescriptionList`, `Tabs`                                                |
| `NavShell`         | `Shell` (`Topbar`, `Sidebar`, `MobileNav`, paleta)                                             |
| `NavCommand`       | `CommandDialog` + `Command`                                                                    |
| `NavBreadcrumb`    | `Breadcrumb`                                                                                   |
| `ResourceFlow`     | `Form` + `StepFormProgress` + `FormActions` + `ConsentField`                                   |
| `ConsentField`     | `FormField` + `Checkbox` + `Link`                                                              |

### 4.1 `ResourcePage`

```tsx
type ResourcePageProps<T> = {
  resource: Resource<T>
  view?: View<T> | ViewOptions // por defecto defineView(resource)
  form?: ResourceFormMode | false // por defecto ResourceFormMode.dialog
  detail?: ResourceDetailMode | false // abrir una fila: ficha o editar
  baseFilter?: Partial<F> // fijo, no se ve en los filtros
  scopes?: ViewOptions["scopes"]
  rowActions?: Action<T>[]
  bulkActions?: Action<T>[]
  headerActions?: ReactNode
  importer?: Import<T>
  exporter?: boolean | { formats: FileFormat[] }
  empty?: ReactNode // estado vacío con la primera acción
  title?: ReactNode
  description?: ReactNode
  eyebrow?: ReactNode
}
```

```tsx
<ResourcePage resource={customers} />

<ResourcePage
  resource={customers}
  form={ResourceFormMode.drawer}
  baseFilter={{ tenant: tenantId }}
  scopes={customersView.scopes}
  rowActions={[blockCustomer]}
  bulkActions={[blockCustomer]}
  importer={customerImport}
  exporter={{ formats: [FileFormat.csv] }}
/>
```

### 4.2 `ResourceTable`

```tsx
type ResourceTableProps<T> = {
  resource: Resource<T>
  view?: View<T> // o el estado controlado:
  filter?: Partial<F> // filtro fijo (maestro-detalle)
  columns?: (Path<T> | ColumnDef<T>)[] // subconjunto u overrides
  actions?: Action<T>[] | false
  selection?: SelectionMode
  onRowOpen?: (row: T) => void // por defecto, la ruta de detalle o la edición
  toolbar?: boolean | ReactNode // búsqueda + filtros + vistas + columnas
} & Omit<ServerDataTableProps<T>, "source" | "columns">
```

```tsx
<ResourceTable
  resource={orders}
  filter={{ customerId: customer.id }}
  columns={["number", "total", "status"]}
  toolbar={false}
/>
```

Con `NavScreen`, `lists={{ customers: <CustomersList /> }}` pone una lista propia (un `ResourcePage` con `importer` o más formatos de exportación) por la clave del recurso, sin que el módulo del recurso importe la pantalla.

**Exportar.** `exporter` es `true` ("Exportar CSV", por defecto), `false` o `{ formats: [FileFormat.csv, FileFormat.xlsx] }`, que pone un menú "Exportar" con CSV y Excel. Ambos usan las columnas visibles de la tabla con sus etiquetas en el idioma, el filtro y el orden de la vista, y el límite `exportLimit`. En el `.xlsx`, los números, los booleanos y las fechas son celdas con tipo (suman, ordenan como fechas) y el texto va en cadenas en línea, nunca como fórmula. Fuera de la tabla: `exportXlsx(resource, query, { columns, context, sheet? }, tooLarge)` y `toXlsx(rows, columns, { sheet? })`, que da un `Blob`; el escritor se carga con `import()` y comprime con `CompressionStream`.

### 4.3 `ResourceList`

```tsx
<ResourceList
  resource={customers}
  item={(c) => ({ title: c.name, description: c.email, meta: c.country.name, avatar: c.avatarUrl })}
  onItemOpen={(c) => nav.navigate(customers.paths.detail(c.id))}
/>
```

Sin `item`, la tarjeta sale de las columnas con `mobile`. `ResourcePage` usa `ResourceList` en pantallas estrechas.

### 4.4 `ResourceForm`

```tsx
type ResourceFormProps<T> = {
  resource: Resource<T>
  id?: Id // sin id: alta
  defaults?: Partial<T>
  mode?: ResourceFormMode // por defecto ResourceFormMode.inline
  trigger?: ReactElement // para dialog/drawer
  open?: boolean
  onOpenChange?: (open: boolean) => void
  fields?: (Path<T> | FieldDef<T> | FieldGroup<T>)[] // subconjunto u overrides
  layout?: FormLayout
  draft?: boolean | DraftOptions // por defecto true
  review?: boolean // paso de revisión de FormDialog
  onSaved?: (row: T) => void
  children?: (api: { fields: ReactNode; actions: ReactNode; form: TypedForm<T> }) => ReactNode // salida: maquetación propia
}
```

```tsx
<ResourceForm resource={customers} id={params.id} onSaved={() => nav.navigate("/customers")} />
<ResourceForm resource={customers} mode={ResourceFormMode.dialog} trigger={<Button>Nuevo cliente</Button>} />
<ResourceForm resource={customers} id={id} fields={["name", "email"]} mode={ResourceFormMode.drawer} />
```

**Qué da:**

- carga la fila con `id` y muestra un esqueleto mientras llega;
- valida con el esquema;
- pone los errores del servidor en su campo;
- foco en el primer error;
- borrador y aviso de cambios sin guardar;
- conflictos de versión;
- al guardar, invalida la caché y muestra un toast con "Deshacer" en las ediciones.

### 4.5 `ResourceCombobox`

```tsx
<ResourceCombobox resource={countries} value={countryId} onValueChange={setCountryId} />
<ResourceCombobox resource={tags} multiple value={tagIds} onValueChange={setTagIds} filter={{ active: true }} create />
```

Busca en el servidor y muestra `title` y `description`. Carga lo elegido con `getMany` aunque no esté en la página. Con `create`, ofrece "Crear «x»" (el `ComboboxCreate` de UI SDK) si la sesión puede crear:

- `create` o `CreateMode.text` (por defecto) crea al momento con el texto en el `titleField` del recurso (la prop `createValues` lo cambia), validado con su esquema; el error sale bajo la opción.
- `CreateMode.form` abre un `ResourceForm` de alta rápida en un diálogo con el texto ya puesto. Lo da `ResourceForm` a sus campos, o `ResourceQuickCreate` fuera de un formulario; el diálogo nunca queda dentro del `<form>` de fuera.

Después elige el registro nuevo. Los agentes crean con el grupo "Quick create country": `create({ text } | { values })`.

### 4.6 `ResourceDetail`

```tsx
<ResourceDetail
  resource={customers}
  id={params.id}
  actions={[blockCustomer]}
  sections={[{ id: "main", fields: ["email", "country.name", "status"] }]}
  tabs={[
    {
      id: "orders",
      label: "Pedidos",
      content: (c) => <ResourceTable resource={orders} filter={{ customerId: c.id }} />,
    },
    { id: "activity", label: "Actividad", feed: activityFeed },
  ]}
/>
```

Muestra el título, el estado, las acciones, las secciones de datos (`DescriptionList`), las pestañas, la auditoría al pie y la presencia si hay `defineLive`. Cuando el registro no existe, muestra un estado vacío "no encontrado"; si es por permisos, otro distinto (según `ServiceErrorKind.notFound` o `ServiceErrorKind.forbidden`).

### 4.7 `NavShell`

```tsx
<NavShell
  nav={nav}
  brand={<Logo />}
  account={<AccountMenu placement="sidebar" user={user} />}
  actions={<NotificationsButton feed={feed} />}
>
  <NavBreadcrumb nav={nav} />
  <Outlet />
</NavShell>
```

Recibe las props de `Shell` (densidad del sidebar, `sidebarPlacement`…) y le pasa las rutas generadas del manifiesto. La paleta del `Shell` se sustituye por `NavCommand`.

### 4.8 `NavCommand`

```tsx
<NavCommand nav={nav} actions={[blockCustomer]} search={[customers.search, orders.search]} />
```

Incluye:

- las páginas (con atajo);
- los favoritos y los recientes;
- las acciones globales ("Nuevo cliente", "Importar clientes…");
- las acciones de la fila abierta;
- la búsqueda en los `SearchProvider`, con los resultados agrupados por recurso.

Se abre con ⌘K.

### 4.9 `NavBreadcrumb`

```tsx
<NavBreadcrumb nav={nav} /> // Clientes › Acme S.L. › Editar
```

### 4.9.1 `NavIdleTimeout`

```tsx
<NavIdleTimeout after={15 * 60_000} warnFor={60_000} onIdle={() => authClient.signOut()} />
```

El aviso de inactividad con su cuenta atrás ("Se cerrará tu sesión en 0:42"), "Seguir conectado" y "Cerrar sesión", con los textos `session.*` del catálogo. "Cerrar sesión" lleva `data-agent-confirm`. Acepta también `timeout={createIdleTimeout(…)}`.

### 4.9.2 `NavSettings`

```tsx
<NavSettings settings={preferences} fields={["density", "pageSize"]} layout="grid" />
```

La pantalla de un `defineSettings`, con los textos `settingsScreen.*` y `settings.<key>.*` del catálogo. Unos ajustes de la aplicación que la sesión no puede cambiar se ven de solo lectura, con el motivo.

### 4.10 Hooks (`@eskais/app-sdk/react`)

```ts
function useResourceList<T, F>(
  resource: Resource<T, any, F>,
  options?: { view?: View<T, F>; filter?: Partial<F>; enabled?: boolean; refresh?: RefreshPolicy },
): {
  rows: T[]
  total: TotalInfo
  state: ViewState<F>
  setState(patch: Partial<ViewState<F>>): void
  isLoading: boolean
  isFetching: boolean
  error?: ServiceError
  refetch(): void
  newRows: number // filas que una recarga en segundo plano retiene
  showNewRows(): void
}

// Una lista sin fin para feeds y pantallas estrechas: por cursor si el servicio lee por cursor, por página si no;
// cada fila una vez. La organización y el usuario de la sesión (`sessionScope`) van en su clave.
function useResourceFeed<T, Id, F>(
  resource: Resource<T, Id, F>,
  options?: {
    filter?: Partial<F>
    search?: string
    sort?: SortSpec[]
    size?: number
    enabled?: boolean
    refresh?: RefreshPolicy
  },
): {
  rows: T[]
  hasMore: boolean
  loadMore(): void
  isLoading: boolean
  isFetching: boolean
  isLoadingMore: boolean
  error?: ServiceError
  refetch(): void
}

function useResource<T, Id>(
  resource: Resource<T, Id>,
  id: Id | undefined,
  options?: { paths?: readonly string[] },
): { row?: T; version?: Version; isLoading: boolean; error?: ServiceError; refetch(): void }

function useResourceMutations<T, Id>(
  resource: Resource<T, Id>,
): {
  create(input, options?: WriteOptions): Promise<T>
  // version: la que se leyó (un EditConflict si hay otra más nueva); base: el registro de partida para el conflicto;
  // optimistic: true mezcla el patch en cada copia en caché al momento, o una función da la fila; se revierte si falla
  update(
    id: Id,
    patch,
    options?: WriteOptions & { version?: Version; base?: T; optimistic?: boolean | ((row: T) => T) },
  ): Promise<T>
  remove(target, options?: WriteOptions & { version?: Version }): Promise<void>
  restore(target, options?: WriteOptions): Promise<void>
}
// WriteOptions = { signal?: AbortSignal; idempotencyKey?: string }

function useAction<T, I, R>(
  action: Action<T, I, R>,
  target?: ActionTarget<T>,
): {
  run(input?: I, options?: { target?: ActionTarget<T>; idempotencyKey?: string }): Promise<R | undefined>
  status: ActionStatus
  pending: boolean
  allowed: true | Refusal
  error?: AppError
  errorText?: string
  feedback?: Feedback
  result?: R
  reset(): void
}

// Una acción fuera de useAction (un menú, la paleta): su `optimistic` y su revertido, la política de errores y el refresco.
function runAction<T, I, R>(
  client: QueryClient,
  action: Action<T, I, R>,
  target: ActionTarget<T>,
  input: unknown,
  layer: { session; errors; idempotencyKey? },
): Promise<R>

// Las piezas del cambio optimista, para un hook propio: cada copia en caché de esas filas, y su vuelta atrás.
function changeCachedRows<T, Id>(
  client: QueryClient,
  resource: Resource<T, Id>,
  ids: Iterable<string>,
  change: (row: T) => T,
): Promise<CacheSnapshot>
function restoreCache(client: QueryClient, snapshot: CacheSnapshot): void

function useNav(nav: Nav): {
  current?: NavItem
  trail: TrailEntry[]
  items: NavItem[]
  location
  snapshot
  navigate(id: string): void
}
function useSession(): Session | undefined

function useIdleTimeout(options: IdleTimeoutOptions | IdleTimeout): IdleSnapshot & {
  secondsLeft: number // del aviso; 0 fuera de él
  stay(): Allowed
  end(reason?): Promise<void>
  hold(name: string): () => void
}
function useIdleHold(name: string, active?: boolean): void
function useSettings<Values>(settings: Settings<Values>): SettingsState<Values>
function useUrlState<Values>(schema, options?: { key?; push? }): readonly [Values, SetUrlState<Values>]
function useFormat(options?: { timeZone?; currency? }): Formatter

function usePermission(operation: RegisteredOperation, target?: { resource?; row? }): true | Refusal
function usePermissionSession(permissions, payload: SessionPayload | null, locale?: Locale): Session | undefined

function useDraft<V>(options: DraftOptions | undefined): { draft?: Draft<V>; snapshot: DraftSnapshot }
function useFlow<V>(flow: Flow<V>, options?: { key?: string }): FlowSnapshot<V> & { run: FlowRun<V> }
function useCapability<S>(capability: Capability<S>, subject: S, target?: PermissionTarget): { enabled; reason }
function RichText(props: { text: string; tags: Record<string, ReactElement> }): ReactNode // "<link>…</link>" → el elemento

// confirm → true | false (Cancelar y Escape), prompt → texto | null, alert → void. Uno a la vez; NavDialogs los dibuja.
function useDialogs(): {
  confirm(request: { title; description?; destructive?; confirmLabel?; cancelLabel?; agentConfirm? }): Promise<boolean>
  alert(request: { title; description?; confirmLabel? }): Promise<void>
  prompt(request: { title; label?; defaultValue?; placeholder?; required? }): Promise<string | null>
}
```

#### Política de recarga

`defineResource({ refresh: { onFocus, onReconnect, interval, staleTime, newRows } })` dice cuándo recargan solas sus listas y fichas; `ResourcePage`, `ResourceTable` y `useResourceList` aceptan `refresh` propio. Por defecto: sin recarga al enfocar, sí al reconectar, sin sondeo, 30 s frescos y `NewRows.hold`. Con `hold`, una recarga en segundo plano que trae filas que la tabla no mostraba no la reordena: las filas visibles se actualizan en su sitio y las nuevas esperan tras un botón "N filas nuevas" (`newRows` del catálogo) que las muestra; la selección y el scroll se mantienen. Una recarga tras un cambio hecho en este navegador las muestra directamente. `holdNewRows(shown, fresh, idOf)` es la mezcla pura, y `useHeldSource`/`useNewRows` la llevan a un `PageSource` propio.

El proveedor:

```tsx
<DataLayer
  client={createDataClient()}
  session={session}
  router={router}
  locale={locale}
  errors={errors}
  preferences={preferences}
>
  <App />
</DataLayer>
```

`DataLayer` usa el `QueryClient` de `server-data` (`createDataClient()` del ítem `server-data`), de modo que los componentes `Server…` y `Resource…` comparten la misma caché. `locale` es obligatorio (un `Locale` de `defineLocale`). Cuando cambian el usuario o la organización de la sesión, descarta todas las lecturas del App SDK antes de pintar y vuelve a leer lo que hay en pantalla; las listas y los feeds, además, llevan `sessionScope(session)` en su clave, así que otro usuario nunca ve las filas del anterior.

### 4.11 `ResourceActionButton`: cualquier acción como botón

Del ítem `resource-actions`. Es la forma de poner una acción en una ficha, una tarjeta o una barra, sin copiar botones de descarga o de recordatorio:

```tsx
<ResourceActionButton action={sendReminder} target={{ kind: ActionTargetKind.row, row }} />
<ResourceActionButton action={remind} target={{ kind: ActionTargetKind.rows, rows }} /> // masiva
<ResourceActionButton action={exportReport} /> // sin destino: una acción global
```

- Muestra la ejecución como pendiente, y una segunda pulsación espera a la primera.
- Está desactivado con el motivo de `can` y de la sesión en su tooltip, también cuando confirma o pide datos; un agente que lo pulsa recibe el rechazo.
- Confirma antes (una destructiva lleva `data-agent-confirm`) o abre un `FormDialog` con su `input`.
- Avisa del resultado con un toast con Deshacer, redacta el error por su razón y revierte un `optimistic` que falla, diciéndolo (`reverted`).

`ResourceActionAgent` la registra para agentes, y `runActionNow` la lanza desde un menú o la paleta.

### 4.11 `ResourceFlow`

```tsx
<ResourceFlow
  flow={newCustomer}
  label="Nuevo cliente"
  steps={{ details: <DetailsFields />, billing: <BillingFields /> }} // FormFields por paso
  completed={<Created />}
  progressKey={user.id}
/>
```

- El progreso es una lista ordenada (`StepFormProgress`) con el paso actual en `aria-current="step"`; el título del paso recibe el foco al avanzar o volver.
- Siguiente valida el paso con `flow.stepSchema(step)` y corre su `guard`; un rechazo aparece en `FormRootError`. En el último paso, Terminar llama a `onComplete`.
- Los consentimientos del paso se añaden como `ConsentField`.
- Un progreso retomado muestra un aviso con la fecha y "Empezar de nuevo" (con `data-agent-confirm`).
- Agentes: `next`, `back`, `goTo` y `complete` en su grupo; un movimiento que no ocurre falla con el motivo.

### 4.12 `ConsentField`

```tsx
<Form schema={withConsents(signup, [terms])} onSubmit={create}>
  <ConsentField consent={terms} showVersion />
</Form>
```

Una casilla cuyo valor es el registro `{ document, version, acceptedAt }`; la etiqueta es `consent.accept` con el enlace dentro. Sin marcar y obligatoria, el formulario no se envía y el campo muestra `consent.required`.

---

## 5. Ejemplo completo: un backoffice

Un backoffice ficticio con clientes, pedidos, países (datos de referencia) y ajustes.

```ts
// schemas.ts
export const CustomerStatus = { active: "active", blocked: "blocked" } as const
export type CustomerStatus = (typeof CustomerStatus)[keyof typeof CustomerStatus]
export const OrderStatus = { pending: "pending", paid: "paid", shipped: "shipped", cancelled: "cancelled" } as const
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus]

export const country = z.object({ id: z.number(), code: z.string().length(2), name: z.string() })
export const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120),
  email: z.email(),
  countryId: z.number(),
  country: country.optional(), // expandido por el servidor en la lista
  status: z.enum(CustomerStatus), // Zod 4 acepta un objeto as const
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export const order = z.object({
  id: z.number(),
  number: z.string(),
  customerId: z.number(),
  total: z.number(),
  status: z.enum(OrderStatus),
  placedAt: z.iso.datetime(),
})
```

```ts
// resources.ts
const versioned = { version: { read: VersionRead.etag, send: VersionSend.ifMatch } }
const api = (path: string) => (import.meta.env.DEV ? undefined : restService(path, versioned))

export const countries = defineResource<Country>()({
  key: "countries",
  label: { one: "País", other: "Países" },
  icon: GlobeIcon,
  schema: country,
  service: api("/api/countries") ?? memoryService(country, { rows: seedCountries }),
  title: (c) => c.name,
  description: (c) => c.code,
  can: (action) => action === ResourceAction.list || action === ResourceAction.get, // solo lectura
  staleTime: 60 * 60_000,
})

export const customers = defineResource<Customer>()({
  key: "customers",
  label: { one: "Cliente", other: "Clientes" },
  icon: UsersIcon,
  schema: customer,
  service: api("/api/customers") ?? memoryService(customer, { seed: 7, count: 300, latency: [80, 400] }),
  title: (c) => c.name,
  description: (c) => c.email,
  columns: [
    { key: "name", sortable: true, mobile: MobileSlot.title },
    { key: "email", mobile: MobileSlot.description },
    { key: "country.name", label: "País", mobile: MobileSlot.meta },
    {
      key: "status",
      as: ColumnKind.status,
      tones: { [CustomerStatus.active]: Tone.success, [CustomerStatus.blocked]: Tone.destructive },
    },
  ],
  fields: [
    { key: "name" },
    { key: "email", as: FieldKind.email },
    { key: "countryId", as: FieldKind.resource, resource: () => countries, label: "País" },
  ],
  filters: [
    { key: "status", as: FilterKind.select },
    { key: "countryId", as: FilterKind.resource, resource: () => countries },
  ],
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
})

export const orders = defineResource<Order>()({
  key: "orders",
  label: { one: "Pedido", other: "Pedidos" },
  icon: PackageIcon,
  schema: order,
  service: api("/api/orders") ?? memoryService(order, { seed: 7, count: 2000 }),
  title: (o) => o.number,
  columns: [
    { key: "number", sortable: true },
    { key: "total", as: ColumnKind.currency, align: Align.end, sortable: true },
    {
      key: "status",
      as: ColumnKind.status,
      tones: {
        [OrderStatus.pending]: Tone.warning,
        [OrderStatus.paid]: Tone.info,
        [OrderStatus.shipped]: Tone.success,
        [OrderStatus.cancelled]: Tone.neutral,
      },
    },
    { key: "placedAt", as: ColumnKind.relativeTime, sortable: true },
  ],
  filters: [
    { key: "status", as: FilterKind.multiSelect },
    { key: "placedAt", as: FilterKind.dateRange },
    { key: "customerId", as: FilterKind.resource, resource: () => customers },
  ],
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
})

export const orderScopes = [
  { id: "pending", label: "Pendientes", filter: { status: [OrderStatus.pending] }, count: true },
  { id: "all", label: "Todos", filter: {} },
]
```

```ts
// actions.ts
export const blockCustomer = defineAction({/* §3.2 */})
export const cancelOrder = defineAction({
  id: "orders.cancel",
  label: "Cancelar pedido",
  resource: orders,
  scope: [ActionScope.row, ActionScope.bulk],
  confirm: { tone: Tone.destructive },
  can: (o) =>
    o && o.status !== OrderStatus.pending ? { allowed: false, reason: "Solo se cancelan pedidos pendientes." } : true,
  run: (target, _, ctx) => ordersApi.cancel(target, ctx),
  optimistic: (o) => ({ ...o, status: OrderStatus.cancelled }),
})
export const customerImport = defineImport(customers, {
  match: { "E-mail": "email", País: "countryId" },
  mode: ImportMode.upsert,
  key: "email",
})
```

```ts
// settings.ts
export const storeSettings = defineSettings({
  key: "store",
  service: restSettings("/api/settings/store"),
  schema: storeSettingsSchema,
  save: SettingsSave.section,
  sections: [
    { id: "general", label: "General", fields: [{ key: "storeName" }, { key: "currency", as: FieldKind.select }] },
    { id: "orders", label: "Pedidos", fields: [{ key: "autoCancelAfterDays", as: FieldKind.number }] },
    {
      id: "danger",
      label: "Zona peligrosa",
      fields: [],
      danger: [{ id: "purge", label: "Borrar pedidos cancelados", run: purgeCancelled }],
    },
  ],
})
```

```tsx
// app.tsx (TanStack Router)
export const nav = defineNav({/* §3.11 */})

const routeTree = rootRoute.addChildren([
  ...nav.routes(), // clientes (con CustomerDetail como ficha), pedidos y países
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    component: () => <SettingsResourcePage settings={storeSettings} />,
  }),
])

function Root() {
  return (
    <DataLayer client={createDataClient()} session={session} router={nav.router}>
      <NavShell nav={nav} brand={<Logo />} account={<AccountMenu placement="sidebar" user={session.user} />}>
        <NavBreadcrumb nav={nav} />
        <Outlet />
        <NavCommand nav={nav} actions={[blockCustomer, cancelOrder]} search={[customers.search, orders.search]} />
      </NavShell>
    </DataLayer>
  )
}

function CustomerDetail({ id }: { id: number }) {
  return (
    <ResourceDetail
      resource={customers}
      id={id}
      actions={[blockCustomer]}
      tabs={[
        {
          id: "orders",
          label: "Pedidos",
          content: (c) => <ResourceTable resource={orders} filter={{ customerId: c.id }} actions={[cancelOrder]} />,
        },
      ]}
    />
  )
}
```

**Resultado, sin más código:**

- **Clientes:**
  - tabla con búsqueda, filtros por estado y país, orden, paginación y URL compartible;
  - vistas guardadas y columnas configurables;
  - alta y edición en diálogo con un combobox de país que busca en el servidor;
  - bloquear con motivo, confirmación y deshacer;
  - importación CSV con vista previa y exportación CSV;
  - lista en móvil.
- **Pedidos:** ámbitos por estado con contadores, cancelación masiva sobre "todos los que cumplen el filtro" y el contador de pendientes en el sidebar.
- **Países:** solo lectura, sin botones de alta ni borrado, porque `can` lo impide.
- **Ajustes:** secciones, guardado por sección y zona peligrosa.
- **⌘K:** páginas, atajos `g c` y `g o`, "Nuevo cliente", "Importar clientes…" y búsqueda de clientes y pedidos.
- **Agentes:** pueden listar, crear, editar, bloquear, cancelar y navegar. Lo destructivo pasa por la aprobación de una persona, y lo que no se permite falla con su motivo.
- **Sin backend:** en desarrollo todo funciona con `memoryService`.

---

## 6. Esquemas y textos

### 6.1 Standard Schema

Vale cualquier esquema que implemente Standard Schema v1: Zod 4, Valibot 1, ArkType 2 o Effect Schema. `form` ya valida así. Para **deducir** campos y columnas, la capa lee el JSON Schema del esquema mediante un adaptador por librería. La primera versión trae `zodIntrospect` (`z.toJSONSchema`); `valibotIntrospect` y `arktypeIntrospect` llegarán después (§8, decisión 3). Sin introspección, la validación funciona igual, pero `columns` y `fields` se declaran a mano.

### 6.2 Qué se deduce

| Del esquema                                                         | Se deduce                                                                                                   |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `string`                                                            | `FieldKind.text`; `email`, `url` o `uuid` según su formato; `FieldKind.textarea` con `maxLength` > 255      |
| `number` / `integer`                                                | `FieldKind.number` (`NumberInput`); `min` y `max`                                                           |
| `boolean`                                                           | `FieldKind.switch` en formularios, `ColumnKind.boolean` en tablas                                           |
| `enum`                                                              | `FieldKind.select` (`FieldKind.radio` con 4 opciones o menos); `ColumnKind.status` en tablas si hay `tones` |
| `date`, `date-time`, `time`, `duration`                             | `DatePicker`, `DateTimePicker`, `TimeField`, `DurationInput`                                                |
| `array` de `string`                                                 | `FieldKind.tags`                                                                                            |
| `xxxId` con `resource` declarado                                    | `ResourceCombobox`                                                                                          |
| `required`, `minLength`, `pattern`…                                 | Validación y marca de obligatorio                                                                           |
| `title` y `description` del JSON Schema (`.meta({ title })` en Zod) | Etiqueta y ayuda                                                                                            |
| `readOnly`                                                          | Solo lectura en edición; se excluye del alta                                                                |

Todo se puede sobrescribir en `fields` y `columns`.

### 6.3 Textos e idiomas

- **Ningún texto visible por defecto en un idioma concreto**, igual que en el resto de Eskais UI. Las etiquetas salen del esquema, de `label` o de `labels`.
- Los textos genéricos ("Nuevo {one}", "Editar", "Eliminar", "Deshacer", "No hay {other}", "Mostrando 21–40 de 312", "Solo en este navegador") van en los catálogos ICU del paquete (`locales/en.json`, `locales/es.json`), que se dan a `DataLayer` como un `Locale` (§2.10). `dataLabelsEn` y `dataLabelsEs` siguen funcionando con la prop `labels`, obsoleta.
- Las únicas excepciones son las etiquetas accesibles, que se pueden sobrescribir. Llevan un valor en inglés, como el resto del registry.
- Funciona con cualquier librería de traducción: `fromNextIntl`, `fromI18next` y `fromIntl`, y cualquier texto de un `define…` acepta un `string`, `msg("clave")` o una función `(t) => string` (§2.10).

---

## 7. Fases

La API es la de este documento en las dos fases: la segunda **añade** piezas, sin cambiar las de la primera.

### Fase 1

Construido además en la fase 1: relaciones de primera clase (§3.1.1), `springService`, `betterAuthSession`, la barra de vistas guardadas, grupos plegables en la navegación, atajos registrados, crear desde el combobox, importar CSV (`defineImport`, `ResourceImport`) y todos los `FieldKind` en formularios, tablas y fichas.

- Núcleo:
  - constantes (§2.0), `CallContext`;
  - `ResourceService`, `Query`, `ServiceError`, `Session` (genérica, `fromCasl`, `betterAuthSession`), `RouterAdapter` (`tanstackRouter`, `hashRouter`, `historyRouter`), `PreferencesStore`;
  - `restService`, `springService`, `memoryService`, `fromPageSource`;
  - `zodIntrospect`.
- `define*`:
  - `defineResource`;
  - `defineAction`;
  - `defineView` (URL, ámbitos, presets, vistas en el navegador, selección por ids y por consulta);
  - `defineNav` (`navItem`, `count`, favoritos y recientes);
  - `defineDraft`, integrado en `ResourceForm`.
- Exportación CSV en el cliente.
- Componentes: `ResourcePage`, `ResourceTable`, `ResourceList`, `ResourceForm`, `ResourceCombobox`, `ResourceDetail` (sin feed), `NavShell`, `NavCommand` (páginas y acciones), `NavBreadcrumb`; rutas con `nav.routes()`, `resourceRoutes`, `resourceRoute.*` y el comando `app-sdk routes`.
- Hooks y `DataLayer`.
- Documentación en ui.eskais.com, con el backoffice de §5 como demo sobre `memoryService`.
- Lint: `p-otero/no-loose-semantic-literals` activa en `packages/app-sdk`.

### Fase 2

1. Conflictos de versión.
2. `ViewStore` (vistas guardadas en servidor) y `SearchProvider` (búsqueda en ⌘K).
3. `defineImport`, exportación en servidor y xlsx, y `JobService`.
4. `defineFlow`.
5. `defineShortcuts` (ventana de ayuda con `?`, detección de conflictos). Hecho (§3.8).
6. `defineSettings`. Hecho, con almacenes en local, cookie y servidor (§3.10), junto al cierre por inactividad (§2.5), `useUrlState` (§3.13) y `format` (§2.11).
7. `FeedService` (notificaciones, historial en `ResourceDetail`) y `UploadService` (campos `FieldKind.file` y `FieldKind.image`).
8. `MetricSource` y bloques de panel.
9. `defineLive` y presencia.
10. `fromEffect`, `clerkSession`, `reactRouter`, `valibotIntrospect` y `arktypeIntrospect`. Next.js ya está hecho (§8, decisión 5): `useNextRouter`, `navPage`, `resourcePage`, `nextSession` y `resourceHandler`; falta `app-sdk routes --next`.

---

## 8. Decisiones

1. **Nombre: App SDK.** En npm, `@eskais/app-sdk` (organización `eskais`); los hooks en `@eskais/app-sdk/react`; el comando `app-sdk` (`app-sdk routes`); la carpeta `packages/app-sdk`. Los bloques del registry siguen llamándose `resource-*` y `nav-*`.
2. **TanStack Query es dependencia fija de `@eskais/app-sdk/react`.**
   - `server-data` ya la usa, así que no añade nada nuevo al consumidor.
   - SWR no tiene la profundidad de mutaciones e invalidación que hace falta (optimista con reversión, invalidación por prefijo, `signal` en cada consulta).
   - RTK Query obliga a usar Redux.
3. **Esquemas: Zod primero.** `zodIntrospect` en la fase 1; Valibot y ArkType después. La validación con Standard Schema funciona con cualquiera desde el principio.
4. **Routers de la fase 1: TanStack Router, `hashRouter` y `historyRouter`** (pushState sin librería; necesita que el servidor devuelva `index.html` para cualquier ruta). Next.js App Router, con `useNextRouter`, se adelantó de la fase 2; React Router sigue en ella. Cuál elegir: §2.6.
5. **Rutas: segmentos de ruta reales, nunca parámetros de búsqueda.** Con `ResourceFormMode.page`, alta, ficha y edición son páginas con su URL:

   | Pantalla | Ruta                  |
   | -------- | --------------------- |
   | Lista    | `/customers`          |
   | Alta     | `/customers/new`      |
   | Ficha    | `/customers/$id`      |
   | Edición  | `/customers/$id/edit` |
   - Los segmentos se configuran en el recurso: `routes: { base: "clientes", create: "nuevo", edit: "editar" }` da `/clientes/nuevo` y `/clientes/$id/editar`.
   - Los parámetros de búsqueda (`?status=…&page=2`) quedan solo para el estado de la vista (§3.3), nunca para decidir qué pantalla se ve.
   - **Los modos `ResourceFormMode.dialog` y `ResourceFormMode.drawer` no cambian la URL:** el formulario se abre encima de la lista y, al cerrarlo, la URL sigue igual.

   **TanStack Router basado en código.** `nav.routes()`, que da `defineNav`, genera las rutas anidadas y tipadas de cada recurso del manifiesto. La aplicación las añade una sola vez:

   ```tsx
   const routeTree = rootRoute.addChildren([
     ...nav.routes(), // /customers, /customers/new, /customers/$id, /customers/$id/edit, /orders…, /countries…
     ...resourceRoutes(auditLog, { parent: rootRoute }), // un recurso que no está en el menú
     settingsRoute,
   ])
   ```

   Cada ruta generada lleva:
   - el componente (`ResourcePage`, `ResourceForm` o `ResourceDetail`, o el que indique el recurso con `routes.detail`);
   - el parseo de `$id` con el tipo del `Id`;
   - un `loader` que precarga `customers.get(id)` en la caché compartida;
   - carga diferida de alta y edición.

   Los enlaces quedan tipados (`<Link to="/customers/$id/edit" params={{ id: "7" }} />`). `resourceRoutes(resource)` sigue existiendo para los recursos que no están en la navegación.

   **TanStack Router basado en ficheros.** Un fichero de una línea por ruta, con los helpers `resourceRoute.list`, `create`, `detail` y `edit` (dan el componente, el parseo de parámetros y el loader):

   ```tsx
   // src/routes/customers/$id/edit.tsx
   export const Route = createFileRoute("/customers/$id/edit")(resourceRoute.edit(customers))

   // src/routes/customers/index.tsx
   export const Route = createFileRoute("/customers/")(resourceRoute.list(customers))
   ```

   El comando `app-sdk routes` escribe esos ficheros para cada recurso del manifiesto. No sobrescribe un fichero existente salvo con `--force`.

   **Next.js App Router** (entradas `@eskais/app-sdk/next` y `@eskais/app-sdk/next/server`, con `next` como peer opcional). Next no define las rutas en código, así que hay dos formas, las dos con las mismas rutas reales:

   - **Un solo catch-all opcional para todos los recursos del manifiesto:**

     ```tsx
     // app/(admin)/[[...path]]/page.tsx: componente de servidor
     const page = navPage(nav, {
       render: () => <AdminScreen />, // "use client": <NavScreen nav={nav} />
       session: getSession, // nextSession(({ cookies, headers }) => …)
       services: backend, // los servicios que llaman al backend en el servidor, por clave de recurso
       labels: dataLabelsEs,
     })
     export default page.Page
     export const generateMetadata = page.generateMetadata
     ```

     `navPage` lee el `path` del catch-all:

     | `path`                      | Pantalla                                    | Ruta                |
     | --------------------------- | ------------------------------------------- | ------------------- |
     | `["customers"]`             | Lista                                       | `/customers`        |
     | `["customers", "new"]`      | Alta                                        | `/customers/new`    |
     | `["customers", id]`         | Ficha                                       | `/customers/7`      |
     | `["customers", id, "edit"]` | Edición                                     | `/customers/7/edit` |
     | `[]`                        | Redirige a la primera página del manifiesto | `/`                 |

     Una ruta o un id que no existen llaman a `notFound()` (404). Una ruta propia (`app/(admin)/settings/page.tsx`) gana al catch-all.

   - **Un fichero por recurso**, con `resourcePage(customers, options)`: en un catch-all propio (`app/customers/[[...slug]]/page.tsx`) lee la pantalla de los segmentos; en una carpeta por pantalla (`app/customers/[id]/edit/page.tsx`) se le da `screen: ResourceScreen.edit` y el id sale del parámetro `id`.

   En las dos, la página es un componente de servidor:
   1. Resuelve la pantalla y lee la sesión de la petición (`nextSession`, una vez por petición con `cache` de React).
   2. Precarga la primera consulta (`prefetchScreen`) en un `QueryClient` por petición: la primera página de la lista con el estado de la vista que dice la URL (y su total, si el servicio cuenta aparte), o la fila de la ficha y la edición. Usa las mismas claves que `ResourceTable` y `useResource` (`resourceTableQuery`, `resourceDetailKey`). Si la sesión no puede ver la pantalla, no precarga nada.
   3. La pasa con `ScreenHydration`, un `HydrationBoundary` que además rellena en el render las consultas que un layout ya había creado sin datos (las migas piden el título del registro antes que la página); con el `HydrationBoundary` de TanStack esas esperarían a un efecto y el servidor pintaría un spinner.
   4. Debajo pinta los bloques, que son componentes de cliente y arrancan con los datos ya en caché, sin un segundo viaje.

   `generateMetadata` comparte el `QueryClient` de la petición: el título (la etiqueta del recurso, "Nuevo …", el título del registro o "Editar …", o `options.title`) no hace otra llamada.

   **Servidor y cliente.**
   - `defineResource` y `defineNav` no tienen estado de React ni hooks, así que el mismo módulo se importa en el servidor y en el navegador. `defineNav` acepta no tener `router`; en el navegador `useRoutedNav(nav)` lo une al router del `DataLayer` (`nav.withRouter(router)`).
   - Todos los bloques `Resource…` y `Nav…` llevan `"use client"`. `NavScreen` (item `nav-screen`) pinta la pantalla de la ruta actual: `ResourcePage` con formularios en página, o el `routes.detail` del recurso en una ficha.
   - El servicio de un recurso compartido llama a un route handler (`restService("/api/customers")`). En el servidor, `navPage` usa el servicio de `services`, que llama al backend directamente. `resourceHandler(resource, { service, session })` atiende las peticiones de `restService` en `app/api/customers/[[...id]]/route.ts`: comprueba el `can` del recurso con la sesión de la petición y devuelve cada error como un problema RFC 9457 que `restService` vuelve a convertir en el mismo `ServiceError` (los campos, el `current` de un conflicto, el motivo de un permiso). Un error inesperado sale como "Something went wrong.", sin el mensaje interno. Validar el cuerpo sigue siendo cosa del servicio del backend, como en cualquier API.
   - `NavShell documentTitle={false}` deja el título a los metadatos de Next.

   **Vistas guardadas.** Viven en el navegador (`localStorage`), así que se cargan después de la hidratación (`useView`) y `localPreferences` no toca el almacenamiento hasta leer o escribir: el render del servidor y el primero del cliente son iguales. El selector de vistas tiene un ancho mínimo fijo, así que su lista llega sin mover nada. La vista arranca con el estado de la URL (`ViewOptions.search`), no con el por defecto, para que el servidor, la precarga y el cliente pidan la misma página.

   **Comprobación.** `apps/next-example` es el backoffice de la demo sobre Next 16 y `node tooling/next-check.mjs` lo construye con `next build` y lo recorre en Chrome.

   **`hashRouter`.** No hay nada que registrar: `ResourcePage` resuelve él mismo `#/customers`, `#/customers/new`, `#/customers/42` y `#/customers/42/edit`.

   ```tsx
   <DataLayer router={hashRouter()}>
     <ResourcePage resource={customers} form={ResourceFormMode.page} />
   </DataLayer>
   ```

6. **Vistas guardadas: se admiten las dos opciones.**
   - **En el navegador** (por defecto, sin configurar nada): `localPreferences`, marcadas "solo en este navegador".
   - **En el servidor** con un `ViewStore`: se pueden compartir con el equipo y marcar como vista por defecto.

   Una aplicación puede empezar con la primera y pasar a la segunda solo añadiendo `store` a `defineView`. Ejemplo en §3.3.

7. **Exportación:**
   - El CSV se genera en el cliente, recorriendo las páginas de la consulta actual hasta un límite configurable (`exportLimit`, 10 000 filas por defecto), con progreso y cancelación.
   - Por encima del límite, o para xlsx, hace falta `service.export` o un `JobService`. Si no hay ninguno, la acción se rechaza con el motivo, a la persona con un tooltip y al agente con `unavailable`.

   |            | En el cliente (por defecto)                          | En el servidor (`service.export` / `JobService`)     |
   | ---------- | ---------------------------------------------------- | ---------------------------------------------------- |
   | Backend    | No necesita nada                                     | Un endpoint o una cola de tareas                     |
   | Volumen    | Hasta el límite; muchas peticiones de página         | Sin límite práctico                                  |
   | Coherencia | Las páginas se leen en momentos distintos            | Una sola consulta en el servidor                     |
   | Formatos   | CSV                                                  | CSV, xlsx y los que dé el servidor                   |
   | Columnas   | Exactamente las visibles, con el formato de la tabla | Las que defina el servidor                           |
   | Permisos   | Los de `list`                                        | Se pueden controlar aparte (`ResourceAction.export`) |
