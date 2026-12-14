import { afterEach, beforeAll, describe, expect, it, jest } from 'bun:test';
import { CID } from 'multiformats/cid';
import { sha256 } from 'multiformats/hashes/sha2';
import { decodeIpfsCid } from '../src/ipfs.ts';
import { parseAtom } from '../src/parse.ts';
import type {
	IpfsParseResult,
	IpfsResolver,
	IpfsResolverContext,
	IpfsResolverResult,
} from '../src/types.ts';
import { installFixtureTransport } from './fixture-transport';

const DOC = {
	'@context': 'https://schema.org',
	'@type': 'Thing',
	name: 'has type',
	url: 'https://example.com/has-type',
};
const DOC_BYTES = new TextEncoder().encode(JSON.stringify(DOC));
let RAW_CID: string;
let transportRequests = 0;

beforeAll(async () => {
	RAW_CID = CID.create(1, 0x55, await sha256.digest(DOC_BYTES)).toString();
	// Any request reaching the (http) transport is counted and fails.
	installFixtureTransport(async () => {
		transportRequests++;
		throw new Error('transport must not be used when ipfsResolver is set');
	});
});

afterEach(() => {
	jest.useRealTimers();
});

async function flushMicrotasks(): Promise<void> {
	for (let i = 0; i < 10; i++) await Promise.resolve();
}

function asIpfs(result: Awaited<ReturnType<typeof parseAtom>>): IpfsParseResult {
	expect(result.kind).toBe('ipfs');
	return result as IpfsParseResult;
}

describe('ParseOptions.ipfsResolver (AC-1)', () => {
	it('analyzes resolver bytes as a resolved_ipfs document and makes no request', async () => {
		transportRequests = 0;
		const calls: Array<{ cid: string; path: string | undefined; maxBytes: number }> = [];
		const resolver: IpfsResolver = async (ref, ctx) => {
			calls.push({ ...ref, maxBytes: ctx.maxBytes });
			return { status: 'resolved', bytes: DOC_BYTES, contentType: 'application/json' };
		};
		const result = asIpfs(
			await parseAtom(`ipfs://${RAW_CID}`, {
				ipfsResolver: resolver,
				// A configured gateway must be ignored in favour of the resolver.
				ipfsGatewayBaseUrl: 'http://gateway.example',
				allowHttp: true,
			})
		);

		expect(calls).toEqual([{ cid: RAW_CID, path: undefined, maxBytes: 1_048_576 }]);
		expect(transportRequests).toBe(0);
		expect(result.remote).toBeUndefined();
		expect(result.resolution).toEqual({ status: 'resolved' });
		expect(result.subtype).toBe('json_document');
		expect(result.structuredDocument?.source).toBe('resolved_ipfs');
		expect(result.structuredDocument?.schemaType).toBe('Thing');
		expect(result.structuredDocument?.data).toEqual(DOC);
		expect(result.warnings.map((w) => w.code)).not.toContain('IPFS_UNRESOLVED');
	});

	it('sniffs JSON bodies without a content type the same way as a gateway body', async () => {
		const result = asIpfs(
			await parseAtom(`ipfs://${RAW_CID}`, {
				ipfsResolver: async () => ({ status: 'resolved', bytes: DOC_BYTES }),
			})
		);
		expect(result.structuredDocument?.source).toBe('resolved_ipfs');
	});

	it('treats a raw-block content type exactly as a gateway body would (no document)', async () => {
		// A 200 gateway body labelled application/vnd.ipld.raw is a generic file today, so
		// callers that hold a verified block should omit contentType to let the body be sniffed.
		const result = asIpfs(
			await parseAtom(`ipfs://${RAW_CID}`, {
				ipfsResolver: async () => ({
					status: 'resolved',
					bytes: DOC_BYTES,
					contentType: 'application/vnd.ipld.raw',
				}),
			})
		);
		expect(result.resolution).toEqual({ status: 'resolved' });
		expect(result.subtype).toBe('generic_file');
		expect(result.structuredDocument).toBeUndefined();
	});

	it('is not called when remoteFetch is false', async () => {
		let called = false;
		const result = asIpfs(
			await parseAtom(`ipfs://${RAW_CID}`, {
				remoteFetch: false,
				ipfsResolver: async () => {
					called = true;
					return { status: 'unresolved', reason: 'x' };
				},
			})
		);
		expect(called).toBe(false);
		expect(result.resolution).toBeUndefined();
	});

	it('is not called for non-IPFS atoms', async () => {
		let called = false;
		const result = await parseAtom('plain words', {
			ipfsResolver: async () => {
				called = true;
				return { status: 'unresolved', reason: 'x' };
			},
		});
		expect(called).toBe(false);
		expect(result.kind).toBe('plain_string');
	});
});

