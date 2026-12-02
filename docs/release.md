# Release Strategy and Runbook

This repository publishes the public `@0xintuition/*` packages. When a release
changes how developers install packages, import files, resolve schema URLs, or
receive default npm versions, call that out clearly in the release notes.

`release-plan.json` records the versions, dist-tags, and publish order of the next release. Before a
release, validate [contract artifact provenance](./contract-artifacts.md),
identity compatibility, and consuming applications using the checks below.

## Current Policy

- `main` is the integration branch.
- Package roots are directly publishable npm artifacts.
- Release work should happen in dedicated release PRs unless the change is a
  docs-only correction or the PR is explicitly scoped as a package release.
- Feature/fix PRs should call out package-impacting changes, but package version
  bumps normally happen in the release PR.
- Published versions must never be reused. Supersede with a new version.

## Dist-Tag Policy

Stable releases publish to `latest`, which is what `npm install @0xintuition/<name>`
resolves. Every package sets `publishConfig.tag = "latest"`, and `release-plan.json`
records the same tag. Release-registry preflight fails if the two disagree.

| Package family | Version line | Dist-tag |
| --- | --- | --- |
| 19 packages first released in the 2026 alpha train | `0.1.x` | `latest` |
| `@0xintuition/protocol`, `@0xintuition/sdk` | `4.x` | `latest` |

Use the `alpha` (or a `next`) tag only for an explicit prerelease, such as
`0.2.0-alpha.0`, and set both `publishConfig.tag` and the release-plan entry to
that tag. A prerelease must never be published to `latest`.

The `alpha` tags left by the 2026 alpha train still point at the last alpha
builds. After the stable train is published, the release owner either moves
`alpha` to the stable versions or removes it, and records the choice in the
release notes.

## Versioning Rules

Version by externally visible package behavior. All packages follow semantic
versioning.

- Patch: compatible fixes and clarifications.
- Minor: backward-compatible API additions.
- Major: breaking API changes, removed exports, changed install/runtime
  prerequisites, or behavior that invalidates existing consumers.

Packages below `1.0.0` follow the SemVer convention for initial development: a
breaking change bumps the minor version (`0.1.x` to `0.2.0`), and a compatible
change bumps the patch version. `@0xintuition/protocol` and `@0xintuition/sdk`
are on `4.x`, so a breaking change requires `5.0.0`.

Prereleases append a suffix to the next intended version (`0.2.0-alpha.0`,
`0.2.0-alpha.1`). Breaking changes are acceptable between prereleases, but they
still need clear release notes.

## Required Validation

Run the full gate before publishing or changing release-critical package
surfaces:

```bash
bun install --frozen-lockfile
bun run build
bun run typecheck
bun run test
bun run check
bun run schema:validate
bun run schema-org:check-generated
bun run classifications:check-creation-profiles
bun run predicates:check-generated
bun run registry:check
bun run exports:check
bun run registry:test
bun run release:registry:test
bun run conformance:check
bun run artifacts:check
bun run artifacts:test
bun run protocol:sync-artifacts:test
bun run guard:supply-chain:test
bun run guard:supply-chain
bun run pack:dry-run
bun run smoke:tarballs
```

Also run the read-only publication preflight immediately before release:

```bash
bun run release:check
```

This checks unused candidate versions, availability of omitted internal
dependencies, the pinned MultiVault registry artifact, and broader contract
artifact parity against both core and router registry packages; see
[contract artifact provenance](./contract-artifacts.md). A green workspace
CI run alone does not satisfy this gate or consumer acceptance.

For docs-only release-strategy edits, at minimum run:

```bash
git diff --check
```

## Module formats

Every compiled package publishes an ESM build and a CommonJS build side by side,
both produced by `scripts/build-package.mjs` (tsdown, unbundled: one output file
per source module). Each package's `build` script is
`node ../../scripts/build-package.mjs`; the build entries come from the
package's own `exports` map.

| Output | Files | Notes |
| --- | --- | --- |
| ESM | `dist/**/*.js`, `dist/**/*.d.ts` | The published ESM layout. |
| CommonJS | `dist/**/*.cjs`, `dist/**/*.d.cts` | Beside the ESM files. Dependencies stay external. |

