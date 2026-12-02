#!/usr/bin/env node
'use strict';

/**
 * Loads every public `@0xintuition/*` specifier installed in a consumer
 * project through both `import()` and `require()`, and checks that both module
 * formats expose the same export names.
 *
 * Plain CommonJS on purpose: CI runs it on every Node version in the
 * module-format matrix (Node 18 upward; it also runs on Node 16), without bun.
 *
 * Usage:
 *   node scripts/module-format-smoke.cjs --consumer <dir> [--expected <file>] [--json <out>]
 *
 * --consumer  project whose node_modules holds the installed tarballs (default: cwd)
 * --expected  expected-failures file; any failure not listed there, and any
 *             listed failure that now passes, fails the run
 * --json      also write the full per-specifier result to this file
 */

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');

function parseArgs(argv) {
	const args = { consumer: process.cwd(), expected: null, json: null };
	for (let index = 0; index < argv.length; index += 1) {
		const flag = argv[index];
		const value = argv[index + 1];
		if (flag === '--consumer' || flag === '--expected' || flag === '--json') {
			if (!value) throw new Error(`${flag} needs a value`);
			args[flag.slice(2)] = path.resolve(value);
			index += 1;
		} else {
			throw new Error(`unknown argument ${flag}`);
		}
	}
	return args;
}

/** `require(esm)` is on by default from Node 20.19 and 22.12; `module-sync` applies there too. */
function supportsRequireEsm(version) {
	const [major, minor] = version.replace(/^v/, '').split('.').map(Number);
	if (major >= 23) return true;
	if (major === 22) return minor >= 12;
	if (major === 20) return minor >= 19;
	return false;
}

function esmTargetOf(value) {
	if (typeof value === 'string') return value;
	if (!value || typeof value !== 'object') return null;
	for (const condition of ['module-sync', 'import']) {
		const entry = value[condition];
		if (typeof entry === 'string') return entry;
		if (entry && typeof entry.default === 'string') return entry.default;
	}
	return null;
}

/** Every public specifier; each wildcard subpath is expanded to one real module. */
function enumerateSpecifiers(consumer) {
	const scopeDir = path.join(consumer, 'node_modules', '@0xintuition');
	const specifiers = [];
	for (const dirName of fs.readdirSync(scopeDir).sort()) {
		const packageDir = path.join(scopeDir, dirName);
		const manifestPath = path.join(packageDir, 'package.json');
		if (!fs.existsSync(manifestPath)) continue;
		const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
		for (const key of Object.keys(manifest.exports || {})) {
			if (key === './package.json' || key.endsWith('.json')) continue;
			let subpath = key;
			if (key.includes('*')) {
				const target = esmTargetOf(manifest.exports[key]);
				const parts = target.split('*');
				const dir = path.join(packageDir, parts[0]);
				const match = fs
					.readdirSync(dir)
					.sort()
					.find((file) => file.endsWith(parts[1]));
				if (!match) throw new Error(`${manifest.name}: no built module matches ${key}`);
				subpath = key.replace('*', match.slice(0, match.length - parts[1].length));
			}
			specifiers.push(manifest.name + (subpath === '.' ? '' : subpath.slice(1)));
		}
	}
	return specifiers;
}

function describeError(error) {
	const code = error?.code || error?.name || 'Error';
	const message = String(error?.message).split('\n')[0];
	return `${code}: ${message.slice(0, 200)}`;
}

/** Node adds `__esModule` to namespaces that `require(esm)` returns when they have a default export. */
function exportNames(namespace) {
	return Object.keys(namespace)
		.filter((name) => name !== '__esModule')
		.sort();
}

