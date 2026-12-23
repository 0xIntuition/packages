import { getEventListeners } from 'node:events';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';
import { readBoundedResponseText } from '../src/bounded-text.js';

describe('readBoundedResponseText', () => {
	it('observes both read and cancel rejections on an already aborted errored stream', async () => {
		const deadline = new Error('deadline');
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.error(new Error('stream failed'));
			},
		});
		const signal = AbortSignal.abort(deadline);
		await expect(readBoundedResponseText({ body }, { maxBytes: 16, signal })).rejects.toBe(
			deadline
		);
		// Give unhandled rejections a turn to surface before processing the next response.
		await nextTurn();
		expect(body.locked).toBe(false);
		expect(getEventListeners(signal, 'abort')).toHaveLength(0);
		const next = new AbortController().signal;
		expect(
			await readBoundedResponseText(new Response('ok'), { maxBytes: 2, signal: next })
		).toEqual({
			ok: true,
			value: 'ok',
		});
		expect(getEventListeners(next, 'abort')).toHaveLength(0);
	});

	it.each([
		'resolve',
		'reject',
	])('aborts a pending read before late %s of cleanup', async (settle) => {
		const controller = new AbortController();
		const { signal } = controller;
		const reason = new Error('cancelled');
		let finish!: () => void;
		const gate = new Promise<void>((resolve) => {
			finish = resolve;
		});
		const complete = async () => {
			await gate;
			if (settle === 'reject') throw new Error('late failure');
		};
		let cancellations = 0;
		const reader = {
			read: async () => {
				await complete();
				return { done: true };
			},
			cancel: () => {
				cancellations += 1;
				return complete();
			},
			releaseLock: vi.fn(),
		};
		const pending = readBoundedResponseText(
			{ body: { getReader: () => reader } },
			{ maxBytes: 8, signal }
		);
		controller.abort(reason);
		await expect(pending).rejects.toBe(reason);
		expect(getEventListeners(signal, 'abort')).toHaveLength(0);
		finish();
		await nextTurn();
		expect(cancellations).toBe(1);
		expect(reader.releaseLock).toHaveBeenCalledTimes(1);
	});
});