No sourcemaps or declaration maps are emitted. The build is not a type gate:
`bun run typecheck` (tsc) is.

Every exports subpath, wildcards included, uses exactly this shape and
condition order:

```jsonc
"./errors": {
  "module-sync": { "types": "./dist/errors.d.ts",  "default": "./dist/errors.js"  },
  "import":      { "types": "./dist/errors.d.ts",  "default": "./dist/errors.js"  },
  "require":     { "types": "./dist/errors.d.cts", "default": "./dist/errors.cjs" }
}
```

- `module-sync` makes `require()` on Node.js 20.19+ / 22.12+ load the single ESM
  copy, so classes are never duplicated (`instanceof` keeps working). Older
  Node.js versions load the CommonJS copy through `require`.
- Top-level fields: `"main": "./dist/index.cjs"`, `"module": "./dist/index.js"`,
  `"types": "./dist/index.d.cts"`; `type` stays `"module"`.
- `typesVersions` serves TypeScript `node10` resolution. Every entry maps to a
  `.d.cts` file; a `package.json` key is always present; when a `"*"` subpath
  exists, a `"dist/index.d.cts"` self-mapping comes first and `"*"` last.
- Manifests are committed in this shape. Nothing rewrites them at build time.
  `bun run exports:write` rewrites a new or changed manifest to the shape.

A dependency that cannot be `require()`d at all (ESM-only, no `require`
condition) may be inlined into one package's CommonJS build only, through
`CJS_PASS_OVERRIDES` in `scripts/build-package.mjs`, with a third-party notice
in the package. Today that applies to `multiformats` in
`@0xintuition/atom-parser` (see its `THIRD_PARTY_NOTICES.md`).

Gates, all of which must stay green for every compiled package:

| Gate | What it checks |
| --- | --- |
| `bun run registry:check` | Every manifest matches the shape above. |
| `bun run exports:check` | After a build: every exports target exists, wildcard directories hold `.js`/`.d.ts`/`.cjs`/`.d.cts` quadruples, no maps are emitted, and no `dist/` path or file contains an absolute path or a `node_modules` path. |
| `bun run smoke:tarballs` | Packed tarballs must contain `dist/index.cjs` and `dist/index.d.cts`; `publint --strict` and `attw` (all resolution modes) are clean; `import()` and `require()` of every public specifier load with identical export names; NodeNext-CJS and node10 TypeScript consumers typecheck. |
| CI `module-format-compat` | `scripts/module-format-smoke.cjs` on Node 18, 20, 22.11, 22 and 24 against `scripts/module-format-expected-failures.json`, which fails on new failures and on unexpected passes. On Node 20.19+ / 22.12+ it also asserts that `require()` and `import()` return the same `RequestSlotTimeoutError` class. |

Known limits: `@0xintuition/react` needs Node.js 20.19+ / 22.12+ for
`require()`, because its `wagmi` peer dependency is ESM-only. Below those
versions, a process that loads a package through both `import` and `require()`
gets two copies of its classes.

New packages must follow this section; `scripts/check-package-exports.mjs`
enforces it.

## Package Graph and Publish Order

Publish in dependency order:

1. `@0xintuition/iid-spec`
2. `@0xintuition/iid`
3. `@0xintuition/deployments`
4. `@0xintuition/curves`
5. `@0xintuition/ids`
6. `@0xintuition/schema-org`
7. `@0xintuition/classifications`
8. `@0xintuition/pipeline-runtime`
9. `@0xintuition/atom-parser`
10. `@0xintuition/iid-registry`
11. `@0xintuition/iid-ladder`
12. `@0xintuition/predicates`
13. `@0xintuition/primitives`
14. `@0xintuition/protocol`
15. `@0xintuition/atom-enrichment`
16. `@0xintuition/atom-classification`
17. `@0xintuition/atom-runtime`
18. `@0xintuition/periphery`
19. `@0xintuition/sdk`
20. `@0xintuition/cli`
21. `@0xintuition/react`

This order matches the release packing/smoke scripts and keeps internal
dependency pins resolvable as each package is published.

