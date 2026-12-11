import { getScheme } from '@0xintuition/iid';

export type SchemaOrgTermMatch = {
	term: string;
	url: string;
};

export type Caip10AtomMatch = {
	namespace: string;
	canonical: string;
};

const CAIP10_PREFIX = 'caip10:';

// Anchored over the whole trimmed input, so credentials, a port, a query, a
// fragment, a trailing slash or any further path segment never match.
const SCHEMA_ORG_TERM_URL = /^https?:\/\/(?:www\.)?schema\.org\/([A-Za-z][A-Za-z0-9]*)$/i;

/**
 * Matches a schema.org vocabulary term URL such as `https://schema.org/keywords`.
 * Pure and synchronous: it never fetches the vocabulary page.
 */
export function matchSchemaOrgTerm(input: string): SchemaOrgTermMatch | undefined {
	const trimmed = input.trim();
	const term = SCHEMA_ORG_TERM_URL.exec(trimmed)?.[1];
	if (!term) {
		return undefined;
	}

	const parsed = tryParseUrl(trimmed);
	if (
		!parsed ||
		(parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
		(parsed.hostname !== 'schema.org' && parsed.hostname !== 'www.schema.org') ||
		parsed.username !== '' ||
		parsed.password !== '' ||
		parsed.port !== '' ||
		parsed.search !== '' ||
		parsed.hash !== '' ||
		parsed.pathname !== `/${term}`
	) {
		return undefined;
	}

	return { term, url: `https://schema.org/${term}` };
}

/**
 * Matches a `caip10:` atom and returns its canonical CAIP-10 value, as the
 * public `@0xintuition/iid` caip10 scheme canonicalizes it.
 */
export function matchCaip10Atom(input: string): Caip10AtomMatch | undefined {
	const trimmed = input.trim();
	if (!trimmed.startsWith(CAIP10_PREFIX)) {
		return undefined;
	}

	const remainder = trimmed.slice(CAIP10_PREFIX.length);
	let canonical: unknown;
	try {
		canonical = getScheme('caip10')?.canonicalize(remainder);
	} catch {
		return undefined;
	}

	if (typeof canonical !== 'string') {
		return undefined;
	}

	const namespace = canonical.split(':', 1)[0];
	if (!namespace) {
		return undefined;
	}

	return { namespace, canonical };
}

function tryParseUrl(value: string): URL | undefined {
	try {
		return new URL(value);
	} catch {
		return undefined;
	}
}
