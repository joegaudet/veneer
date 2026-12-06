// The query params of the catalog route: one definition gives the codecs, the defaults and the
// declaration for the Ember route.
import { defineQueryParams, integer, list, string } from '@veneer-ts/query-params'

export const catalogParams = defineQueryParams({
  page: integer.default(1),
  tags: list(string).default([]),
})
