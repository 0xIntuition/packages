import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { type RefinedSchemaType, refineSchemaTypeFromUrl } from '../src/index';
import { REFINED_SCHEMA_TYPES } from '../src/plugins/legacy-vocabulary/refine-schema-type';

// One or more URLs per row of the spec table "URL patterns for
// `refineSchemaTypeFromUrl`", with and without `www.`.
const PATTERN_TABLE_ROWS: ReadonlyArray<readonly [RefinedSchemaType, string[]]> = [
	[
		'SocialMediaAccount',
		[
			'https://x.com/VitalikButerin',
			'https://www.x.com/VitalikButerin/',
			'https://twitter.com/VitalikButerin',
			'http://www.twitter.com/VitalikButerin?lang=en',
			'https://instagram.com/instagram',
			'https://www.instagram.com/instagram/',
			'https://tiktok.com/@scout2015',
			'https://www.tiktok.com/@scout2015',
			'https://github.com/vbuterin',
			'https://www.github.com/vbuterin',
		],
	],
	[
		'SoftwareSourceCode',
		[
			'https://github.com/ethereum/go-ethereum',
			'https://www.github.com/ethereum/go-ethereum/',
			'https://npmjs.com/package/react',
			'https://www.npmjs.com/package/@types/node',
		],
	],
	[
		'MusicRecording',
		[
			'https://open.spotify.com/track/0ojU4I7FDbtkvh4lnkPI1C',
			'https://open.spotify.com/track/0ojU4I7FDbtkvh4lnkPI1C?si=21240713411d486b',
		],
	],
	['MusicAlbum', ['https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy']],
	['MusicGroup', ['https://open.spotify.com/artist/0OdUWJ0sBjDrqHygGUXeCF']],
	['PodcastSeries', ['https://open.spotify.com/show/4rOoJ6Egrf8K2IrywzwOMk']],
	[
		'Movie',
		['https://themoviedb.org/movie/27205', 'https://www.themoviedb.org/movie/27205-inception'],
	],
	[
		'TVSeries',
		['https://www.themoviedb.org/tv/1396', 'https://themoviedb.org/tv/1396-breaking-bad'],
	],
	[
		'Book',
		[
			'https://www.goodreads.com/book/show/2767052-the-hunger-games',
			'https://goodreads.com/book/show/2767052',
			'https://openlibrary.org/works/OL45883W',
			'https://www.openlibrary.org/works/OL45883W',
		],
	],
];

const UNMATCHED_URLS = [
	// Reserved paths the platform profiles already reject.
	'https://x.com/home',
	'https://twitter.com/i',
	'https://x.com/search',
	'https://instagram.com/explore',
	'https://github.com/settings',
	'https://github.com/orgs/ethereum',
	'https://github.com/marketplace',
	// Paths outside the table's shapes.
	'https://x.com/VitalikButerin/status/1',
	'https://instagram.com/p/C1abcdef',
	'https://tiktok.com/scout2015',
	'https://tiktok.com/@',
	'https://tiktok.com/@scout2015/video/1',
	'https://github.com/ethereum/go-ethereum/issues/1',
	'https://github.com/ethereum/go-ethereum/blob/master/README.md',
	'https://www.npmjs.com/search?q=react',
	'https://www.npmjs.com/package/react/v/18.0.0',
	'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
	'https://open.spotify.com/episode/512ojhOuo1ktJprKbVcKyQ',
	'https://open.spotify.com/intl-de/track/0ojU4I7FDbtkvh4lnkPI1C',
	'https://open.spotify.com/track',
	'https://www.themoviedb.org/person/287',
	'https://www.themoviedb.org/movie/inception',
	'https://www.goodreads.com/author/show/153394',
	'https://www.goodreads.com/en/book/show/2767052',
	'https://openlibrary.org/books/OL7353617M',
	'https://openlibrary.org/works/not-an-olid',
	// Hosts outside the table.
	'https://mobile.twitter.com/VitalikButerin',
	'https://gist.github.com/vbuterin',
	'https://spotify.com/track/0ojU4I7FDbtkvh4lnkPI1C',
	'https://example.com/VitalikButerin',
	'https://schema.org/Thing',
	'https://schema.org/keywords',
	// Not an http(s) URL.
	'ftp://github.com/vbuterin',
	'github.com/vbuterin',
	'not a url',
	'',
];

let requests = 0;
const originalFetch = globalThis.fetch;

beforeEach(() => {
	requests = 0;
	globalThis.fetch = (async () => {
		requests += 1;
		throw new Error('refineSchemaTypeFromUrl must not make requests');
	}) as unknown as typeof fetch;
});

afterEach(() => {
	globalThis.fetch = originalFetch;
});

describe('refineSchemaTypeFromUrl (AC-6 supporting check)', () => {
	it('returns each pattern table row its type', () => {
		for (const [schemaType, urls] of PATTERN_TABLE_ROWS) {
			for (const url of urls) {
				expect({ url, type: refineSchemaTypeFromUrl(url) }).toEqual({ url, type: schemaType });
			}
		}
		expect(requests).toBe(0);
	});

	it('covers every listed type and only the listed types', () => {
		expect(new Set(PATTERN_TABLE_ROWS.map(([schemaType]) => schemaType))).toEqual(
			new Set(REFINED_SCHEMA_TYPES)
		);
		expect(REFINED_SCHEMA_TYPES).toHaveLength(9);
	});

	it('returns undefined for URLs that match no row', () => {
		for (const url of UNMATCHED_URLS) {
			expect({ url, type: refineSchemaTypeFromUrl(url) }).toEqual({ url, type: undefined });
		}
		expect(requests).toBe(0);
	});

	it('returns undefined instead of throwing for malformed npm percent-escapes', () => {
		for (const url of [
			'https://www.npmjs.com/package/%',
			'https://www.npmjs.com/package/%E0%A4%A',
			'https://npmjs.com/package/@types/%',
			'https://www.npmjs.com/package/@%E0%A4%A/node',
		]) {
			expect({ url, type: refineSchemaTypeFromUrl(url) }).toEqual({ url, type: undefined });
		}
		expect(refineSchemaTypeFromUrl('https://www.npmjs.com/package/lodash')).toBe(
			'SoftwareSourceCode'
		);
		expect(requests).toBe(0);
	});

	it('never throws on malformed percent-escapes for any listed host', () => {
		for (const url of [
			'https://x.com/%',
			'https://instagram.com/%E0%A4%A',
			'https://www.tiktok.com/@%',
			'https://github.com/%E0%A4%A',
			'https://github.com/ethereum/%',
			'https://open.spotify.com/track/%',
			'https://www.themoviedb.org/movie/%',
			'https://www.goodreads.com/book/show/%E0%A4%A',
			'https://openlibrary.org/works/%E0%A4%A',
		]) {
			expect(() => refineSchemaTypeFromUrl(url)).not.toThrow();
		}
		expect(requests).toBe(0);
	});

	it('returns only undefined or one of the nine types, synchronously and without a request', () => {
		const allowed = new Set<string | undefined>([...REFINED_SCHEMA_TYPES, undefined]);
		for (const url of [...PATTERN_TABLE_ROWS.flatMap(([, urls]) => urls), ...UNMATCHED_URLS]) {
			const result = refineSchemaTypeFromUrl(url);
			expect(result as unknown).not.toBeInstanceOf(Promise);
			expect(allowed.has(result)).toBe(true);
			expect(['WebSite', 'WebPage', 'Thing']).not.toContain(result as string);
		}
		expect(requests).toBe(0);
	});
});
