import type { AtomClassificationPlugin, ResolverResult } from '../../plugins';
import { TYPE_PROFILES_PLUGIN_ID } from '../shared/constants';
import { matchCaip10Atom, matchSchemaOrgTerm } from './matchers';

export type { Caip10AtomMatch, SchemaOrgTermMatch } from './matchers';
export { matchCaip10Atom, matchSchemaOrgTerm } from './matchers';
export type { RefinedSchemaType } from './refine-schema-type';
export { refineSchemaTypeFromUrl } from './refine-schema-type';

const LEGACY_VOCABULARY_PLUGIN_ID = 'legacy-vocabulary';
const SCHEMA_ORG_TERM_SUBTYPE = 'schema-org-term';
const CAIP10_SUBTYPE = 'caip10';

/**
 * Types schema.org vocabulary term URLs (`DefinedTerm`) and `caip10:` atoms
 * (`EthereumAccount` for `eip155`, `Thing` otherwise) with no request.
 *
 * Its classifier reports confidence 1 for the inputs it matches, so it wins
 * over `default-url` (0.72), `plain-text` (0.64) and `etherscan` (0.99), and
 * returns `null` for everything else. It is not part of the default preset;
 * callers register it alongside the preset.
 */
export function createLegacyVocabularyPlugin(): AtomClassificationPlugin {
	return {
		manifest: {
			id: LEGACY_VOCABULARY_PLUGIN_ID,
			version: '0.1.0',
			engineRange: '^0.1.0',
			runtime: 'universal',
			capabilities: ['classify:legacy-vocabulary', 'resolve:legacy-vocabulary'],
			permissions: [],
			dependsOn: [TYPE_PROFILES_PLUGIN_ID],
			provides: ['legacy-vocabulary'],
			priority: 10,
		},
		classifiers: [
			{
				id: 'legacy-vocabulary-classifier',
				priority: 5,
				classify: (input) => {
					const term = matchSchemaOrgTerm(input);
					if (term) {
						return {
							type: 'url',
							domain: LEGACY_VOCABULARY_PLUGIN_ID,
							subtype: SCHEMA_ORG_TERM_SUBTYPE,
							confidence: 1,
							meta: { term: term.term, url: term.url },
						};
					}

					const caip10 = matchCaip10Atom(input);
					if (caip10) {
						return {
							type: 'identifier',
							domain: LEGACY_VOCABULARY_PLUGIN_ID,
							subtype: CAIP10_SUBTYPE,
							confidence: 1,
							meta: { namespace: caip10.namespace, canonical: caip10.canonical },
						};
					}

					return null;
				},
			},
		],
		resolvers: [
			{
				id: 'legacy-vocabulary-resolver',
				priority: 5,
				executionMode: 'deterministic',
				canResolve: (classification) => classification.domain === LEGACY_VOCABULARY_PLUGIN_ID,
				// Re-derived from the request input, never from classification meta,
				// so an injected client classification cannot choose the identity.
				resolve: ({ classification, request, now }) => {
					if (classification.subtype === SCHEMA_ORG_TERM_SUBTYPE) {
						return resolveSchemaOrgTerm(request.input, now);
					}

					if (classification.subtype === CAIP10_SUBTYPE) {
						return resolveCaip10Atom(request.input, now);
					}

					return null;
				},
			},
		],
	};
}

function resolveSchemaOrgTerm(input: string, now: string): ResolverResult | null {
	const match = matchSchemaOrgTerm(input);
	if (!match) {
		return null;
	}

	// `data.url` yields the same `int:url:` identifier the default URL resolver
	// produces for this input; the engine derives the identifier set from it.
	return {
		fallbackUsed: false,
		atoms: [
			{
				schemaType: 'DefinedTerm',
				category: 'thing',
				title: match.term,
				canonicalId: match.url,
				sameAs: [match.url],
				data: {
					'@context': 'https://schema.org/',
					'@type': 'DefinedTerm',
					name: match.term,
					url: match.url,
					sameAs: [match.url],
				},
				metadata: {
					pluginId: LEGACY_VOCABULARY_PLUGIN_ID,
					provider: LEGACY_VOCABULARY_PLUGIN_ID,
					fetchedAt: now,
				},
			},
		],
	};
}

function resolveCaip10Atom(input: string, now: string): ResolverResult | null {
	const match = matchCaip10Atom(input);
	if (!match) {
		return null;
	}

	const isEip155 = match.namespace === 'eip155';
	const schemaType = isEip155 ? 'EthereumAccount' : 'Thing';
	// CAIP-10 is `<namespace>:<reference>:<address>`; the EthereumAccount type
	// requires `address`, and its chain is the eip155 reference.
	const [, reference, address] = match.canonical.split(':');
	// No identifier hints, `sameAs` or URL: the atom carries only its canonical id.
	return {
		fallbackUsed: false,
		atoms: [
			{
				schemaType,
				category: 'thing',
				title: match.canonical,
				canonicalId: match.canonical,
				data: {
					'@context': 'https://schema.org/',
					'@type': schemaType,
					name: match.canonical,
					...(isEip155 && reference && address ? { address, chainId: reference } : {}),
				},
				metadata: {
					pluginId: LEGACY_VOCABULARY_PLUGIN_ID,
					provider: LEGACY_VOCABULARY_PLUGIN_ID,
					fetchedAt: now,
					caip10Namespace: match.namespace,
				},
			},
		],
	};
}
