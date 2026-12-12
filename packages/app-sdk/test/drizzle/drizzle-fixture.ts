import { createClient } from "@libsql/client"
import * as orm from "drizzle-orm"
import { drizzle } from "drizzle-orm/libsql"
import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core"

import { definePermissions, RelationKind, ResourceAction, type Query, type Session } from "../../src/index.ts"
import { drizzleResource } from "../../src/drizzle/index.ts"
import { signal } from "../fixtures.ts"

export const customers = sqliteTable("customers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tenantId: text("tenant_id").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
})

export const orders = sqliteTable("orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tenantId: text("tenant_id").notNull(),
  customerId: integer("customer_id").notNull(),
  number: text("number").notNull(),
  total: real("total").notNull(),
  paid: integer("paid", { mode: "boolean" }).notNull().default(false),
  placedAt: integer("placed_at", { mode: "timestamp_ms" }).notNull(),
  version: integer("version").notNull().default(1),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
})

export const lines = sqliteTable("order_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id").notNull(),
  product: text("product").notNull(),
  quantity: integer("quantity").notNull(),
})

const schema = `
create table customers (id integer primary key autoincrement, tenant_id text not null, name text not null, email text not null unique);
create table orders (id integer primary key autoincrement, tenant_id text not null, customer_id integer not null, number text not null,
  total real not null, paid integer not null default 0, placed_at integer not null, version integer not null default 1, deleted_at integer);
create table order_lines (id integer primary key autoincrement, order_id integer not null, product text not null, quantity integer not null);
`

const permissions = definePermissions({
  operations: { read: "read", write: "write" },
  uses: {
    [ResourceAction.list]: "read",
    [ResourceAction.create]: "write",
    [ResourceAction.update]: "write",
    [ResourceAction.remove]: "write",
  },
})

export const as = (tenant: string): Session => permissions.session({ user: { id: "u1" }, claims: {}, tenant })
export const inTenant = (tenant = "acme") => ({
  signal: signal(),
  session: as(tenant),
})

const day = (n: number) => new Date(Date.UTC(2026, 0, n, 12))

export async function setupDrizzle() {
  const client = createClient({ url: ":memory:" })
  await client.executeMultiple(schema)
  const db = drizzle(client)
  await db.insert(customers).values([
    { tenantId: "acme", name: "Ada Lovelace", email: "ada@acme.test" },
    { tenantId: "acme", name: "Alan Turing", email: "alan@acme.test" },
    { tenantId: "globex", name: "Grace Hopper", email: "grace@globex.test" },
  ])
  await db.insert(orders).values([
    {
      tenantId: "acme",
      customerId: 1,
      number: "A-1",
      total: 120,
      paid: true,
      placedAt: day(1),
    },
    {
      tenantId: "acme",
      customerId: 1,
      number: "A-2",
      total: 80,
      paid: false,
      placedAt: day(2),
    },
    {
      tenantId: "acme",
      customerId: 2,
      number: "A-3",
      total: 80,
      paid: true,
      placedAt: day(3),
    },
    {
      tenantId: "acme",
      customerId: 2,
      number: "A-4",
      total: 310,
      paid: false,
      placedAt: day(4),
    },
    {
      tenantId: "acme",
      customerId: 2,
      number: "A-5",
      total: 45.5,
      paid: false,
      placedAt: day(5),
    },
    {
      tenantId: "globex",
      customerId: 3,
      number: "G-1",
      total: 999,
      paid: true,
      placedAt: day(1),
    },
  ])
  await db.insert(lines).values([
    { orderId: 1, product: "Desk", quantity: 1 },
    { orderId: 1, product: "Lamp", quantity: 2 },
    { orderId: 2, product: "Chair 100% oak", quantity: 4 },
  ])
  const service = drizzleResource(orders, {
    db,
    orm,
    search: ["number"],
    version: "version",
    softDelete: "deletedAt",
    tenant: { column: "tenantId" },
    include: {
      customer: {
        kind: RelationKind.belongsTo,
        table: customers,
        foreignKey: "customerId",
      },
      lines: {
        kind: RelationKind.hasMany,
        table: lines,
        foreignKey: "orderId",
      },
    },
  })
  const people = drizzleResource(customers, {
    db,
    orm,
    tenant: { column: "tenantId" },
  })
  return { db, service, people, close: () => client.close() }
}

export const query = (given: Partial<Query<Record<string, unknown>>> = {}): Query<Record<string, unknown>> => ({
  filter: {},
  sort: [],
  size: 25,
  position: { page: 1 },
  ...given,
})

export const numbers = (rows: readonly { number: string }[]) => rows.map((row) => row.number)
