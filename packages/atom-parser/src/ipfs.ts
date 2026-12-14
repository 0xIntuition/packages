import { CID } from 'multiformats/cid';

export interface DecodedIpfsCid {
	/** The CID string `parseAtom` reports as `cid` for `ipfs://<input>`. */
	canonical: string;
	version: 0 | 1;
	/** Multicodec of the content, for example `0x55` (raw) or `0x70` (dag-pb). */
	codec: number;
	/** Multihash function code, for example `0x12` (sha2-256). */
	hashCode: number;
	digest: Uint8Array;
}

/**
 * Decodes a CID with the same parser `parseAtom` uses for `ipfs://` atoms.
 * Returns `undefined` for anything that is not a valid CID string.
 */
export function decodeIpfsCid(cid: string): DecodedIpfsCid | undefined {
	let parsed: CID;
	try {
		parsed = CID.parse(cid);
	} catch {
		return undefined;
	}
	return {
		canonical: parsed.toString(),
		version: parsed.version,
		codec: parsed.code,
		hashCode: parsed.multihash.code,
		digest: parsed.multihash.digest,
	};
}
