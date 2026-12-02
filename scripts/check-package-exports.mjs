#!/usr/bin/env node

/**
 * Module-format contract for compiled `@0xintuition/*` packages.
 *
 * Every compiled package publishes an unchanged ESM build (`.js` / `.d.ts`)
 * plus a CommonJS build (`.cjs` / `.d.cts`) beside it, and its manifest uses
 * one exports shape per subpath:
 *
 *   "./x": {
 *     "module-sync": { "types": "./dist/x.d.ts",  "default": "./dist/x.js"  },
 *     "import":      { "types": "./dist/x.d.ts",  "default": "./dist/x.js"  },
 *     "require":     { "types": "./dist/x.d.cts", "default": "./dist/x.cjs" }
 *   }
 *
 * `module-sync` makes `require()` on Node >= 22.12 / 20.19 load the single ESM
 * copy, so classes are never duplicated across formats there. `typesVersions`
 * covers TypeScript `node10` resolution and always points at `.d.cts`.
 *
 * Usage (from the repository root):
 *   node scripts/check-package-exports.mjs            check every manifest
 *   node scripts/check-package-exports.mjs --dist     also check built dist/ output
 *   node scripts/check-package-exports.mjs --write    rewrite manifests to the contract
 *   ... [package-dir-name ...]                         limit to these packages
 *
 * The rewritten manifests are committed; nothing rewrites them at build time.
 */

import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGES, packageRootFor } from './package-registry.mjs';

export const CONDITION_ORDER = ['module-sync', 'import', 'require'];

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts'];
const TEST_SOURCE = /\.(?:test|spec)\.[cm]?tsx?$/;

