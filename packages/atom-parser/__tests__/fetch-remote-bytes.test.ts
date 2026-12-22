import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { CID } from 'multiformats/cid';
import { sha256 } from 'multiformats/hashes/sha2';
import { type FetchRemoteBytesResult, fetchRemoteBytes } from '../src/remote.ts';
import { DEFAULT_FETCH_POLICY, type ResolvedFetchPolicy } from '../src/types.ts';

const SENTINEL = 'sentinel-Zq8w-gateway-key-4471';
const POLICY: ResolvedFetchPolicy = {
	...DEFAULT_FETCH_POLICY,
	maxRedirects: 0,
	maxResponseBytes: 64,
};
const publicDns = async () => [{ address: '8.8.8.8', family: 4 }];

type Recorded = { url: string; headers: Record<string, string> };

function recordingFetcher(respond: (url: URL, init: RequestInit) => Promise<Response> | Response) {
	const requests: Recorded[] = [];
	const fetcher = async (input: string, init?: RequestInit) => {
		requests.push({ url: input, headers: Object.fromEntries(new Headers(init?.headers)) });
		return await respond(new URL(input), init ?? {});
	};
	return { requests, fetcher };
}

function streamOf(size: number): ReadableStream<Uint8Array> {
	return new ReadableStream({
		start(controller) {
			for (let sent = 0; sent < size; sent += 16) {
				controller.enqueue(new Uint8Array(Math.min(16, size - sent)));
			}
			controller.close();
		},
	});
}

function diagnostics(result: FetchRemoteBytesResult): string {
	return JSON.stringify({
		outcome: result.outcome,
		statusCode: result.statusCode,
		reason: result.reason,
	});
}

let consoleSpies: ReturnType<typeof spyOn>[] = [];
beforeEach(() => {
	consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
		spyOn(console, level).mockImplementation(() => undefined)
	);
});
afterEach(() => {
	for (const spy of consoleSpies) {
		for (const call of spy.mock.calls) expect(JSON.stringify(call)).not.toContain(SENTINEL);
		spy.mockRestore();
	}
});

describe('fetchRemoteBytes policy and outcomes (AC-4)', () => {
	it('denies a host that resolves to a private address without sending a request', async () => {
		const { requests, fetcher } = recordingFetcher(() => new Response('x'));
		const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
			fetcher,
			resolve: async () => [{ address: '10.0.0.5', family: 4 }],
		});
		expect(result.outcome).toBe('denied');
		expect(result.bytes).toBeUndefined();
		expect(requests).toHaveLength(0);
	});

	it('returns status and Retry-After for a 429', async () => {
		const { fetcher } = recordingFetcher(
			() => new Response('slow down', { status: 429, headers: { 'retry-after': '120' } })
		);
		const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
			fetcher,
			resolve: publicDns,
		});
		expect(result.statusCode).toBe(429);
		expect(result.headers.retryAfter).toBe('120');
	});

	for (const [label, declare] of [
		['declared by Content-Length', true],
		['found while reading', false],
	] as const) {
		it(`keeps status and Retry-After on an oversized 429 body (${label})`, async () => {
			const { fetcher } = recordingFetcher(
				() =>
					new Response(streamOf(200), {
						status: 429,
						headers: { 'retry-after': '120', ...(declare ? { 'content-length': '200' } : {}) },
					})
			);
			const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
				fetcher,
				resolve: publicDns,
			});
			expect(result.outcome).toBe('oversized');
			expect(result.statusCode).toBe(429);
			expect(result.headers.retryAfter).toBe('120');
			expect(result.bytes).toBeUndefined();
		});

		it(`keeps the status of an oversized 503 body (${label})`, async () => {
			const { fetcher } = recordingFetcher(
				() =>
					new Response(streamOf(200), {
						status: 503,
						headers: declare ? { 'content-length': '200' } : {},
					})
			);
			const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
				fetcher,
				resolve: publicDns,
			});
			expect(result.outcome).toBe('oversized');
			expect(result.statusCode).toBe(503);
			expect(result.bytes).toBeUndefined();
		});

		it(`marks an oversized 200 body (${label})`, async () => {
			const { fetcher } = recordingFetcher(
				() => new Response(streamOf(65), { headers: declare ? { 'content-length': '65' } : {} })
			);
			const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
				fetcher,
				resolve: publicDns,
			});
			expect(result.outcome).toBe('oversized');
			expect(result.statusCode).toBe(200);
			expect(result.bytes).toBeUndefined();
		});
	}

	it('does not follow a 301 with zero redirects; the target receives no request', async () => {
		const { requests, fetcher } = recordingFetcher(
			() => new Response(null, { status: 301, headers: { location: 'https://elsewhere.example/' } })
		);
		const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
			fetcher,
			resolve: publicDns,
		});
		expect(result.outcome).toBe('redirect_limit_exceeded');
		expect(result.statusCode).toBe(301);
		expect(result.bytes).toBeUndefined();
		expect(requests.map((r) => r.url)).toEqual(['https://gateway.example/ipfs/x']);
	});

	it('resolves with reason aborted when the caller signal aborts while pending', async () => {
		const controller = new AbortController();
		const { fetcher } = recordingFetcher(
			(_url, init) =>
				new Promise<Response>((_resolve, reject) => {
					init.signal?.addEventListener('abort', () =>
						reject(new DOMException('Aborted', 'AbortError'))
					);
				})
		);
		const pending = fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
			fetcher,
			resolve: publicDns,
			signal: controller.signal,
		});
		await Promise.resolve();
		controller.abort();
		const result = await pending;
		expect(result.reason).toBe('aborted');
		expect(result.bytes).toBeUndefined();
	});

	it('observes a rejected transport even when it aborts the caller before returning', async () => {
		const controller = new AbortController();
		const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
			resolve: publicDns,
			signal: controller.signal,
			fetcher: async () => {
				controller.abort();
				throw new Error('transport interrupted');
			},
		});
		await Bun.sleep(0);
		expect(result).toMatchObject({ outcome: 'error', reason: 'aborted' });
	});

	it('returns aborted without a request when the signal is already aborted', async () => {
		const { requests, fetcher } = recordingFetcher(() => new Response('x'));
		const controller = new AbortController();
		controller.abort();
		const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
			fetcher,
			resolve: publicDns,
			signal: controller.signal,
		});
		expect(result.reason).toBe('aborted');
		expect(requests).toHaveLength(0);
	});

	it('never throws on a transport failure', async () => {
		const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
			fetcher: async () => {
				throw new Error('socket hang up');
			},
			resolve: publicDns,
		});
		expect(result.outcome).toBe('error');
		expect(result.reason).toBe('socket hang up');
	});
});

