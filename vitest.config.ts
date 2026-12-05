import { defineConfig } from 'vitest/config'

// Vitest runs the unit tests of each package (`packages/*/tests/**/*.test.ts`). A test imports
// the source of the other packages, not their build: `@veneer-ts/<name>` resolves to
// `packages/<name>/src/index.ts`, and `@veneer-ts/<name>/<entry>` to `src/<entry>.ts`.
const root = import.meta.dirname

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@veneer-ts\/([\w-]+)$/, replacement: `${root}/packages/$1/src/index.ts` },
      { find: /^@veneer-ts\/([\w-]+)\/([\w-]+)$/, replacement: `${root}/packages/$1/src/$2.ts` },
    ],
  },
  test: {
    include: ['packages/*/tests/**/*.test.ts'],
  },
})