/** Paths or contents that reveal the build machine or an inlined dependency tree. */
const ABSOLUTE_PATH_PATTERNS = [/\/Users\//, /\/home\//];
const NODE_MODULES_PATTERN = /node_modules\//;

/**
 * Deliberately bundled executables, built outside build-package.mjs. Bundlers
 * annotate inlined modules with their node_modules path, so only the
 * absolute-path check applies to these files.
 */
const BUNDLED_EXECUTABLES = { '@0xintuition/cli': ['dist/bin/intuition.js'] };

function isJsonSubpath(key, value) {
	return key === './package.json' || key.endsWith('.json') || /\.json$/.test(String(value));
}

/** Returns the ESM `.js` target of an exports entry in either the old or the dual shape. */
export function esmTargetOf(value) {
	if (typeof value === 'string') return value.startsWith('./dist/') ? value : null;
	if (!value || typeof value !== 'object') return null;
	for (const condition of ['module-sync', 'import']) {
		const entry = value[condition];
		if (typeof entry === 'string') return entry;
		if (entry && typeof entry.default === 'string') return entry.default;
	}
	return null;
}

const toDts = (js) => js.replace(/\.js$/, '.d.ts');
const toCjs = (js) => js.replace(/\.js$/, '.cjs');
const toDcts = (js) => js.replace(/\.js$/, '.d.cts');
const stripDot = (path) => path.replace(/^\.\//, '');

/** The exact exports value the contract requires for an ESM target. */
export function dualExportValue(esmJs) {
	return {
		'module-sync': { types: toDts(esmJs), default: esmJs },
		import: { types: toDts(esmJs), default: esmJs },
		require: { types: toDcts(esmJs), default: toCjs(esmJs) },
	};
}

function compiledSubpaths(manifest) {
	const subpaths = [];
	for (const [key, value] of Object.entries(manifest.exports ?? {})) {
		if (isJsonSubpath(key, value)) continue;
		const esm = esmTargetOf(value);
		subpaths.push({ key, value, esm });
	}
	return subpaths;
}

/** typesVersions for TypeScript `node10`; every entry maps to `.d.cts`. */
export function typesVersionsFor(manifest) {
	const rootTypes = 'dist/index.d.cts';
	const named = {};
	let star = null;
	for (const { key, esm } of compiledSubpaths(manifest)) {
		if (key === '.') continue;
		const name = key.slice(2);
		const target = stripDot(toDcts(esm));
		if (name === '*') star = target;
		else named[name] = [target];
	}
	return {
		'*': {
			// A "*" key also remaps the root `types` lookup, so keep it pointing at itself.
			...(star ? { [rootTypes]: [rootTypes] } : {}),
			'package.json': ['package.json'],
			...named,
			...(star ? { '*': [star] } : {}),
		},
	};
}

/** Rebuilds `manifest` with keys inserted after an anchor, preserving the rest of the order. */
function withKeys(manifest, updates, anchors) {
	const next = {};
	const pending = new Map(Object.entries(updates));
	for (const [key, value] of Object.entries(manifest)) {
		if (pending.has(key)) {
			next[key] = pending.get(key);
			pending.delete(key);
		} else if (!(key in updates)) {
			next[key] = value;
		}
		for (const [newKey, anchor] of Object.entries(anchors)) {
			if (anchor === key && pending.has(newKey)) {
				next[newKey] = pending.get(newKey);
				pending.delete(newKey);
			}
		}
	}
	for (const [key, value] of pending) next[key] = value;
	return next;
}

/** Returns the manifest rewritten to the module-format contract. */
export function rewriteManifest(manifest) {
	const exportsMap = {};
	for (const [key, value] of Object.entries(manifest.exports ?? {})) {
		if (isJsonSubpath(key, value)) {
			exportsMap[key] = value;
			continue;
		}
		const esm = esmTargetOf(value);
		if (!esm || !esm.startsWith('./dist/') || !esm.endsWith('.js')) {
			throw new Error(`${manifest.name}: cannot derive an ESM .js target for exports["${key}"]`);
		}
		exportsMap[key] = dualExportValue(esm);
	}
	return withKeys(
		manifest,
		{
			main: './dist/index.cjs',
			module: './dist/index.js',
			types: './dist/index.d.cts',
			exports: exportsMap,
			typesVersions: typesVersionsFor({ ...manifest, exports: exportsMap }),
		},
		{ module: 'main', typesVersions: 'exports' }
	);
}

/** Checks a manifest against the contract and returns a list of problems. */
export function manifestProblems(manifest) {
	const problems = [];
	const name = manifest.name;
	if (manifest.type !== 'module') problems.push(`${name}: "type" must be "module"`);
	for (const [field, expected] of [
		['main', './dist/index.cjs'],
		['module', './dist/index.js'],
		['types', './dist/index.d.cts'],
	]) {
		if (manifest[field] !== expected)
			problems.push(
				`${name}: "${field}" must be "${expected}", found ${JSON.stringify(manifest[field])}`
			);
	}
	if (manifest.exports?.['./package.json'] !== './package.json')
		problems.push(`${name}: exports["./package.json"] must be "./package.json"`);
	if (!manifest.exports?.['.']) problems.push(`${name}: exports["."] is missing`);

	for (const { key, value, esm } of compiledSubpaths(manifest)) {
		if (!esm) {
			problems.push(`${name}: exports["${key}"] has no ESM target`);
			continue;
		}
		const expected = dualExportValue(esm);
		if (JSON.stringify(value) !== JSON.stringify(expected)) {
			problems.push(
				`${name}: exports["${key}"] must be exactly ${JSON.stringify(expected)} (conditions ${CONDITION_ORDER.join(', ')}; types before default), found ${JSON.stringify(value)}`
			);
		}
	}

	const expectedTypesVersions = typesVersionsFor(manifest);
	if (JSON.stringify(manifest.typesVersions) !== JSON.stringify(expectedTypesVersions)) {
		problems.push(
			`${name}: typesVersions must be ${JSON.stringify(expectedTypesVersions)} (all .d.cts, root guard and package.json keys, "*" last), found ${JSON.stringify(manifest.typesVersions)}`
		);
	}
	return problems;
}

function sourceFor(pkgDir, distRelativeJs) {
	const base = distRelativeJs.replace(/^\.\/dist\//, '').replace(/\.js$/, '');
	for (const extension of SOURCE_EXTENSIONS) {
		const file = `src/${base}${extension}`;
		if (existsSync(join(pkgDir, file))) return { name: base, file };
	}
	return null;
}

function splitWildcard(esm) {
	const [prefix, suffix] = esm.replace(/^\.\/dist\//, '').split('*');
	return { prefix, suffix };
}

function wildcardSourceStems(pkgDir, prefix) {
	const dir = join(pkgDir, 'src', prefix);
	if (!existsSync(dir))
		throw new Error(`${pkgDir}: wildcard source directory src/${prefix} is missing`);
	return readdirSync(dir, { withFileTypes: true })
		.filter(
			(entry) =>
				entry.isFile() &&
				SOURCE_EXTENSIONS.some((extension) => entry.name.endsWith(extension)) &&
				!entry.name.endsWith('.d.ts') &&
				!TEST_SOURCE.test(entry.name)
		)
		.map((entry) => entry.name.replace(/\.[cm]?tsx?$/, ''))
		.sort();
}

/**
 * Derives `{ outName: srcFile }` build entries from the package's own exports map,
 * expanding wildcard subpaths over the matching `src/` directory.
 */
export function entriesFor(pkgDir) {
	const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
	const entries = {};
	for (const { key, esm } of compiledSubpaths(manifest)) {
		if (!esm?.startsWith('./dist/'))
			throw new Error(`${manifest.name}: exports["${key}"] has no ./dist target`);
		if (esm.includes('*')) {
			const { prefix, suffix } = splitWildcard(esm);
			const stems = wildcardSourceStems(pkgDir, prefix);
			if (stems.length === 0)
				throw new Error(`${manifest.name}: exports["${key}"] matches no source files`);
			for (const stem of stems) {
				const hit = sourceFor(pkgDir, `./dist/${prefix}${stem}${suffix}`);
				if (!hit)
					throw new Error(`${manifest.name}: no source for ${key} -> ${prefix}${stem}${suffix}`);
				entries[hit.name] = hit.file;
			}
			continue;
		}
		const hit = sourceFor(pkgDir, esm);
		if (!hit) throw new Error(`${manifest.name}: no source for exports["${key}"] -> ${esm}`);
		entries[hit.name] = hit.file;
	}
	return { manifest, entries };
}

function walkFiles(dir) {
	const files = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) files.push(...walkFiles(path));
		else files.push(path);
	}
	return files;
}

/** Checks built output: every target exists, wildcards are complete quadruples, nothing leaks. */
export function distProblems(pkgDir) {
	const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
	const name = manifest.name;
	const problems = [];
	const distDir = join(pkgDir, 'dist');
	if (!existsSync(distDir)) return [`${name}: dist/ is missing; build the package first`];

	for (const { key, esm } of compiledSubpaths(manifest)) {
		if (!esm) continue;
		const targets = [esm, toDts(esm), toCjs(esm), toDcts(esm)];
		if (!esm.includes('*')) {
			for (const target of targets) {
				if (!existsSync(join(pkgDir, target)))
					problems.push(`${name}: exports["${key}"] target ${target} was not built`);
			}
			continue;
		}
		const { prefix, suffix } = splitWildcard(esm);
		for (const stem of wildcardSourceStems(pkgDir, prefix)) {
			for (const target of targets) {
				const path = target.replace('*', stem);
				if (!existsSync(join(pkgDir, path)))
					problems.push(`${name}: exports["${key}"] target ${path} was not built`);
			}
		}
		const outDir = join(distDir, prefix);
		if (existsSync(outDir)) {
			// Every built module in a wildcard directory must come as a .js/.d.ts/.cjs/.d.cts quadruple.
			const stemsBy = new Map(
				targets.map((target) => [target.slice(target.indexOf('*') + 1), new Set()])
			);
			for (const file of readdirSync(outDir)) {
				const extension = [...stemsBy.keys()]
					.filter((candidate) => file.endsWith(candidate))
					.sort((a, b) => b.length - a.length)[0];
				if (extension) stemsBy.get(extension).add(file.slice(0, -extension.length));
			}
			const allStems = new Set([...stemsBy.values()].flatMap((stems) => [...stems]));
			for (const stem of allStems) {
				for (const [extension, stems] of stemsBy) {
					if (!stems.has(stem))
						problems.push(
							`${name}: dist/${prefix}${stem}${extension} is missing from its quadruple`
						);
				}
			}
		}
	}

	for (const file of walkFiles(distDir)) {
		const rel = relative(pkgDir, file);
		if (/(?:^|\/)(?:Users|home|node_modules)(?:\/|$)/.test(rel))
			problems.push(`${name}: dist file path ${rel} contains an absolute or node_modules segment`);
		if (rel.endsWith('.map'))
			problems.push(`${name}: ${rel} is a sourcemap; the build must not emit maps`);
		const content = readFileSync(file, 'utf8');
		const bundled = (BUNDLED_EXECUTABLES[name] ?? []).includes(rel.replaceAll('\\', '/'));
		for (const pattern of bundled
			? ABSOLUTE_PATH_PATTERNS
			: [...ABSOLUTE_PATH_PATTERNS, NODE_MODULES_PATTERN]) {
			const match = content.match(pattern);
			if (match)
				problems.push(
					`${name}: ${rel} contains "${match[0]}" (absolute path or node_modules leak)`
				);
		}
	}
	return problems;
}

const isDirectInvocation =
	process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectInvocation) {
	const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
	const args = process.argv.slice(2);
	const write = args.includes('--write');
	const checkDist = args.includes('--dist');
	const only = args.filter((arg) => !arg.startsWith('--'));
	const compiled = PACKAGES.filter(
		({ dirName, kind }) => kind === 'compiled' && (only.length === 0 || only.includes(dirName))
	);
	const problems = [];
	for (const { dirName } of compiled) {
		const pkgDir = packageRootFor(repoRoot, dirName);
		const manifestPath = join(pkgDir, 'package.json');
		let manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
		if (write) {
			manifest = rewriteManifest(manifest);
			writeFileSync(manifestPath, `${JSON.stringify(manifest, null, '\t')}\n`);
		}
		problems.push(...manifestProblems(manifest));
		try {
			entriesFor(pkgDir);
		} catch (error) {
			problems.push(error.message);
		}
		if (checkDist) problems.push(...distProblems(pkgDir));
	}
	if (problems.length > 0) {
		console.error(`Package exports check failed:\n${problems.map((p) => `- ${p}`).join('\n')}`);
		process.exit(1);
	}
	console.log(
		`Package exports check passed for ${compiled.length} compiled packages${checkDist ? ' (manifests and dist/)' : ''}.`
	);
}
