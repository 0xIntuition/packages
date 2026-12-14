import { detectLocal } from './detect.js';
import { analyzeResolvedBody, inspectRemote } from './remote.js';
import {
	DEFAULT_FETCH_POLICY,
	DEFAULT_MAX_INPUT_BYTES,
	type IpfsParseResult,
	type IpfsResolution,
	type IpfsResolver,
	type IpfsResolverResult,
	ParseError,
	type ParseOptions,
	type ParseResult,
	type ResolvedFetchPolicy,
} from './types.js';

const ASCII_EDGE_WHITESPACE = /^[\t-\r ]+|[\t-\r ]+$/g;
const MAX_RESOLVER_REASON_LENGTH = 256;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

export async function parseAtom(input: string, options?: ParseOptions): Promise<ParseResult> {
	const maxInputBytes = options?.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES;
	const normalizedInput = input.replace(ASCII_EDGE_WHITESPACE, '');

	if (normalizedInput.length === 0) {
		throw new ParseError('EMPTY_INPUT', 'input must not be empty');
	}

	const inputBytes = new TextEncoder().encode(input).byteLength;
	if (inputBytes > maxInputBytes) {
		throw new ParseError(
			'INPUT_TOO_LARGE',
			`input exceeds the configured size limit (${inputBytes} > ${maxInputBytes})`
		);
	}

	const ipfsGatewayBaseUrl = options?.ipfsGatewayBaseUrl;
	const result = detectLocal(input, normalizedInput, ipfsGatewayBaseUrl);
	if (result.kind === 'iid') {
		return result;
	}

	const remoteFetch = options?.remoteFetch !== false;

	if (remoteFetch) {
		const policy = resolveFetchPolicy(options ?? {});
		if (result.kind === 'ipfs' && options?.ipfsResolver) {
			await applyIpfsResolver(result, options.ipfsResolver, policy);
			return result;
		}
		const remoteResult = await inspectRemote(result, policy);
		if (remoteResult) {
			if (result.kind === 'url' || result.kind === 'ipfs') {
				result.remote = remoteResult.inspection;
				result.subtype = remoteResult.inspection.subtype;
				result.structuredDocument = remoteResult.structuredDocument;
			}
			result.warnings.push(...remoteResult.warnings);
		}
	}

	return result;
}

/**
 * Calls the caller's resolver exactly once, bounded by `ipfsRequestTimeoutMs` from
 * the moment it is called. Never rejects: thrown errors, rejections, the deadline and
 * oversized bodies all settle as unresolved. A result arriving after the deadline is
 * ignored.
 */
async function applyIpfsResolver(
	result: IpfsParseResult,
	resolver: IpfsResolver,
	policy: ResolvedFetchPolicy
): Promise<void> {
	const controller = new AbortController();
	const maxBytes = policy.maxResponseBytes;
	let timeoutId: ReturnType<typeof setTimeout> | undefined;

	const deadline = new Promise<'deadline'>((resolve) => {
		timeoutId = setTimeout(() => resolve('deadline'), policy.ipfsRequestTimeoutMs);
	});
	let call: Promise<IpfsResolverResult | 'error'>;
	try {
		call = Promise.resolve(
			resolver({ cid: result.cid, path: result.path }, { signal: controller.signal, maxBytes })
		).catch(() => 'error' as const);
	} catch {
		call = Promise.resolve('error' as const);
	}

	const settled = await Promise.race([call, deadline]);
	clearTimeout(timeoutId);
	if (settled === 'deadline') {
		controller.abort();
		return markUnresolved(result, { status: 'unresolved', reason: 'resolver_error' });
	}
	if (settled === 'error' || !isResolverResult(settled)) {
		return markUnresolved(result, { status: 'unresolved', reason: 'resolver_error' });
	}
	if (settled.status === 'unresolved') {
		return markUnresolved(result, {
			status: 'unresolved',
			reason: boundedReason(settled.reason),
		});
	}
	if (settled.bytes.byteLength > maxBytes) {
		return markUnresolved(result, { status: 'unresolved', reason: 'oversized' });
	}

	const analysis = analyzeResolvedBody(
		settled.bytes,
		settled.contentType,
		policy.inspectBytes,
		'resolved_ipfs'
	);
	result.subtype = analysis.subtype;
	result.structuredDocument = analysis.structuredDocument;
	result.resolution = { status: 'resolved' };
}

function markUnresolved(result: IpfsParseResult, resolution: IpfsResolution): void {
	result.structuredDocument = undefined;
	result.resolution = resolution;
	result.warnings.push({
		code: 'IPFS_UNRESOLVED',
		message: 'the IPFS resolver did not supply a document for this atom',
	});
}

function isResolverResult(value: unknown): value is IpfsResolverResult {
	if (!value || typeof value !== 'object') return false;
	const candidate = value as { status?: unknown; bytes?: unknown; contentType?: unknown };
	if (candidate.status === 'unresolved') return true;
	return (
		candidate.status === 'resolved' &&
		candidate.bytes instanceof Uint8Array &&
		(candidate.contentType === undefined || typeof candidate.contentType === 'string')
	);
}

function boundedReason(reason: unknown): string {
	const text = typeof reason === 'string' && reason.length > 0 ? reason : 'resolver_error';
	// Unpaired surrogates (including one left by the cut) become U+FFFD, so the
	// reason is always well-formed text that JSON stores such as Postgres jsonb accept.
	return text.slice(0, MAX_RESOLVER_REASON_LENGTH).replace(LONE_SURROGATE, '�');
}

function resolveFetchPolicy(options: ParseOptions): ResolvedFetchPolicy {
	return {
		allowHttp: options.allowHttp ?? DEFAULT_FETCH_POLICY.allowHttp,
		allowPrivateNetworks: options.allowPrivateNetworks ?? DEFAULT_FETCH_POLICY.allowPrivateNetworks,
		maxRedirects: options.maxRedirects ?? DEFAULT_FETCH_POLICY.maxRedirects,
		connectTimeoutMs: options.connectTimeoutMs ?? DEFAULT_FETCH_POLICY.connectTimeoutMs,
		requestTimeoutMs: options.requestTimeoutMs ?? DEFAULT_FETCH_POLICY.requestTimeoutMs,
		ipfsRequestTimeoutMs: options.ipfsRequestTimeoutMs ?? DEFAULT_FETCH_POLICY.ipfsRequestTimeoutMs,
		maxResponseBytes: options.maxResponseBytes ?? DEFAULT_FETCH_POLICY.maxResponseBytes,
		inspectBytes: options.inspectBytes ?? DEFAULT_FETCH_POLICY.inspectBytes,
	};
}
