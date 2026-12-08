import { describe, expect, it } from 'vitest'
import { bootVeneerService } from '@veneer-ts/ember'

describe('bootVeneerService', () => {
  // An app whose routes never look up the service must still refresh with no reload: the
  // instance initializer of the app tree makes the service at boot, so it registers itself.
  it('looks up service:veneer', () => {
    const names: string[] = []
    bootVeneerService({ lookup: (name: string) => names.push(name) })
    expect(names).toEqual(['service:veneer'])
  })
})
