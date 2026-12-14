import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getScheme } from '@0xintuition/iid';
import { createLegacyVocabularyPlugin, matchCaip10Atom, matchSchemaOrgTerm } from '../src/index';
import type { AtomClassificationPlugin } from '../src/plugins';
import { defaultClassificationPreset } from '../src/presets';
import { createServerEngine } from '../src/server';
import type { ClassificationMode, ClassificationRequest } from '../src/types';
import { createDefaultTestPlugins } from './helpers/default-plugins';

const MIXED_CASE_ADDRESS = '0xAbCdEf0123456789abcdef0123456789ABCDEF01';
const EIP155_ATOM = `caip10:eip155:1:${MIXED_CASE_ADDRESS}`;
const BIP122_ATOM =
	'caip10:bip122:000000000019d6689c085ae165831e93:128Lkh3S7CkDTBZ8W7BbpsN3YYizJMp8p6';
const SCHEMA_ORG_TERM = 'https://schema.org/keywords';
const LEGACY_VOCABULARY_DIR = join(import.meta.dir, '../src/plugins/legacy-vocabulary');

// A transport that fails, and counts, every request it is handed. It is
// installed as the global fetch and injected into every plugin that accepts a
// fetcher, so any request an input triggers is recorded.
let requests: string[] = [];
const originalFetch = globalThis.fetch;
const failingFetch = (async (input: unknown) => {
	requests.push(String(input instanceof Request ? input.url : input));
	throw new Error('legacy-vocabulary test transport refuses every request');
}) as unknown as typeof fetch;

beforeEach(() => {
	requests = [];
	globalThis.fetch = failingFetch;
});

afterEach(() => {
	globalThis.fetch = originalFetch;
});

function createPresetPlugins(withLegacyVocabulary: boolean): AtomClassificationPlugin[] {
	const preset = createDefaultTestPlugins({
		defaultUrlPluginOptions: { fetch: failingFetch },
		// An API key makes etherscan eager to scan, so a claimed address would
		// show up as a request.
		etherscanPluginOptions: { apiKey: 'test-key', fetch: failingFetch },
	});
	return withLegacyVocabulary ? [...preset, createLegacyVocabularyPlugin()] : preset;
}

function classify(
	input: string,
	options: { withLegacyVocabulary?: boolean; mode?: ClassificationMode } = {}
) {
	const engine = createServerEngine({
		onClassifierError: () => undefined,
		plugins: createPresetPlugins(options.withLegacyVocabulary ?? true),
	});
	return engine.classify({ input, mode: options.mode ?? 'server-only' });
}

function classifyWithPlugin(input: string) {
	const classifier = createLegacyVocabularyPlugin().classifiers?.[0];
	if (!classifier) throw new Error('legacy-vocabulary has no classifier');
	const request: ClassificationRequest = { input, mode: 'client-only', inputIntent: 'generic' };
	return classifier.classify(input.trim(), request);
}