describe('unresolved outcomes (AC-2)', () => {
	const cases: Array<[string, IpfsResolver, string]> = [
		['unresolved', async () => ({ status: 'unresolved', reason: 'not_in_cache' }), 'not_in_cache'],
		[
			'a rejected promise',
			async () => {
				throw new Error('cache read failed');
			},
			'resolver_error',
		],
		[
			'a synchronous throw',
			(() => {
				throw new Error('sync failure');
			}) as unknown as IpfsResolver,
			'resolver_error',
		],
		[
			'more than maxBytes',
			async (_ref, ctx) => ({ status: 'resolved', bytes: new Uint8Array(ctx.maxBytes + 1) }),
			'oversized',
		],
		[
			'a malformed result',
			(async () => ({ status: 'resolved', bytes: 'nope' })) as unknown as IpfsResolver,
			'resolver_error',
		],
		[
			'a non-string content type',
			(async () => ({
				status: 'resolved',
				bytes: DOC_BYTES,
				contentType: 5,
			})) as unknown as IpfsResolver,
			'resolver_error',
		],
	];

	for (const [label, resolver, reason] of cases) {
		it(`settles ${label} as unresolved without rejecting`, async () => {
			const result = asIpfs(
				await parseAtom(`ipfs://${RAW_CID}`, { ipfsResolver: resolver, maxResponseBytes: 1_024 })
			);
			expect(result.structuredDocument).toBeUndefined();
			expect(result.resolution).toEqual({ status: 'unresolved', reason });
			expect(result.warnings.map((w) => w.code)).toContain('IPFS_UNRESOLVED');
		});
	}

	it('bounds the reason without leaving half of a surrogate pair', async () => {
		const reason = `${'a'.repeat(255)}\u{1F600}tail \udc00 end`;
		const result = asIpfs(
			await parseAtom(`ipfs://${RAW_CID}`, {
				ipfsResolver: async () => ({ status: 'unresolved', reason }),
			})
		);
		expect(result.resolution).toEqual({
			status: 'unresolved',
			reason: `${'a'.repeat(255)}�`,
		});
		const lone = await parseAtom(`ipfs://${RAW_CID}`, {
			ipfsResolver: async () => ({ status: 'unresolved', reason: 'cut \udc00 here' }),
		});
		expect(asIpfs(lone).resolution?.reason).toBe('cut � here');
	});

	it('keeps output identical to 0.1.0 when the option is unset', async () => {
		const result = asIpfs(await parseAtom(`ipfs://${RAW_CID}`));
		expect(result.resolution).toBeUndefined();
		expect('resolution' in result).toBe(false);
		expect(result.warnings.map((w) => w.code)).toEqual(['REMOTE_FETCH_SKIPPED_NO_IPFS_GATEWAY']);
	});
});

