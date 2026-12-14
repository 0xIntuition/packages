import type { ClassificationRequest } from '../../types';
import { githubProfile } from '../github';
import { parseGoodreadsBookUrl } from '../goodreads/url';
import { instagramProfile } from '../instagram';
import { npmProfile } from '../npm';
import { openLibraryProfile } from '../openlibrary';
import type { PlatformV0Profile } from '../shared/platform';
import { spotifyProfile } from '../spotify';
import { tiktokProfile } from '../tiktok';
import { tmdbProfile } from '../tmdb';
import { xProfile } from '../x';

export const REFINED_SCHEMA_TYPES = [
	'SocialMediaAccount',
	'SoftwareSourceCode',
	'MusicRecording',
	'MusicAlbum',
	'MusicGroup',
	'Movie',
	'TVSeries',
	'Book',
	'PodcastSeries',
] as const;

export type RefinedSchemaType = (typeof REFINED_SCHEMA_TYPES)[number];

const SPOTIFY_RESOURCE_TYPES: Readonly<Record<string, RefinedSchemaType>> = {
	track: 'MusicRecording',
	album: 'MusicAlbum',
	artist: 'MusicGroup',
	show: 'PodcastSeries',
};

const TMDB_MEDIA_TYPES: Readonly<Record<string, RefinedSchemaType>> = {
	movie: 'Movie',
	tv: 'TVSeries',
};

/**
 * Maps a URL to a schema type from its host and path alone, without a request.
 * Only the URL pattern table of the legacy-schema.org specification is
 * recognised; every other URL returns `undefined`. Reserved paths (for example
 * `github.com/settings` or `x.com/home`) are rejected by delegating to the
 * same platform profile classifiers the engine runs, so the rules cannot drift.
 * Never throws: a URL a profile classifier cannot decode returns `undefined`.
 */
export function refineSchemaTypeFromUrl(url: string): RefinedSchemaType | undefined {
	const parsed = tryParseHttpUrl(url);
	if (!parsed) {
		return undefined;
	}

	const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
	const segments = parsed.pathname.split('/').filter(Boolean);
	// Query and fragment are not part of any pattern; the profile classifiers
	// see the bare host and path only.
	const normalized = `https://${host}${parsed.pathname}`;

	switch (host) {
		case 'x.com':
		case 'twitter.com':
			return segments.length === 1 && profileSubtype(xProfile, normalized) === 'profile'
				? 'SocialMediaAccount'
				: undefined;
		case 'instagram.com':
			return segments.length === 1 && profileSubtype(instagramProfile, normalized) === 'profile'
				? 'SocialMediaAccount'
				: undefined;
		case 'tiktok.com':
			return segments.length === 1 &&
				/^@[^@]+$/.test(segments[0] ?? '') &&
				profileSubtype(tiktokProfile, normalized) === 'profile'
				? 'SocialMediaAccount'
				: undefined;
		case 'github.com':
			return refineGitHub(segments, normalized);
		case 'npmjs.com':
			return segments[0] === 'package' &&
				profileSubtype(npmProfile, normalized) === 'package' &&
				isNpmPackagePath(segments)
				? 'SoftwareSourceCode'
				: undefined;
		case 'open.spotify.com':
			return refineSpotify(segments, normalized);
		case 'themoviedb.org':
			return refineTmdb(segments, normalized);
		case 'goodreads.com':
			return segments.length === 3 &&
				segments[0] === 'book' &&
				segments[1] === 'show' &&
				parseGoodreadsBookUrl(normalized)
				? 'Book'
				: undefined;
		case 'openlibrary.org':
			return segments.length === 2 &&
				segments[0] === 'works' &&
				profileSubtype(openLibraryProfile, normalized) === 'work'
				? 'Book'
				: undefined;
		default:
			return undefined;
	}
}

function refineGitHub(segments: string[], normalized: string): RefinedSchemaType | undefined {
	if (segments.length === 1) {
		return profileSubtype(githubProfile, normalized) === 'profile'
			? 'SocialMediaAccount'
			: undefined;
	}

	if (segments.length === 2) {
		return profileSubtype(githubProfile, normalized) === 'repo' ? 'SoftwareSourceCode' : undefined;
	}

	return undefined;
}

function refineSpotify(segments: string[], normalized: string): RefinedSchemaType | undefined {
	const resourceType = segments[0];
	if (
		segments.length !== 2 ||
		!resourceType ||
		!Object.hasOwn(SPOTIFY_RESOURCE_TYPES, resourceType)
	) {
		return undefined;
	}

	return profileSubtype(spotifyProfile, normalized) === resourceType
		? SPOTIFY_RESOURCE_TYPES[resourceType]
		: undefined;
}

function refineTmdb(segments: string[], normalized: string): RefinedSchemaType | undefined {
	const mediaType = segments[0];
	if (segments.length !== 2 || !mediaType || !Object.hasOwn(TMDB_MEDIA_TYPES, mediaType)) {
		return undefined;
	}

	return profileSubtype(tmdbProfile, normalized) === mediaType
		? TMDB_MEDIA_TYPES[mediaType]
		: undefined;
}

// `/package/<name>` or `/package/@<scope>/<name>`, nothing after the name.
function isNpmPackagePath(segments: string[]): boolean {
	const first = segments[1];
	if (!first) {
		return false;
	}

	return first.startsWith('@') ? segments.length === 3 : segments.length === 2;
}

// The platform profile classifiers are pure URL parsers that ignore the
// request; a fixed probe request satisfies their signature.
function profileSubtype(profile: PlatformV0Profile, url: string): string | undefined {
	const request: ClassificationRequest = {
		input: url,
		mode: 'client-only',
		inputIntent: 'url-first',
	};
	let result: ReturnType<PlatformV0Profile['classifier']['classify']>;
	try {
		result = profile.classifier.classify(url, request);
	} catch {
		// A malformed percent-escape (for example `/package/%`) makes the
		// shared decoders throw; outside the engine nothing isolates that.
		return undefined;
	}
	if (!result || 'then' in result) {
		return undefined;
	}

	return result.subtype;
}

function tryParseHttpUrl(value: string): URL | undefined {
	try {
		const parsed = new URL(value.trim());
		return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : undefined;
	} catch {
		return undefined;
	}
}
