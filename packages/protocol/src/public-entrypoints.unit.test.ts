import { readFileSync } from 'node:fs';

import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import * as contracts from './contracts';
import * as protocol from './index';

const packageJson = JSON.parse(
	readFileSync(new URL('../package.json', import.meta.url), 'utf8')
) as {
	version: string;
	main: string;
	module: string;
	types: string;
	files: string[];
	exports: Record<string, unknown>;
	publishConfig: Record<string, unknown>;
	scripts: Record<string, string>;
};

describe('@0xintuition/protocol package manifest', () => {
	it('publishes stable protocol v4 on latest', () => {
		expect(packageJson.version).toBe('4.1.0');
		expect(packageJson.publishConfig).toEqual({ access: 'public', tag: 'latest' });
	});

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

describe('@0xintuition/protocol wrapper entrypoints', () => {
	const entrypoints: Record<string, unknown> = protocol;

	it.each([
		'multiVaultGetAtomUriConfig',
		'multiVaultValidateCreateAtomsWithUris',
		'multiVaultCreateAtomsWithUrisEncode',
		'multiVaultCreateAtomsWithUris',
		'eventParseAtomContextRegistered',
		'eventParseAtomUriConfigUpdated',
		'associateAtomCreationContext',
		'atomWardenBatchGrantAtomWalletOwnership',
		'atomWardenClaimAsCreatorAfterExpiry',
		'atomWardenClaimAuthorizationTypehash',
		'atomWardenClaimCapWindow',
		'atomWardenClaimNonces',
		'atomWardenClaimOwnershipOverAddressAtom',
		'atomWardenClaimWindow',
		'atomWardenClaimWithAuthorization',
		'atomWardenClaimsInWindow',
		'atomWardenCurrentClaimWindowId',
		'atomWardenGrantAtomWalletOwnership',
		'atomWardenIncrementNonce',
		'atomWardenMaxBatchSize',
		'atomWardenMaxClaimsPerWindow',
		'atomWardenMaxValidAfter',
		'atomWardenMaxValidUntil',
		'atomWardenMinFeeThreshold',
		'atomWardenOperatorRole',
		'atomWardenSetClaimCapWindow',
		'atomWardenSetClaimWindow',
		'atomWardenSetMaxClaimsPerWindow',
		'atomWardenSetMaxValidAfter',
		'atomWardenSetMaxValidUntil',
		'atomWardenSetMinFeeThreshold',
		'atomWardenSetMultiVault',
		'atomWardenSetSignatureThreshold',
		'atomWardenSignatureThreshold',
		'atomWardenSignerCount',
		'atomWardenSignerRole',
		'bondingCurveRegistryCurveAddresses',
		'bondingCurveRegistryPreviewMint',
		'dynamicFeeFlatPriceCurveClaim',
		'dynamicFeeFlatPriceCurveClaimEncode',
		'dynamicFeeFlatPriceCurveClaimable',
		'dynamicFeeFlatPriceCurveClaimableAcross',
		'dynamicFeeFlatPriceCurveGetConfig',
		'dynamicFeeFlatPriceCurveMultiVaultAddress',
		'dynamicFeeFlatPriceCurveOwner',
		'dynamicFeeFlatPriceCurvePendingFor',
		'dynamicFeeFlatPriceCurvePreviewRedeemFor',
		'dynamicFeeFlatPriceCurveQuoteDepositFee',
		'dynamicFeeFlatPriceCurveQuoteRedeemFee',
		'dynamicFeeFlatPriceCurveTierFeeOverride',
		'dynamicFeeFlatPriceCurveUserStake',
		'dynamicFeeFlatPriceCurveUserTopTier',
		'dynamicFeeFlatPriceCurveVaultStake',
		'eventParseClaimed',
		'eventParseDepositBandRecorded',
		'eventParseDepositRecorded',
		'multiVaultApproveEncode',
		'multiVaultCreateAtomsFor',
		'multiVaultCreateAtomsForEncode',
		'multiVaultCreateTriplesFor',
		'multiVaultCreateTriplesForEncode',
		'multiVaultIsApprovedToCreate',
		'multiVaultIsApprovedToDeposit',
		'multiVaultIsApprovedToRedeem',
		'multiVaultMulticall',
		'multiVaultMulticallEncode',
	])('exports %s', (name) => {
		expect(entrypoints[name]).toBeTypeOf('function');
	});

	it('exports contracts-v2 provenance', () => {
		expect(protocol.contractsV2Provenance).toMatchObject({
			package: '@0xintuition/contracts-v2',
			version: '1.1.0-alpha.1',
			source: 'registry',
			verified: true,
		});
		expect(protocol.contractsV2Provenance.integrity).toMatch(/^sha512-[A-Za-z0-9+/]+={0,2}$/);
		expect(new Date(protocol.contractsV2Provenance.verifiedAt).toISOString()).toBe(
			protocol.contractsV2Provenance.verifiedAt
		);
	});

	it('keeps deployment bytecode on the contracts subpath', () => {
		expect(entrypoints.AtomWardenAbi).toEqual(expect.any(Array));
		expect(entrypoints.DynamicFeeFlatPriceCurveAbi).toEqual(expect.any(Array));
		expect(Object.keys(protocol).some((name) => name.endsWith('Bytecode'))).toBe(false);
		expect(contracts.AtomWardenBytecode).toMatch(/^0x[0-9a-f]+$/i);
		expect(contracts.DynamicFeeFlatPriceCurveBytecode).toMatch(/^0x[0-9a-f]+$/i);
	});

	it('exports every approval bit combination as a plain object', () => {
		expect(entrypoints.ApprovalTypes).toEqual({
			NONE: 0,
			DEPOSIT: 1,
			REDEMPTION: 2,
			BOTH: 3,
			CREATION: 4,
			DEPOSIT_AND_CREATION: 5,
			REDEMPTION_AND_CREATION: 6,
			ALL: 7,
		});
	});

	it('encodes creator attribution and explicit multicall value allocations', () => {
		const creator = '0x1111111111111111111111111111111111111111';
		const approval = protocol.multiVaultApproveEncode(creator, protocol.ApprovalTypes.CREATION);
		const atoms = protocol.multiVaultCreateAtomsForEncode(creator, ['0x1234'], [9n]);
		const subject = `0x${'11'.repeat(32)}` as const;
		const predicate = `0x${'22'.repeat(32)}` as const;
		const object = `0x${'33'.repeat(32)}` as const;
		const triples = protocol.multiVaultCreateTriplesForEncode(
			creator,
			[subject],
			[predicate],
			[object],
			[7n]
		);
		const decode = (data: `0x${string}`) =>
			decodeFunctionData({ abi: protocol.MultiVaultAbi, data });

		expect(decode(approval)).toEqual({ functionName: 'approve', args: [creator, 4] });
		expect(decode(atoms)).toEqual({
			functionName: 'createAtomsFor',
			args: [creator, ['0x1234'], [9n]],
		});
		expect(decode(triples)).toEqual({
			functionName: 'createTriplesFor',
			args: [creator, [subject], [predicate], [object], [7n]],
		});
		expect(
			decode(protocol.multiVaultMulticallEncode([approval, atoms, triples], [0n, 9n, 7n]))
		).toEqual({
			functionName: 'multicall',
			args: [
				[approval, atoms, triples],
				[0n, 9n, 7n],
			],
		});
	});
});
