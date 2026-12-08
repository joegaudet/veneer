// The app tree of the addon: an instance initializer makes the veneer service at boot, so a
// server function that asks for a refresh refreshes the page with no reload.
import { bootVeneerService } from '@veneer-ts/ember'

export function initialize(instance) {
  bootVeneerService(instance)
}

export default { initialize }