function matchesExpectation(entry, specifier, mode, version) {
	if (entry.mode !== mode) return false;
	if (entry.when === 'without-require-esm' && supportsRequireEsm(version)) return false;
	if (entry.when !== 'without-require-esm' && entry.when !== 'always') {
		throw new Error(`unknown "when" ${JSON.stringify(entry.when)} in expected failures`);
	}
	return entry.packages.some((name) => specifier === name || specifier.startsWith(`${name}/`));
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	const consumerRequire = createRequire(path.join(args.consumer, 'module-format-smoke.cjs'));
	// import() resolves from the importing file, so import through a shim in the consumer.
	const shimPath = path.join(args.consumer, '.module-format-smoke-import.mjs');
	fs.writeFileSync(shimPath, 'export default (specifier) => import(specifier);\n');
	const importFromConsumer = (await import(pathToFileURL(shimPath).href)).default;

	const specifiers = enumerateSpecifiers(args.consumer);
	const results = {};
	for (const specifier of specifiers) {
		const result = {};
		try {
			result.import = exportNames(await importFromConsumer(specifier));
		} catch (error) {
			result.importError = describeError(error);
		}
		try {
			result.require = exportNames(consumerRequire(specifier));
		} catch (error) {
			result.requireError = describeError(error);
		}
		results[specifier] = result;
	}

	const version = process.version;
	const expected = args.expected
		? JSON.parse(fs.readFileSync(args.expected, 'utf8')).expectedFailures
		: [];
	const problems = [];
	const counts = { import: 0, require: 0, both: 0, namesMatch: 0 };
	for (const specifier of specifiers) {
		const result = results[specifier];
		for (const mode of ['import', 'require']) {
			const failed = `${mode}Error` in result;
			if (!failed) counts[mode] += 1;
			const expectedToFail = expected.some((entry) =>
				matchesExpectation(entry, specifier, mode, version)
			);
			if (failed && !expectedToFail)
				problems.push(`${mode}(${specifier}) failed: ${result[`${mode}Error`]}`);
			if (!failed && expectedToFail)
				problems.push(
					`${mode}(${specifier}) passed but is listed as an expected failure; update the list`
				);
		}
		if (result.import && result.require) {
			counts.both += 1;
			if (JSON.stringify(result.import) === JSON.stringify(result.require)) counts.namesMatch += 1;
			else
				problems.push(
					`${specifier}: require() exports ${JSON.stringify(result.require)} but import() exports ${JSON.stringify(result.import)}`
				);
		}
	}

	// Dual-package hazard: with module-sync, require() and import() share one class.
	const hazardSpecifier = '@0xintuition/pipeline-runtime/request-slot';
	let hazard = 'skipped';
	if (specifiers.includes(hazardSpecifier) && !results[hazardSpecifier].requireError) {
		const fromImport = (await importFromConsumer(hazardSpecifier)).RequestSlotTimeoutError;
		const fromRequire = consumerRequire(hazardSpecifier).RequestSlotTimeoutError;
		assert.strictEqual(typeof fromImport, 'function', 'RequestSlotTimeoutError must be exported');
		const same = fromImport === fromRequire;
		hazard = same
			? 'single class instance'
			: 'two class copies (accepted below Node 22.12 / 20.19)';
		if (supportsRequireEsm(version) && !same) {
			problems.push(
				`${hazardSpecifier}: require() and import() returned different RequestSlotTimeoutError classes`
			);
		}
	}

	fs.rmSync(shimPath, { force: true });
	if (args.json) fs.writeFileSync(args.json, `${JSON.stringify({ version, results }, null, 2)}\n`);

	const total = specifiers.length;
	console.log(
		`module-format smoke on Node ${version} (require(esm): ${supportsRequireEsm(version) ? 'yes' : 'no'}): ` +
			`import ${counts.import}/${total}, require ${counts.require}/${total}, ` +
			`export names equal ${counts.namesMatch}/${counts.both}; dual hazard: ${hazard}`
	);
	if (problems.length > 0) {
		console.error(
			`module-format smoke failed:\n${problems.map((problem) => `- ${problem}`).join('\n')}`
		);
		process.exit(1);
	}
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
