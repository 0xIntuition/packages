import { describe, expect, it } from 'vitest';

import { intuitionDeployments } from './deployments';
import { intuitionTestnet } from './networks';

describe('intuitionDeployments — chain 13579 golden pin', () => {
	it('resolves the canonical testnet set for chain 13579', () => {
		expect(intuitionTestnet.id).toBe(13_579);
		const testnetSet = Object.fromEntries(
			Object.entries(intuitionDeployments).flatMap(([name, addresses]) => {
				const address = addresses[13_579];
				return address ? [[name, address]] : [];
			})
		);
		expect(testnetSet).toEqual({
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

	it('keeps the Base-only contracts off chain 13579', () => {
		expect(intuitionDeployments.Trust[13_579]).toBeUndefined();
		expect(intuitionDeployments.BaseEmissionsController[13_579]).toBeUndefined();
	});
});
