import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const packageJson = JSON.parse(
	readFileSync(new URL('../package.json', import.meta.url), 'utf8')
) as {
	main: string;
	module: string;
	types: string;
	files: string[];
	exports: Record<string, unknown>;
	scripts: Record<string, string>;
};

describe('@0xintuition/primitives package manifest', () => {
	it('exports built entrypoints for npm consumers', () => {
		expect(packageJson.main).toBe('./dist/index.cjs');
		expect(packageJson.module).toBe('./dist/index.js');
		expect(packageJson.types).toBe('./dist/index.d.cts');
		expect(packageJson.files).toEqual(['dist', 'README.md', 'LICENSE']);
		expect(packageJson.exports).toMatchObject({
			'.': {
				'module-sync': { types: './dist/index.d.ts', default: './dist/index.js' },
				import: { types: './dist/index.d.ts', default: './dist/index.js' },
				require: { types: './dist/index.d.cts', default: './dist/index.cjs' },
			},
			'./package.json': './package.json',
			'./atom': {
				'module-sync': { types: './dist/atom.d.ts', default: './dist/atom.js' },
				import: { types: './dist/atom.d.ts', default: './dist/atom.js' },
				require: { types: './dist/atom.d.cts', default: './dist/atom.cjs' },
			},
			'./predicate': {
				'module-sync': { types: './dist/predicate.d.ts', default: './dist/predicate.js' },
				import: { types: './dist/predicate.d.ts', default: './dist/predicate.js' },
				require: { types: './dist/predicate.d.cts', default: './dist/predicate.cjs' },
			},
			'./triple': {
				'module-sync': { types: './dist/triple.d.ts', default: './dist/triple.js' },
				import: { types: './dist/triple.d.ts', default: './dist/triple.js' },
				require: { types: './dist/triple.d.cts', default: './dist/triple.cjs' },
			},
			'./discover': {
				'module-sync': { types: './dist/discover.d.ts', default: './dist/discover.js' },
				import: { types: './dist/discover.d.ts', default: './dist/discover.js' },
				require: { types: './dist/discover.d.cts', default: './dist/discover.cjs' },
			},
			'./validate': {
				'module-sync': { types: './dist/validate.d.ts', default: './dist/validate.js' },
				import: { types: './dist/validate.d.ts', default: './dist/validate.js' },
				require: { types: './dist/validate.d.cts', default: './dist/validate.cjs' },
			},
			'./types': {
				'module-sync': { types: './dist/types.d.ts', default: './dist/types.js' },
				import: { types: './dist/types.d.ts', default: './dist/types.js' },
				require: { types: './dist/types.d.cts', default: './dist/types.cjs' },
			},
		});
	});

	it('packs directly from the package root', () => {
		expect(packageJson.scripts['pack:dry-run']).toBe(
			'bun run build && npm pack --ignore-scripts --dry-run --json'
		);
		expect(packageJson.scripts['pack:release']).toBe(
			'bun run build && node ../../scripts/pack-release.mjs'
		);
		expect(packageJson.scripts.prepublishOnly).toBe(
			'bun run build && node ../../scripts/guard-direct-publish.mjs'
		);
	});
});