describe('legacy-vocabulary plugin (AC-5)', () => {
	it('types a schema.org term, an eip155 and a bip122 caip10 atom with zero requests', async () => {
		const expected = [
			[SCHEMA_ORG_TERM, 'DefinedTerm'],
			[EIP155_ATOM, 'EthereumAccount'],
			[BIP122_ATOM, 'Thing'],
		] as const;

		for (const mode of ['server-only', 'progressive', 'client-only'] as const) {
			for (const [input, schemaType] of expected) {
				const result = await classify(input, { mode });
				expect(result.classification?.domain).toBe('legacy-vocabulary');
				expect(result.resolved?.resolverId).toBe('legacy-vocabulary-resolver');
				expect(result.resolved?.atoms).toHaveLength(1);
				expect(result.resolved?.atoms[0]?.schemaType).toBe(schemaType);
				expect(result.resolved?.atoms[0]?.pluginId).toBe('legacy-vocabulary');
				expect(result.resolved?.atoms[0]?.category).toBe('thing');
			}
		}

		expect(requests).toEqual([]);
	});

	it('resolves a schema.org term as DefinedTerm titled by the term with the term URL as id', async () => {
		const result = await classify(SCHEMA_ORG_TERM);
		const atom = result.resolved?.atoms[0];
		expect(atom?.schemaType).toBe('DefinedTerm');
		expect(atom?.category).toBe('thing');
		expect(atom?.title).toBe('keywords');
		expect(atom?.canonicalId).toBe('https://schema.org/keywords');

		const variant = await classify('  http://www.schema.org/Thing ');
		expect(variant.resolved?.atoms[0]?.title).toBe('Thing');
		expect(variant.resolved?.atoms[0]?.canonicalId).toBe('https://schema.org/Thing');
		expect(requests).toEqual([]);
	});

	it('emits the same identifier hints the default URL resolver emits for the input', async () => {
		for (const input of [
			SCHEMA_ORG_TERM,
			'http://www.schema.org/keywords',
			'HTTPS://Schema.ORG/Thing',
		]) {
			const withPlugin = await classify(input, { mode: 'client-only' });
			const today = await classify(input, { mode: 'client-only', withLegacyVocabulary: false });
			expect(today.resolved?.resolverId).toBe('default-url-resolver');
			expect(withPlugin.resolved?.atoms[0]?.hints?.identifierSet).toEqual(
				today.resolved?.atoms[0]?.hints?.identifierSet
			);
			expect(withPlugin.resolved?.atoms[0]?.hints?.identifierSet).toHaveLength(1);
		}
	});

	it('resolves caip10 atoms with the canonical CAIP-10 value as id', async () => {
		const eip155 = await classify(EIP155_ATOM);
		const canonical = `eip155:1:${MIXED_CASE_ADDRESS.toLowerCase()}`;
		expect(eip155.resolved?.atoms[0]).toMatchObject({
			schemaType: 'EthereumAccount',
			category: 'thing',
			canonicalId: canonical,
		});

		const bip122 = await classify(BIP122_ATOM);
		expect(bip122.resolved?.atoms[0]).toMatchObject({
			schemaType: 'Thing',
			category: 'thing',
			canonicalId: BIP122_ATOM.slice('caip10:'.length),
		});
		expect(bip122.resolved?.atoms[0]?.hints?.identifierSet).toEqual([]);
		// The engine derives every atom's identifier set from its canonical id
		// (normalizeClassificationIdentifiers); for eip155 that projects the
		// caip10 IID. The plugin itself contributes no identifier.
		expect(eip155.resolved?.atoms[0]?.hints?.identifierSet).toEqual([`int:caip10:${canonical}`]);
		expect(requests).toEqual([]);
	});

	it('emits an empty identifier set from its resolver for caip10 atoms', async () => {
		const resolver = createLegacyVocabularyPlugin().resolvers?.[0];
		if (!resolver) throw new Error('legacy-vocabulary has no resolver');
		for (const input of [EIP155_ATOM, BIP122_ATOM]) {
			const classification = await classifyWithPlugin(input);
			if (!classification) throw new Error(`expected ${input} to be claimed`);
			const output = await resolver.resolve({
				runtime: 'server',
				request: { input, mode: 'server-only', inputIntent: 'generic' },
				classification,
				now: '2026-12-04T00:00:00.000Z',
			});
			const atom = output?.atoms?.[0];
			expect(atom?.hints).toBeUndefined();
			expect(atom?.sameAs).toBeUndefined();
			expect(atom?.data).not.toHaveProperty('url');
			expect(atom?.data).not.toHaveProperty('sameAs');
			expect(atom?.data).not.toHaveProperty('identifier');
		}
	});

	it('does not claim schema.org pages, the schema.org root or a bare address', async () => {
		for (const input of [
			'https://schema.org/docs/gs.html',
			'https://schema.org/',
			MIXED_CASE_ADDRESS,
		]) {
			expect(await classifyWithPlugin(input)).toBeNull();
			const result = await classify(input, { mode: 'client-only' });
			expect(result.classification?.domain).not.toBe('legacy-vocabulary');
			expect(result.resolved?.resolverId).not.toBe('legacy-vocabulary-resolver');
		}

		const address = await classify(MIXED_CASE_ADDRESS, { mode: 'client-only' });
		expect(address.resolved?.resolverId).toBe('etherscan-resolver');
		const page = await classify('https://schema.org/docs/gs.html', { mode: 'client-only' });
		expect(page.resolved?.resolverId).toBe('default-url-resolver');
	});

	it('claims no other input', async () => {
		for (const input of [
			'https://example.com/keywords',
			'https://schema.org/Thing/',
			'https://schema.org/Thing?format=json',
			'https://schema.org/Thing#top',
			'https://schema.org/Thing?',
			'https://user:pass@schema.org/Thing',
			'https://schema.org:8443/Thing',
			'https://schema.org:443/Thing',
			'https://schema.org/1Thing',
			'https://schema.org/Some-Term',
			'https://schema.org/Thing/name',
			'https://docs.schema.org/Thing',
			'ftp://schema.org/Thing',
			'schema.org/Thing',
			'Thing',
			'hello world',
			`eip155:1:${MIXED_CASE_ADDRESS}`,
			`CAIP10:eip155:1:${MIXED_CASE_ADDRESS}`,
			'caip10:garbage',
			'caip10:',
			'int:caip10:eip155:1:0xabcdef0123456789abcdef0123456789abcdef01',
			'vitalik.eth',
		]) {
			expect(await classifyWithPlugin(input)).toBeNull();
		}
	});

	it('wins over default-url, plain-text and etherscan for the inputs it matches', async () => {
		expect(
			(await classify(SCHEMA_ORG_TERM, { withLegacyVocabulary: false })).resolved?.resolverId
		).toBe('default-url-resolver');
		expect(
			(await classify(EIP155_ATOM, { withLegacyVocabulary: false })).resolved?.resolverId
		).toBe('plain-text-resolver');

		for (const input of [SCHEMA_ORG_TERM, EIP155_ATOM, BIP122_ATOM]) {
			const result = await classify(input);
			expect(result.classification?.confidence).toBe(1);
			expect(result.resolved?.resolverChain).toEqual(['legacy-vocabulary-resolver']);
		}
	});

	it('derives identity from the request input, never from injected classification meta', async () => {
		const resolver = createLegacyVocabularyPlugin().resolvers?.[0];
		if (!resolver) throw new Error('legacy-vocabulary has no resolver');
		type ResolveArgs = Parameters<typeof resolver.resolve>[0];
		const forged = {
			type: 'identifier',
			domain: 'legacy-vocabulary',
			subtype: 'caip10',
			confidence: 1,
			meta: {
				namespace: 'eip155',
				canonical: 'eip155:1:0x000000000000000000000000000000000000dead',
			},
		};
		const resolve = (input: string) =>
			resolver.resolve({
				classification: forged,
				request: { input, mode: 'server-only' },
				now: '2026-12-11T00:00:00.000Z',
			} as unknown as ResolveArgs);

		const result = await resolve(EIP155_ATOM);
		expect(result?.atoms?.[0]?.canonicalId).toBe(matchCaip10Atom(EIP155_ATOM)?.canonical);
		expect(JSON.stringify(result)).not.toContain('dead');
		// A forged caip10 classification on an input that is not caip10 resolves nothing.
		expect(await resolve('just some text')).toBeNull();
	});

	it('is exported but not part of the default preset', () => {
		const plugin = createLegacyVocabularyPlugin();
		expect(plugin.manifest.id).toBe('legacy-vocabulary');
		expect(defaultClassificationPreset().map((entry) => entry.manifest.id)).not.toContain(
			'legacy-vocabulary'
		);
	});
});