describe('resolver deadline (AC-2)', () => {
	type Held = {
		ctx: IpfsResolverContext;
		resolve: (value: IpfsResolverResult) => void;
		reject: (error: unknown) => void;
	};

	function holdingResolver(): { resolver: IpfsResolver; held: () => Held } {
		let held: Held | undefined;
		return {
			// Never reads ctx.signal, so it ignores cancellation.
			resolver: (_ref, ctx) =>
				new Promise<IpfsResolverResult>((resolve, reject) => {
					held = { ctx, resolve, reject };
				}),
			held: () => {
				if (!held) throw new Error('resolver was not called');
				return held;
			},
		};
	}

	async function runDeadline(
		timeoutMs: number | undefined,
		settleLate: 'resolve' | 'reject'
	): Promise<void> {
		jest.useFakeTimers();
		const { resolver, held } = holdingResolver();
		let settled: IpfsParseResult | undefined;
		void parseAtom(`ipfs://${RAW_CID}`, {
			ipfsResolver: resolver,
			...(timeoutMs !== undefined ? { ipfsRequestTimeoutMs: timeoutMs } : {}),
		}).then((value) => {
			settled = value as IpfsParseResult;
		});
		const deadline = timeoutMs ?? 8_000;

		await flushMicrotasks();
		jest.advanceTimersByTime(deadline - 1);
		await flushMicrotasks();
		expect(settled).toBeUndefined();
		expect(held().ctx.signal.aborted).toBe(false);

		jest.advanceTimersByTime(1);
		await flushMicrotasks();
		expect(settled).toBeDefined();
		const result = settled as IpfsParseResult;
		expect(result.resolution).toEqual({ status: 'unresolved', reason: 'resolver_error' });
		expect(result.structuredDocument).toBeUndefined();
		expect(result.warnings.map((w) => w.code)).toContain('IPFS_UNRESOLVED');
		expect(held().ctx.signal.aborted).toBe(true);

		const snapshot = structuredClone(result);
		if (settleLate === 'resolve') {
			held().resolve({ status: 'resolved', bytes: DOC_BYTES });
		} else {
			held().reject(new Error('late failure'));
		}
		await flushMicrotasks();
		expect(result).toEqual(snapshot);
		expect(result.structuredDocument).toBeUndefined();
	}

	it('settles at 1,000 ms, aborts the signal, and ignores a late document', async () => {
		await runDeadline(1_000, 'resolve');
	});

	it('settles at 1,000 ms and absorbs a late rejection', async () => {
		await runDeadline(1_000, 'reject');
	});

	it('uses the 8,000 ms default when ipfsRequestTimeoutMs is unset', async () => {
		await runDeadline(undefined, 'resolve');
	});
});

describe('decodeIpfsCid (AC-3)', () => {
	const QM = 'QmScJ38M41yi7sUFF3C68NAaMhsWGCWMUAVb7LbXZEQ9N7';
	const BAFY = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';

	it('decodes raw, dag-pb v0 and dag-pb v1 CIDs with parseAtom-compatible canonical forms', async () => {
		for (const [cid, codec, version] of [
			[RAW_CID, 0x55, 1],
			[QM, 0x70, 0],
			[BAFY, 0x70, 1],
		] as const) {
			const decoded = decodeIpfsCid(cid);
			expect(decoded?.codec).toBe(codec);
			expect(decoded?.version).toBe(version);
			expect(decoded?.hashCode).toBe(0x12);
			expect(decoded?.digest.byteLength).toBe(32);
			const parsed = asIpfs(await parseAtom(`ipfs://${cid}`, { remoteFetch: false }));
			expect(decoded?.canonical).toBe(parsed.cid);
		}
	});

	it('returns the CID digest that a raw block hashes to', async () => {
		const decoded = decodeIpfsCid(RAW_CID);
		const digest = (await sha256.digest(DOC_BYTES)).digest;
		expect(Buffer.from(decoded?.digest ?? []).equals(Buffer.from(digest))).toBe(true);
	});

	it('returns undefined for malformed strings', () => {
		for (const bad of ['', 'not-a-cid', 'test-subject-1769823629279', 'ipfs://' + RAW_CID]) {
			expect(decodeIpfsCid(bad)).toBeUndefined();
		}
	});
});
