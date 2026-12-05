# Changesets

Each pull request that changes a published package adds a changeset: `pnpm changeset`. The
release workflow (`.github/workflows/release.yml`) opens the version PR from the changesets. All
the `@veneer-ts/*` packages have one version.
