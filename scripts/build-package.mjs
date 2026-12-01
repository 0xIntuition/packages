#!/usr/bin/env node

/**
 * Shared build driver for compiled `@0xintuition/*` packages. Run it with the
 * package directory as cwd (`"build": "node ../../scripts/build-package.mjs"`).
 *
 * It emits, unbundled (one output file per source module, mirroring src/):
 * - ESM: dist/**.js + dist/**.d.ts (the published ESM layout)
 * - CJS: dist/**.cjs + dist/**.d.cts beside it
 *
 * Entries come from the package's own `exports` map, so the manifest stays the
 * single source of truth. Dependencies stay external; no sourcemaps are
 * emitted. tsdown's declaration step does not fail on type errors, so the
 * `typecheck` script (tsc --noEmit) remains the type gate.
 *
 * See docs/release.md ("Module formats") and scripts/check-package-exports.mjs.
 */

import { build } from 'tsdown';
import { entriesFor } from './check-package-exports.mjs';

const pkgDir = process.cwd();
const { manifest, entries } = entriesFor(pkgDir);

/**
 * Per-package extras for the CJS pass only. A dependency is listed here only
 * when it cannot be `require()`d at all (ESM-only, no `require` condition).
 */
const CJS_PASS_OVERRIDES = {
	// multiformats is ESM-only. Inline it into the CJS build only, code-split across the
	// package's entries so the inlined code lands in neutral chunk names inside dist/
	// (unbundle mode would mirror its absolute node_modules path). The `// <module id>`
	// debug comments are dropped so no node_modules path is written into dist/.
	'@0xintuition/atom-parser': {
		options: {
			unbundle: false,
			inputOptions: { experimental: { attachDebugInfo: 'none' } },
		},
		deps: { alwaysBundle: [/^multiformats(\/|$)/], onlyBundle: false },
	},
};

const common = {
	cwd: pkgDir,
	entry: entries,
	unbundle: true,
	// No declaration maps (they also emit .js.map), even where a tsconfig sets declarationMap.
	dts: { sourcemap: false },
	tsconfig: 'tsconfig.build.json',
	platform: 'neutral',
	target: 'es2022',
	fixedExtension: false,
	shims: true,
	sourcemap: false,
	outDir: 'dist',
	publint: false,
	attw: false,
	exports: false,
	report: false,
	// Timing hints are noise for the 900-entry schema-org build; the CJS output is intentional.
	checks: { pluginTimings: false, legacyCjs: false },
	logLevel: 'warn',
};

const neverBundle = [/^node:/, /^bun:/];
const cjsOverrides = CJS_PASS_OVERRIDES[manifest.name] ?? {};

await build({ ...common, format: 'esm', clean: true, deps: { neverBundle } });
await build({
	...common,
	...cjsOverrides.options,
	format: 'cjs',
	clean: false,
	// Modules with both named and default exports keep `exports.default` (as ESM does).
	outputOptions: { exports: 'named' },
	deps: { neverBundle, ...cjsOverrides.deps },
});
