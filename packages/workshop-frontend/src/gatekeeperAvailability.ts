import type { GatekeeperVendorInfo } from '@gadgets/workshop-shared/api'

type VendorEntry = Pick<GatekeeperVendorInfo, 'id' | 'description' | 'supportedResources'>

/**
 * Return interactive vendors and the auto-provisioned vendors this user may opt into.
 * The addable list is authoritative for single-account capabilities.
 */
export function availableGatekeeperVendors(
  vendors: VendorEntry[],
  addable: GatekeeperVendorInfo[],
): VendorEntry[] {
  const addableIds = new Set(addable.map((vendor) => vendor.id))
  return [
    ...vendors.filter(
      (vendor) =>
        !vendor.description.autoProvisionsAccount && !addableIds.has(vendor.id),
    ),
    // An addable vendor with resources of its own is also among `vendors`; prefer that entry so
    // the card can search and offer its resources.
    ...addable.map((entry) => vendors.find((vendor) => vendor.id === entry.id) ?? entry),
  ]
}

/** Whether this user may opt into the vendor without an OAuth connection. */
export function isAddableGatekeeper(
  addable: GatekeeperVendorInfo[],
  vendorId: string,
): boolean {
  return addable.some((vendor) => vendor.id === vendorId)
}
