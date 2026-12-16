import { base, baseSepolia } from 'viem/chains';
import { describe, expect, it } from 'vitest';

import {
	BASE_CHAIN_ID,
	BASE_SEPOLIA_CHAIN_ID,
	getContractAddressFromChainId,
	getMultiVaultAddressFromChainId,
	getTrustAddressFromChainId,
	INTUITION_MAINNET_CHAIN_ID,
	INTUITION_TESTNET_CHAIN_ID,
	intuitionDeployments,
	intuitionMainnet,
	intuitionPeripheryDeployments,
	intuitionTestnet,
} from './index';

describe('@0xintuition/deployments', () => {
	it('exports typed Intuition chain metadata', () => {
		expect(intuitionMainnet.id).toBe(INTUITION_MAINNET_CHAIN_ID);
		expect(intuitionTestnet.id).toBe(INTUITION_TESTNET_CHAIN_ID);
		expect(BASE_CHAIN_ID).toBe(base.id);
		expect(BASE_SEPOLIA_CHAIN_ID).toBe(baseSepolia.id);
	});

	it('resolves protocol deployment addresses', () => {
		expect(getTrustAddressFromChainId(base.id)).toBe(intuitionDeployments.Trust[base.id]);
		expect(getContractAddressFromChainId('Trust', baseSepolia.id)).toBe(
			intuitionDeployments.Trust[baseSepolia.id]
		);
		expect(getMultiVaultAddressFromChainId(INTUITION_MAINNET_CHAIN_ID)).toBe(
			intuitionDeployments.MultiVault[INTUITION_MAINNET_CHAIN_ID]
		);
	});

	it('throws for missing deployment lookups', () => {
		expect(() => getContractAddressFromChainId('MultiVault', 999_999)).toThrow(
			'Contract MultiVault not found for chain ID 999999'
		);
	});

	// Canonical testnet set: the contracts the 13579 MultiVault is wired to on chain.
	it('pins the canonical chain 13579 set', () => {
		const testnet = Object.fromEntries(
			Object.entries(intuitionDeployments).flatMap(([name, byChain]) => {
				const address = byChain[INTUITION_TESTNET_CHAIN_ID];
				return address ? [[name, address]] : [];
			})
		);
		expect(testnet).toEqual({
			WrappedTrust: '0xDE80b6EE63f7D809427CA350e30093F436A0fe35',
			MultiVault: '0x2Ece8D4dEdcB9918A398528f3fa4688b1d2CAB91',
			TrustBonding: '0xFd318c71928a59D49F1FC6D08B925a656688aD4E',
			SatelliteEmissionsController: '0x21c20007879b560CCd3470C8F6E137B9fDf120F4',
			BondingCurveRegistry: '0x2AFC4949Dd3664219AA2c20133771658E93892A1',
			LinearCurve: '0x6df5eecd9B14E31C98A027b8634876E4805F71B0',
			OffsetProgressiveCurve: '0xE65EcaAF5964aC0d94459A66A59A8B9eBCE42CbB',
			DynamicFeeFlatPriceCurve: '0x9428214CA6545e653CE420e96De9F09b62feFaFe',
			AtomWalletFactory: '0xa4e96c6dB8Dd3314c64bF9d0E845A4905a8705d4',
			AtomWalletBeacon: '0x4B0aC884843576dBA0B0fda925f202aB8b546E33',
			AtomWarden: '0x040B7760EFDEd7e933CFf419224b57DFB9Eb4488',
			EntryPoint: '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108',
		});
	});

	it('carries the mainnet and testnet FeeProxy', () => {
		expect(intuitionPeripheryDeployments.FeeProxy).toEqual({
			[INTUITION_MAINNET_CHAIN_ID]: '0x45B65BB9FFC4BC51C9e3a56902d9183dcff51B55',
			[INTUITION_TESTNET_CHAIN_ID]: '0xD9BAA732a542F7C964cCa1bF9a246d4a5F1A0d79',
		});
	});

	it('carries no TrustSwapAndBridgeRouter address until the deadline router is redeployed', () => {
		expect(intuitionPeripheryDeployments.TrustSwapAndBridgeRouter).toEqual({});
	});
});
