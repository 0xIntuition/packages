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

describe('@0xintuition/schema-org package manifest', () => {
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
			'./*': {
				'module-sync': {
					types: './dist/generated/types/*.d.ts',
					default: './dist/generated/types/*.js',
				},
				import: { types: './dist/generated/types/*.d.ts', default: './dist/generated/types/*.js' },
				require: {
					types: './dist/generated/types/*.d.cts',
					default: './dist/generated/types/*.cjs',
				},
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
