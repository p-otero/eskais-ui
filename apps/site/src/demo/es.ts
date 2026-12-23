import { translate } from "@eskais/app-sdk"

import { countries } from "./countries"
import { blockCustomer, customers, issueInvoice } from "./customers"
import { approveOrder, cancelOrder, markOrderPaid, orders, remindOrder } from "./orders"
import { products } from "./products"
import { customerStatus, orderStatus } from "./schemas"
import { density, idleMinutes, preferences } from "./settings"

/** The shop's definitions in Spanish: a word one of them has and this lacks fails in the compiler. */
export default [
  translate(countries, "es", { one: "País", other: "Países", fields: { code: "Código", name: "Nombre" } }),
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
  translate(orders, "es", {
    one: "Pedido",
    other: "Pedidos",
    fields: {
      number: "Número",
      customerId: "Cliente",
      total: "Total",
      status: "Estado",
      placedAt: "Fecha",
      country: "País",
    },
  }),
  translate(orderStatus, "es", {
    pending: "Pendiente",
    paid: "Pagado",
    shipped: "Enviado",
    cancelled: "Cancelado",
  }),
  translate(markOrderPaid, "es", { label: "Marcar como pagado" }),
  translate(approveOrder, "es", { label: "Aprobar" }),
  translate(cancelOrder, "es", { label: "Cancelar pedido" }),
  translate(remindOrder, "es", { label: "Recordar el pago" }),
  translate(products, "es", {
    one: "Producto",
    other: "Productos",
    fields: {
      name: "Producto",
      sku: "Referencia",
      price: "Precio",
      stock: "Existencias",
      updatedAt: "Actualizado",
      image: "Foto",
    },
  }),
  translate(preferences, "es", {
    title: "Preferencias",
    fields: {
      density: "Densidad",
      pageSize: "Pedidos en el panel",
      idleMinutes: {
        label: "Cerrar la sesión tras",
        description: "Minutos sin actividad antes del aviso, cortos para la demo.",
      },
      notificationEmail: {
        label: "Correo de avisos",
        description: "Adónde van los avisos de pedidos nuevos. Déjalo vacío para no recibirlos.",
      },
    },
  }),
  translate(density, "es", { default: "Cómoda", compact: "Compacta" }),
  translate(idleMinutes, "es", { "1": "1 minuto", "2": "2 minutos", "5": "5 minutos" }),
]