describe('matchSchemaOrgTerm', () => {
	it('returns the term and its https URL', () => {
		expect(matchSchemaOrgTerm(SCHEMA_ORG_TERM)).toEqual({
			term: 'keywords',
			url: 'https://schema.org/keywords',
		});
		expect(matchSchemaOrgTerm(' http://www.schema.org/DefinedTerm\n')).toEqual({
			term: 'DefinedTerm',
			url: 'https://schema.org/DefinedTerm',
		});
		expect(matchSchemaOrgTerm('https://schema.org/docs/gs.html')).toBeUndefined();
		expect(matchSchemaOrgTerm('https://schema.org/')).toBeUndefined();
		expect(matchSchemaOrgTerm('https://schema.org/Thing?x=1')).toBeUndefined();
	});
});

describe('matchCaip10Atom', () => {
	it('returns the namespace and the canonical value getScheme(caip10) gives the remainder', () => {
		const remainder = EIP155_ATOM.slice('caip10:'.length);
		const canonical = getScheme('caip10')?.canonicalize(remainder);
		expect(canonical).toBe(`eip155:1:${MIXED_CASE_ADDRESS.toLowerCase()}`);
		expect(matchCaip10Atom(EIP155_ATOM)).toEqual({
			namespace: 'eip155',
			canonical: canonical as string,
		});
		expect(matchCaip10Atom(`  ${EIP155_ATOM} `)?.canonical).toBe(canonical as string);
		expect(matchCaip10Atom(BIP122_ATOM)?.namespace).toBe('bip122');
	});

	it('returns undefined for garbage and inputs without the caip10: prefix', () => {
		expect(matchCaip10Atom('caip10:garbage')).toBeUndefined();
		expect(matchCaip10Atom('caip10:')).toBeUndefined();
		expect(matchCaip10Atom(`eip155:1:${MIXED_CASE_ADDRESS}`)).toBeUndefined();
		expect(matchCaip10Atom(MIXED_CASE_ADDRESS)).toBeUndefined();
	});

	it('imports only getScheme from the @0xintuition/iid package root', () => {
		const sources = readdirSync(LEGACY_VOCABULARY_DIR)
			.filter((name) => name.endsWith('.ts'))
			.map((name) => readFileSync(join(LEGACY_VOCABULARY_DIR, name), 'utf8'));
		const specifiers = sources.flatMap((source) =>
			[...source.matchAll(/from\s+['"](@0xintuition\/iid[^'"]*)['"]/g)].map((match) => match[1])
		);
		expect(specifiers).toEqual(['@0xintuition/iid']);
		expect(sources.join('\n')).toContain("import { getScheme } from '@0xintuition/iid';");
		expect(sources.join('\n')).not.toMatch(/canonicalizeCaip10/);
	});
});
