import type { Address } from 'viem';
import { base, baseSepolia } from 'viem/chains';

import { intuitionMainnet, intuitionTestnet } from './networks';

export const BASE_CHAIN_ID = base.id;
export const BASE_SEPOLIA_CHAIN_ID = baseSepolia.id;
export const INTUITION_MAINNET_CHAIN_ID = 1155;
export const INTUITION_TESTNET_CHAIN_ID = 13579;

export type IntuitionDeploymentName =
	| 'Trust'
	| 'BaseEmissionsController'
	| 'WrappedTrust'
	| 'MultiVault'
	| 'TrustBonding'
	| 'SatelliteEmissionsController'
	| 'BondingCurveRegistry'
	| 'LinearCurve'
	| 'OffsetProgressiveCurve'
	| 'DynamicFeeFlatPriceCurve'
	| 'AtomWalletFactory'
	| 'AtomWalletBeacon'
	| 'AtomWarden'
	| 'EntryPoint';

export const intuitionDeployments: {
	[key in IntuitionDeploymentName]: {
		[chainId: number]: Address;
	};
} = {
	Trust: {
		[base.id]: '0x6cd905dF2Ed214b22e0d48FF17CD4200C1C6d8A3',
		[baseSepolia.id]: '0xA54b4E6e356b963Ee00d1C947f478d9194a1a210',
	},
	BaseEmissionsController: {
		[base.id]: '0x7745bDEe668501E5eeF7e9605C746f9cDfb60667',
		[baseSepolia.id]: '0x82592aF86cb8E7BF1167464c6aAE93B2f4447dC4',
	},
	WrappedTrust: {
		[intuitionTestnet.id]: '0xDE80b6EE63f7D809427CA350e30093F436A0fe35',
		[intuitionMainnet.id]: '0x81cFb09cb44f7184Ad934C09F82000701A4bF672',
	},
	MultiVault: {
		// Reference canonical testnet deployment; historical instances use overrides.
		[intuitionTestnet.id]: '0x2Ece8D4dEdcB9918A398528f3fa4688b1d2CAB91',
		[intuitionMainnet.id]: '0x6E35cF57A41fA15eA0EaE9C33e751b01A784Fe7e',
	},
	TrustBonding: {
		[intuitionTestnet.id]: '0xFd318c71928a59D49F1FC6D08B925a656688aD4E',
		[intuitionMainnet.id]: '0x635bBD1367B66E7B16a21D6E5A63C812fFC00617',
	},
	SatelliteEmissionsController: {
		[intuitionTestnet.id]: '0x21c20007879b560CCd3470C8F6E137B9fDf120F4',
		[intuitionMainnet.id]: '0x73B8819f9b157BE42172E3866fB0Ba0d5fA0A5c6',
	},
	BondingCurveRegistry: {
		[intuitionTestnet.id]: '0x2AFC4949Dd3664219AA2c20133771658E93892A1',
		[intuitionMainnet.id]: '0xd0E488Fb32130232527eedEB72f8cE2BFC0F9930',
	},
	LinearCurve: {
		[intuitionTestnet.id]: '0x6df5eecd9B14E31C98A027b8634876E4805F71B0',
		[intuitionMainnet.id]: '0xc3eFD5471dc63d74639725f381f9686e3F264366',
	},
	OffsetProgressiveCurve: {
		[intuitionTestnet.id]: '0xE65EcaAF5964aC0d94459A66A59A8B9eBCE42CbB',
		[intuitionMainnet.id]: '0x23afF95153aa88D28B9B97Ba97629E05D5fD335d',
	},
	// Registered as curve id 3 in the testnet BondingCurveRegistry. The mainnet curve deploys and
	// registers separately, after the v1.1.0 upgrade; add its address then.
	DynamicFeeFlatPriceCurve: {
		[intuitionTestnet.id]: '0x9428214CA6545e653CE420e96De9F09b62feFaFe',
	},
	AtomWalletFactory: {
		[intuitionTestnet.id]: '0xa4e96c6dB8Dd3314c64bF9d0E845A4905a8705d4',
		[intuitionMainnet.id]: '0x33827373a7D1c7C78a01094071C2f6CE74253B9B',
	},
	AtomWalletBeacon: {
		[intuitionTestnet.id]: '0x4B0aC884843576dBA0B0fda925f202aB8b546E33',
		[intuitionMainnet.id]: '0xC23cD55CF924b3FE4b97deAA0EAF222a5082A1FF',
	},
	AtomWarden: {
		[intuitionTestnet.id]: '0x040B7760EFDEd7e933CFf419224b57DFB9Eb4488',
		[intuitionMainnet.id]: '0x98C9BCecf318d0D1409Bf81Ea3551b629fAEC165',
	},
	EntryPoint: {
		[intuitionTestnet.id]: '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108',
		[intuitionMainnet.id]: '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108',
	},
};
