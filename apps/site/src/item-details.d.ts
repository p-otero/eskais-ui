declare module "virtual:item-details" {
  const loaders: Record<string, () => Promise<{ default: import("./docs/item-details").ItemDetails }>>
  export default loaders
}
