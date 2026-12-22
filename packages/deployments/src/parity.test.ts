import type { Address } from 'viem';
import { describe, expect, it } from 'vitest';
import {
	BASE_CHAIN_ID,
	BASE_SEPOLIA_CHAIN_ID,
	getContractAddressFromChainId,
	getMultiVaultAddressFromChainId,
	getTrustAddressFromChainId,
	INTUITION_MAINNET_CHAIN_ID,
	INTUITION_TESTNET_CHAIN_ID,
	type IntuitionDeploymentName,
	intuitionDeployments,
} from './index.js';

// Literal fixture from .port-source/v2-protocol/deployments.ts, source 52056c5ce.
const REFERENCE_DEPLOYMENTS = {
	Trust: {
		8453: '0x6cd905dF2Ed214b22e0d48FF17CD4200C1C6d8A3',
		84532: '0xA54b4E6e356b963Ee00d1C947f478d9194a1a210',
	},
	BaseEmissionsController: {
		8453: '0x7745bDEe668501E5eeF7e9605C746f9cDfb60667',
		84532: '0xEA4bB93907b35C09244f069c35A7E60EbeCA0f72',
	},
	WrappedTrust: {
		13579: '0xDE80b6EE63f7D809427CA350e30093F436A0fe35',
		1155: '0x81cFb09cb44f7184Ad934C09F82000701A4bF672',
	},
	MultiVault: {
		13579: '0xF76d6976DeBFbB012ebc53e925BC4AEFCaA7C6c6',
		1155: '0x6E35cF57A41fA15eA0EaE9C33e751b01A784Fe7e',
	},
	TrustBonding: {
		13579: '0xfa1bF01055239C674845aAEe5A5416f98f801BE3',
		1155: '0x635bBD1367B66E7B16a21D6E5A63C812fFC00617',
	},
	SatelliteEmissionsController: {
		13579: '0x67bacf20FF9EE3092F71E5a48270f20F1DAb8309',
		1155: '0x73B8819f9b157BE42172E3866fB0Ba0d5fA0A5c6',
	},
	BondingCurveRegistry: {
		13579: '0xbFE8068d5C5117c57d37464e33c937bC08317F88',
		1155: '0xd0E488Fb32130232527eedEB72f8cE2BFC0F9930',
	},
	LinearCurve: {
		13579: '0x9f272DAEfa66e031081430Ec138FD34190d6f671',
		1155: '0xc3eFD5471dc63d74639725f381f9686e3F264366',
	},
	OffsetProgressiveCurve: {
		13579: '0xd50CB061b1CE0560108fc3D58685d4eDb7594f20',
		1155: '0x23afF95153aa88D28B9B97Ba97629E05D5fD335d',
	},
	AtomWalletFactory: {
		13579: '0xdbaDd9a5f5B75A32ae403B7D44F5510Ac16939CA',
		1155: '0x33827373a7D1c7C78a01094071C2f6CE74253B9B',
	},
	AtomWalletBeacon: {
		13579: '0x8497Eb80fB9742265AeFE711856b2ecACABF1Cb0',
		1155: '0xC23cD55CF924b3FE4b97deAA0EAF222a5082A1FF',
	},
	AtomWarden: {
		13579: '0x1f2622D57D09B5E21738a8e0acE24ed9d4a2E32F',
		1155: '0x98C9BCecf318d0D1409Bf81Ea3551b629fAEC165',
	},
	EntryPoint: {
		13579: '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108',
		1155: '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108',
	},
} as const satisfies Partial<Record<IntuitionDeploymentName, Record<number, Address>>>;

