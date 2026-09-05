import { describe, expect, it } from 'vitest'
import type { GatekeeperVendorInfo } from '@gadgets/workshop-shared/api'
import {
  availableGatekeeperVendors,
  isAddableGatekeeper,
} from './gatekeeperAvailability'

function vendor(id: string, autoProvisionsAccount = false): GatekeeperVendorInfo {
  return {
    id,
    description: { displayName: id, url: `https://${id}.test/`, autoProvisionsAccount },
    supportedResources: [],
  }
}

describe('Gatekeeper availability', () => {
  it('offers an ambient vendor exactly once through the addable list', () => {
    const continente = vendor('continente', true)

    expect(availableGatekeeperVendors([continente], [continente])).toEqual([continente])
    expect(isAddableGatekeeper([continente], 'continente')).toBe(true)
  })

  it('hides an ambient vendor once its account has been provisioned', () => {
    const continente = vendor('continente', true)

    expect(availableGatekeeperVendors([continente], [])).toEqual([])
    expect(isAddableGatekeeper([], 'continente')).toBe(false)
  })

  it('keeps ordinary interactive vendors available', () => {
    const google = vendor('google')

    expect(availableGatekeeperVendors([google], [])).toEqual([google])
  })
})
