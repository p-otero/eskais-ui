import { translate } from "@eskais/app-sdk"

import { countries } from "./countries"
import { density, preferences } from "./preferences"
import { purchaseOrders } from "./purchase-orders"
import {
  blockCustomer,
  customers,
  exportSelectedOrders,
  issueInvoice,
  orderLines,
  orders,
  orderWorkflow,
  products,
  refundOrder,
  remindOrder,
  simulateConcurrentEdit,
} from "./resources"
import { customerStatus, orderStatus, purchaseOrderStatus } from "./schemas"
import { storeSettings } from "./store-settings"
import { team } from "./team"

/** The back office's definitions in Spanish: a word one of them has and this lacks fails in the compiler. */
export default [
  translate(countries, "es", { one: "País", other: "Países", fields: { code: "Código", name: "Nombre" } }),
  translate(team, "es", { one: "Miembro del equipo", other: "Equipo", fields: { name: "Nombre" } }),
  translate(customers, "es", {
    one: "Cliente",
    other: "Clientes",
    fields: {
      name: "Nombre",
      email: "Email",
      countryId: "País",
      taxId: "NIF",
      status: "Estado",
      createdAt: "Alta",
    },
  }),
  translate(customerStatus, "es", { active: "Activo", blocked: "Bloqueado" }),
  translate(blockCustomer, "es", { label: "Bloquear" }),
  translate(issueInvoice, "es", { label: "Emitir factura" }),
  translate(products, "es", {
    one: "Producto",
    other: "Productos",
    fields: { name: "Producto", price: "Precio", updatedAt: "Actualizado" },
  }),
  translate(simulateConcurrentEdit, "es", { label: "Simular una edición simultánea" }),
  translate(orderLines, "es", {
    one: "Línea",
    other: "Líneas",
    fields: { orderId: "Pedido", productId: "Producto", price: "Precio", quantity: "Cantidad" },
  }),
  translate(orders, "es", {
    one: "Pedido",
    other: "Pedidos",
    fields: {
      number: "Número",
      customerId: "Cliente",
      country: "País",
      total: "Total",
      status: "Estado",
      assigneeId: "Responsable",
      placedAt: "Fecha",
      invoice: "Factura (PDF)",
      cancelReason: "Motivo de la cancelación",
    },
  }),
  translate(orderStatus, "es", { pending: "Pendiente", paid: "Pagado", shipped: "Enviado", cancelled: "Cancelado" }),
  translate(orderWorkflow.actions.approve, "es", { label: "Aprobar" }),
  translate(orderWorkflow.actions.ship, "es", { label: "Marcar como enviado" }),
  translate(orderWorkflow.actions.cancel, "es", { label: "Cancelar pedido", fields: { reason: "Motivo" } }),
  translate(refundOrder, "es", { label: "Devolver", fields: { amount: "Importe a devolver", reason: "Motivo" } }),
  translate(remindOrder, "es", { label: "Enviar recordatorio de factura" }),
  translate(exportSelectedOrders, "es", { label: "Exportar" }),
  translate(purchaseOrders, "es", {
    one: "Pedido de compra",
    other: "Pedidos de compra",
    fields: {
      number: "Número",
      supplier: "Proveedor",
      status: "Estado",
      expectedDate: "Previsto",
      total: "Total",
      lines: { label: "Líneas", fields: { product: "Producto", quantity: "Cantidad", unitCost: "Coste unitario" } },
      createdAt: "Creado",
    },
  }),
  translate(purchaseOrderStatus, "es", { draft: "Borrador", submitted: "Enviado", received: "Recibido" }),
  translate(preferences, "es", {
    title: "Preferencias",
    fields: {
      density: "Densidad",
      pageSize: "Filas por página",
      notificationEmail: {
        label: "Correo de avisos",
        description: "Adónde van los avisos de pedidos nuevos. Déjalo vacío para no recibirlos.",
      },
    },
  }),
  translate(density, "es", { default: "Cómoda", compact: "Compacta" }),
  translate(storeSettings, "es", {
    title: "Horario de la tienda",
    fields: { opening: "Abre a las", closing: "Cierra a las" },
  }),
]
