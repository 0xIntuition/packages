#!/usr/bin/env node

/**
 * Packs every built workspace package and installs the tarballs into a clean
 * consumer project, for scripts/module-format-smoke.cjs to load under other
 * Node versions (the CI `module-format-compat` job).
 *
 * Usage: node scripts/prepare-module-format-consumer.mjs <consumer-dir>
 * Run `bun run build` first. The consumer directory must not exist yet.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGES, packageRootFor } from './package-registry.mjs';

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const consumerArg = process.argv[2];
if (!consumerArg) throw new Error('usage: prepare-module-format-consumer.mjs <consumer-dir>');
const consumer = resolve(consumerArg);
if (existsSync(consumer)) throw new Error(`${consumer} already exists`);

const tarballDir = resolve(consumer, 'tarballs');
mkdirSync(tarballDir, { recursive: true });

const run = (command, args, cwd) =>
	execFileSync(command, args, {
		cwd,
		encoding: 'utf8',
		env: { ...process.env, NPM_CONFIG_CACHE: resolve(consumer, '.npm-cache') },
		maxBuffer: 1024 * 1024 * 100,
		stdio: ['ignore', 'pipe', 'inherit'],
	});

for (const { dirName, kind } of PACKAGES) {
	const cwd = packageRootFor(repoRoot, dirName);
	if (kind === 'compiled' && !existsSync(resolve(cwd, 'dist/index.cjs'))) {
		throw new Error(`${dirName} is not built; run bun run build first`);
	}
	run('npm', ['pack', '--ignore-scripts', '--pack-destination', tarballDir], cwd);
}

writeFileSync(
	resolve(consumer, 'package.json'),
	`${JSON.stringify({ name: 'module-format-consumer', private: true }, null, 2)}\n`
);
const tarballs = readdirSync(tarballDir)
	.filter((file) => file.endsWith('.tgz'))
	.map((file) => resolve(tarballDir, file));
run(
	'npm',
	[
		'install',
		'--ignore-scripts',
		'--no-package-lock',
		'--no-audit',
		'--no-fund',
		// The peer set the clean-room smoke (scripts/smoke-tarballs.mjs) installs.
		'viem@2.31.4',
		'@tanstack/react-query@5.90.2',
		'react@19.1.0',
		'react-dom@19.1.0',
		'wagmi@2.15.4',
		...tarballs,
	],
	consumer
);
console.log(`Installed ${tarballs.length} tarballs into ${consumer}`);
