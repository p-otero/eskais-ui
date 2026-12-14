/** An action's id without its resource: `orders.approve` as `approve`. */
export const shortId = (id: string, resource: string | undefined) =>
  resource !== undefined && id.startsWith(`${resource}.`) ? id.slice(resource.length + 1) : id
