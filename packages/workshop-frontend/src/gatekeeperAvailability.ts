import type { GatekeeperVendorInfo } from '@gadgets/workshop-shared/api'

type VendorEntry = Pick<GatekeeperVendorInfo, 'id' | 'description' | 'supportedResources'>

// Auto-provisioned vendors are single-account capabilities. They belong in the Available section
// only when listAddableGatekeepers() says this user may opt in; the ordinary vendor list represents
// connectors that can start an interactive account flow (and may support multiple accounts).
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
    ...addable,
  ]
}

export function isAddableGatekeeper(
  addable: GatekeeperVendorInfo[],
  vendorId: string,
): boolean {
  return addable.some((vendor) => vendor.id === vendorId)
}