## Updating Individual Packages

Release the changed package plus any package whose checked-in manifest,
generated output, or public behavior must change as a result.

Dependencies on prerelease `@0xintuition/*` versions use exact pins, so those
updates may need matching dependent releases. Stable dependencies use caret
ranges and accept compatible updates without automatic dependent releases.
Not every lower-level release forces every dependent to move; bump a dependent
when its manifest, generated output, or public behavior should consume the new
version.

Common cascades:

- `deployments`: also release `protocol`, `periphery`, `sdk`, `cli`, and `react`
  when their ABIs, address helpers, vendored ABIs, or package pins should consume
  the new artifacts or deployment data.
- `curves`: also release `sdk` and `cli` when they should consume
  the new curve version.
- `schema-org`: also release `classifications` when schema validation, Creation
  Profiles, or generated classification output changes.
- `ids`: also release `predicates`, `primitives`, `sdk`, or `react` when their ID
  behavior or exact pins should move with the ID package.
- `classifications`: also release `primitives` when primitive builders or pins
  should consume the new classification data.
- `atom-parser` and `atom-classification`: release independently when their runtime
  APIs change; update Core consumers only after publication.
- `classifications`: also release `atom-enrichment` when it should consume the
  new exact specification version.
- `iid`: also release `classifications`, `iid-registry`, `iid-ladder`, and
  `primitives` when their exact pins or behavior consume the change.
- `iid-registry`: also release `iid-ladder` when its registered provider
  translation expectations change.
- `predicates`: also release `primitives`; also release `classifications` when
  metadata predicate refs, matrix rows, or Creation Profiles change.
- `protocol`: also release `sdk`, `cli`, and `react` when they should consume the
  new protocol version.
- `periphery`: also release `sdk` and `cli` when they should consume the new
  periphery version.
- `sdk`: also release `cli` when its plans should consume the new SDK version.
  The CLI library externalizes runtime packages. Its executable bundles its encoder
  dependencies and needs a rebuild/release when those embedded artifacts change.
- Leaf packages such as `primitives`, `cli`, and `react` usually release
  on their own unless shared data, examples, or docs need to move with them.

Use the dependency graph as the starting point, but validate with the diff:

1. If only implementation inside one leaf package changed, release that package.
2. For prerelease updates, update exact pins and publish affected dependents in
   graph order. Stable compatible updates use the existing caret range; release
   dependents only when their code, generated output, or minimum version changes.
3. If generated artifacts changed, publish the package that owns the generated
   artifacts even if the source change lives elsewhere.
4. If package behavior changes but no dependent needs to move yet, document that
   decision in the release PR.

Keep release PRs small when possible. A package-specific release PR is fine; a
coordinated release PR is better when exact pins or generated outputs must move
together.

## Direct Package-Root Flow

Package roots are publishable npm artifacts. Their manifests point public
entrypoints at `dist`, include only the intended tarball files, and use concrete
internal package versions instead of workspace-only dependency protocols.

Before publishing:

```bash
bun run pack:dry-run
bun run smoke:tarballs
```

Publish only the packages listed in `release-plan.json`, in that order, after
all gates and release-owner review. Then publish from each selected
package root:

```bash
cd packages/deployments
npm publish --access public
```

`npm publish` reads the dist-tag from `publishConfig.tag`, which is `latest` for
stable releases. Pass `--tag` only to override it deliberately. Record the
previous dist-tags before publication so they can be restored if needed.

`bun run --cwd packages/<name> pack:release` remains available as an audit
helper. It builds the package, validates the direct-publish guard, runs
`npm pack` from the package root, and prints the produced tarball path.

Internal dependencies on stable workspace versions use caret ranges anchored to
the current workspace version (for example, `^4.0.0` or `^0.1.0`). Dependencies
on prerelease versions use exact pins. This rule also applies to peer and
development dependencies.
`registry:check` and tarball smoke tests enforce it.