describe('fetchRemoteBytes request headers (AC-4)', () => {
	const headers = { 'x-test-key': SENTINEL };

	it('sends the header on the request to url only, never on a redirect hop', async () => {
		const { requests, fetcher } = recordingFetcher((url) =>
			url.hostname === 'gateway.example'
				? new Response(null, { status: 302, headers: { location: 'https://other.example/x' } })
				: new Response('ok')
		);
		const result = await fetchRemoteBytes(
			'https://gateway.example/ipfs/x',
			{ ...POLICY, maxRedirects: 1 },
			{ fetcher, resolve: publicDns, headers }
		);
		expect(result.outcome).toBe('success');
		expect(requests[0]?.headers['x-test-key']).toBe(SENTINEL);
		expect(requests[1]?.url).toBe('https://other.example/x');
		expect(requests[1]?.headers['x-test-key']).toBeUndefined();
	});

	const responders: Array<[string, () => Response | Promise<Response>]> = [
		['a 200', () => new Response('fine')],
		['a 401', () => new Response('denied', { status: 401 })],
		[
			'an unfollowed 301',
			() => new Response(null, { status: 301, headers: { location: 'https://x.example/' } }),
		],
		[
			'a network failure that echoes the header',
			() => {
				throw new Error(`connect ECONNRESET while sending x-test-key=${SENTINEL}`);
			},
		],
	];
	for (const [label, respond] of responders) {
		it(`keeps the header out of diagnostics for ${label}`, async () => {
			const { requests, fetcher } = recordingFetcher(respond);
			const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
				fetcher,
				resolve: publicDns,
				headers,
			});
			expect(requests[0]?.headers['x-test-key']).toBe(SENTINEL);
			expect(requests).toHaveLength(1);
			expect(diagnostics(result)).not.toContain(SENTINEL);
		});
	}

	it('redacts a secret fully when a shorter header value is a substring of it', async () => {
		const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
			fetcher: async () => {
				throw new Error(`failed sending ${SENTINEL}`);
			},
			resolve: publicDns,
			headers: { 'x-short': SENTINEL.slice(0, 8), 'x-test-key': SENTINEL },
		});
		expect(result.reason).toBe('failed sending [redacted]');
	});

	it('redacts the credential of an auth-scheme value on its own', async () => {
		const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
			fetcher: async () => {
				throw new Error(`token ${SENTINEL} rejected`);
			},
			resolve: publicDns,
			headers: { authorization: `Bearer ${SENTINEL}` },
		});
		expect(result.reason).toBe('token [redacted] rejected');
	});

	// `Headers` strips leading and trailing HTTP whitespace, so a transport that
	// echoes what it sent reports a form that differs from the value passed in.
	const whitespaceVariants: ReadonlyArray<readonly [string, Record<string, string>]> = [
		['a trailing space', { 'x-test-key': `${SENTINEL} ` }],
		['a leading tab and trailing newline', { 'x-test-key': `\t${SENTINEL}\n` }],
		['an auth scheme with trailing spaces', { authorization: `Bearer ${SENTINEL}  ` }],
		['an auth scheme with leading whitespace', { authorization: ` \tBearer ${SENTINEL}` }],
	];
	for (const [label, headers] of whitespaceVariants) {
		it(`redacts the normalized header value for ${label}`, async () => {
			const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
				fetcher: async (_input, init) => {
					const sent = Object.values(Object.fromEntries(new Headers(init?.headers)));
					throw new Error(`rejected [${sent.join('|')}] key=${SENTINEL}`);
				},
				resolve: publicDns,
				headers,
			});
			expect(result.outcome).toBe('error');
			expect(diagnostics(result)).not.toContain(SENTINEL);
		});
	}

	it('returns an error without a request for a non-string header value', async () => {
		const { requests, fetcher } = recordingFetcher(() => new Response('ok'));
		const result = await fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
			fetcher,
			resolve: publicDns,
			headers: { 'x-test-key': SENTINEL, 'x-missing': undefined } as unknown as Record<
				string,
				string
			>,
		});
		expect(result.outcome).toBe('error');
		expect(result.reason).toBe('invalid header value');
		expect(requests).toHaveLength(0);
	});

	it('keeps the header out of diagnostics on abort', async () => {
		const controller = new AbortController();
		const { fetcher } = recordingFetcher(
			(_url, init) =>
				new Promise<Response>((_resolve, reject) => {
					init.signal?.addEventListener('abort', () => reject(new Error(`aborted ${SENTINEL}`)));
				})
		);
		const pending = fetchRemoteBytes('https://gateway.example/ipfs/x', POLICY, {
			fetcher,
			resolve: publicDns,
			headers,
			signal: controller.signal,
		});
		await Promise.resolve();
		controller.abort();
		const result = await pending;
		expect(result.reason).toBe('aborted');
		expect(diagnostics(result)).not.toContain(SENTINEL);
	});

	it('returns a raw block byte for byte so it still hashes to its CID', async () => {
		const block = new TextEncoder().encode('{"@context":"https://schema.org","@type":"Thing"}');
		const cid = CID.create(1, 0x55, await sha256.digest(block));
		const { requests, fetcher } = recordingFetcher(
			() => new Response(block, { headers: { 'content-type': 'application/vnd.ipld.raw' } })
		);
		const result = await fetchRemoteBytes(
			`https://gateway.example/ipfs/${cid}?format=raw`,
			{ ...POLICY, maxResponseBytes: 1_024 },
			{ fetcher, resolve: publicDns, headers: { ...headers, Accept: 'application/vnd.ipld.raw' } }
		);
		expect(requests[0]?.headers.accept).toBe('application/vnd.ipld.raw');
		expect(result.outcome).toBe('success');
		expect(result.headers.contentType).toBe('application/vnd.ipld.raw');
		expect(Buffer.from(result.bytes ?? []).equals(Buffer.from(block))).toBe(true);
		const digest = (await sha256.digest(result.bytes ?? new Uint8Array())).digest;
		expect(Buffer.from(digest).equals(Buffer.from(cid.multihash.digest))).toBe(true);
	});

	it('returns echoed response values as received while diagnostics stay clean', async () => {
		const echoes: Array<[() => Response, (r: FetchRemoteBytesResult) => void]> = [
			[
				() => new Response('x', { headers: { 'content-type': SENTINEL } }),
				(r) => expect(r.headers.contentType).toBe(SENTINEL),
			],
			[
				() => new Response('x', { status: 429, headers: { 'retry-after': SENTINEL } }),
				(r) => expect(r.headers.retryAfter).toBe(SENTINEL),
			],
			[
				() => new Response(`bad key ${SENTINEL}`, { status: 401 }),
				(r) => expect(new TextDecoder().decode(r.bytes)).toContain(SENTINEL),
			],
		];
		for (const [respond, check] of echoes) {
			const { fetcher } = recordingFetcher(respond);
			const result = await fetchRemoteBytes(
				'https://gateway.example/ipfs/x',
				{ ...POLICY, maxResponseBytes: 1_024 },
				{ fetcher, resolve: publicDns, headers }
			);
			check(result);
			expect(diagnostics(result)).not.toContain(SENTINEL);
		}
	});
});