// Explicit migration from PR #38; these addresses are not evidence of historical app parity.
const V110_UPDATES = {
	BaseEmissionsController: {
		'84532': '0x6B96fB3867b666A7957fa589866627ea902ec2C6',
	},
	TrustBonding: {
		'13579': '0x9E79446fE4B1683eF1678654554535a9c90B1C3D',
	},
	SatelliteEmissionsController: {
		'13579': '0x2f4ef00b05f5AA9976154125Cc46D47CAB75B1b7',
	},
	BondingCurveRegistry: {
		'13579': '0xb3bfd62d259E07d623844fC7bDB7D54F74Ff9052',
	},
	LinearCurve: {
		'13579': '0x7499bFa918DBc73Ace4A05D6194a5Cd343AE32Dd',
	},
	OffsetProgressiveCurve: {
		'13579': '0x96bb9020ba4D027E42C29eCB3CEcc2471E505E6C',
	},
	AtomWalletFactory: {
		'13579': '0x900cff1007055c850FB48695a3CB121290d6f17b',
	},
	AtomWalletBeacon: {
		'13579': '0x16deCCF5484bE9FFb5c8a2d800E0fdf27b876012',
	},
	AtomWarden: {
		'13579': '0xf3f875E0d390C9bA8Aa21881E983baDe91866A38',
	},
	DynamicFeeFlatPriceCurve: {
		'13579': '0x3Bd2D1335161f3F2FA9eaA35a537415F7b10156A',
	},
} as const;
// Explicit migration to the canonical testnet set (upgraded in place to v1.1.0); supersedes the testnet entries above.
const CANONICAL_TESTNET_UPDATES = {
	BaseEmissionsController: {
		'84532': '0x82592aF86cb8E7BF1167464c6aAE93B2f4447dC4',
	},
	MultiVault: {
		'13579': '0x2Ece8D4dEdcB9918A398528f3fa4688b1d2CAB91',
	},
	TrustBonding: {
		'13579': '0xFd318c71928a59D49F1FC6D08B925a656688aD4E',
	},
	SatelliteEmissionsController: {
		'13579': '0x21c20007879b560CCd3470C8F6E137B9fDf120F4',
	},
	BondingCurveRegistry: {
		'13579': '0x2AFC4949Dd3664219AA2c20133771658E93892A1',
	},
	LinearCurve: {
		'13579': '0x6df5eecd9B14E31C98A027b8634876E4805F71B0',
	},
	OffsetProgressiveCurve: {
		'13579': '0xE65EcaAF5964aC0d94459A66A59A8B9eBCE42CbB',
	},
	AtomWalletFactory: {
		'13579': '0xa4e96c6dB8Dd3314c64bF9d0E845A4905a8705d4',
	},
	AtomWalletBeacon: {
		'13579': '0x4B0aC884843576dBA0B0fda925f202aB8b546E33',
	},
	AtomWarden: {
		'13579': '0x040B7760EFDEd7e933CFf419224b57DFB9Eb4488',
	},
	DynamicFeeFlatPriceCurve: {
		'13579': '0x9428214CA6545e653CE420e96De9F09b62feFaFe',
	},
} as const;
const CANDIDATE_DEPLOYMENTS = { ...REFERENCE_DEPLOYMENTS };
const expectedDeployments = Object.fromEntries(
	[...new Set([...Object.keys(CANDIDATE_DEPLOYMENTS), ...Object.keys(V110_UPDATES)])].map(
		(name) => [
			name,
			{
				...(CANDIDATE_DEPLOYMENTS as Record<string, Record<number, Address>>)[name],
				...(V110_UPDATES as Record<string, Record<number, Address>>)[name],
				...(CANONICAL_TESTNET_UPDATES as Record<string, Record<number, Address>>)[name],
			},
		]
	)
) as Record<IntuitionDeploymentName, Record<number, Address>>;

const CHAIN_IDS = [
	BASE_CHAIN_ID,
	BASE_SEPOLIA_CHAIN_ID,
	INTUITION_MAINNET_CHAIN_ID,
	INTUITION_TESTNET_CHAIN_ID,
];

describe('reference deployments with explicit v1.1.0 migrations', () => {
	it('matches every reference name and address, with no extra entries', () => {
		expect(intuitionDeployments).toEqual(expectedDeployments);
	});
	for (const name of Object.keys(expectedDeployments) as IntuitionDeploymentName[]) {
		for (const chainId of CHAIN_IDS) {
			it(`${name} on ${chainId} preserves both generic call orders`, () => {
				const expected = expectedDeployments[name][chainId];
				if (expected) {
					expect(getContractAddressFromChainId(name, chainId)).toBe(expected);
					expect(getContractAddressFromChainId(chainId, name)).toBe(expected);
				} else {
					const message = `Contract ${name} not found for chain ID ${chainId}`;
					expect(() => getContractAddressFromChainId(name, chainId)).toThrow(message);
					expect(() => getContractAddressFromChainId(chainId, name)).toThrow(message);
				}
			});
		}
	}
	it('preserves the one-argument shortcuts on every supported chain', () => {
		for (const chainId of CHAIN_IDS) {
			for (const [name, helper] of [
				['Trust', getTrustAddressFromChainId],
				['MultiVault', getMultiVaultAddressFromChainId],
			] as const) {
				const expected = expectedDeployments[name][chainId];
				if (expected) expect(helper(chainId)).toBe(expected);
				else
					expect(() => helper(chainId)).toThrow(
						`Contract ${name} not found for chain ID ${chainId}`
					);
			}
		}
	});
});