A compatible stable patch can be consumed without releasing every dependent.
Release a dependent when its behavior, generated artifacts, or declared minimum
version changes; update the caret baseline if it requires a newly introduced API.
For prerelease updates, bump affected exact pins and release dependents in
dependency order. A stable dependency change does not by itself require a
dependent release. Registry preflight verifies the recorded minimum version is
already published or included in the train.

## Registry Verification

Before publishing:

```bash
npm whoami
npm org ls 0xintuition
```

After publishing or changing dist-tags:

```bash
npm view @0xintuition/deployments dist-tags version --json
npm view @0xintuition/classifications dist-tags version --json
npm view @0xintuition/protocol dist-tags version --json
npm view @0xintuition/sdk dist-tags version --json
npm view @0xintuition/cli dist-tags version --json
```

## Schema Host Policy

The schema host must serve JSON-compatible content types for:

- `https://schema.intuition.systems/v1/oauth-atom.jsonld`
- `https://schema.intuition.systems/v1/ethereum.jsonld`

Verify live schema hosting with:

```bash
bun run schema:verify-live
```

The live verifier intentionally requires a JSON-compatible response content
type: `application/ld+json`, `application/json`, or another
`application/*+json` media type. Do not loosen this to accept `text/plain` or
`application/octet-stream`.

Treat `/v1/*` schema URLs as identity-sensitive. Breaking schema changes go to
`/v2/*` and require package constants, tests, and migration notes to change
together.

## Identity-Sensitive Changes

Schema URL strings and serialized predicate atom data participate in
deterministic IDs.

Examples of release-sensitive changes:

- changing OAuth atom `@context` URLs,
- changing Ethereum classification context URLs,
- changing predicate names or descriptions used in atom data,
- changing triple subject/predicate/object order,
- changing public classification slugs or predicate keys.

If a release intentionally changes identity, document the fork, expected
dedupe/reconciliation behavior, and downstream migration path before publishing.

## Rollback and Recovery

Prefer deprecation and superseding releases over unpublish.

- Do not reuse a published version.
- If a package ships incorrect metadata, publish the next patch (or prerelease) and
  deprecate the bad version with a clear message.
- If a dist-tag points at the wrong version, fix the tag directly with
  `npm dist-tag add`.
- If a schema URL or deterministic ID surface is wrong, stop adoption, publish a
  corrected version, and document the identity impact.

## Stable version decision

The first stable train promotes all 21 packages out of alpha and publishes them to
`latest`:

| Packages | Last alpha | Stable |
| --- | --- | --- |
| iid-spec, iid, iid-registry, iid-ladder, pipeline-runtime, atom-parser, atom-classification, atom-enrichment, atom-runtime, cli | `0.1.0-alpha.0` | `0.1.0` |
| deployments, curves, ids, schema-org, classifications, predicates, primitives, periphery, react | `0.1.0-alpha.1` | `0.1.0` |
| `@0xintuition/sdk` | `4.0.0-alpha.0` | `4.0.0` |
| `@0xintuition/protocol` | `3.0.0-alpha.0` | `4.0.0` |

`@0xintuition/protocol` moves to `4.0.0` rather than staying on `3.x`. A stable
`3.0.0` was published in June 2026 (it never became `latest`, which stayed on
`2.x`), and npm never allows a version to be reused. By SemVer precedence
`3.0.0-alpha.0` sorts before that `3.0.0`, so the alpha cannot be its prerelease.
The current surface removes root exports `3.0.0` shipped (contract bytecode moved to
`@0xintuition/deployments`, curve math to `@0xintuition/curves`). Releasing it as
`3.1.0` would break `^3.0.0` consumers and tools that auto-merge minor updates, so
the first stable release of this surface is a new major version, matching
`@0xintuition/sdk@4.0.0`. Deprecate `3.0.0` after publishing with a pointer to
`4.0.0`.

Internal dependencies move from exact alpha pins to caret ranges (`^0.1.0`,
`^4.0.0`), as `internalDependencyRange` in `scripts/package-registry.mjs` requires.
Registry validation reads manifest versions directly, so no second hard-coded
version list exists.

Check registry availability before publishing and never overwrite an existing
immutable version: `bun run release:registry` is the live registry preflight, it is not
part of CI, and it must pass on the exact revision being published.
