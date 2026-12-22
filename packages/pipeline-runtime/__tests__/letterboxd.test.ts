import { setImmediate as nextTurn } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { executeLetterboxdHostRequest } from '../src/letterboxd.js';

it('observes a rejected spacing wait when the caller cancels as it starts', async () => {
	const controller = new AbortController();
	const reason = new Error('cancelled');
	const request = vi.fn(async () => 'ok');
	const hostname = 'letterboxd.com';
	const now = () => 0;
	await executeLetterboxdHostRequest(hostname, request, { now });
	await expect(
		executeLetterboxdHostRequest(hostname, request, {
			now,
			signal: controller.signal,
			sleep: async () => {
				controller.abort(reason);
				throw new Error('sleep interrupted');
			},
		})
	).rejects.toBe(reason);
	await nextTurn();
	expect(request).toHaveBeenCalledTimes(1);
	expect(await executeLetterboxdHostRequest(hostname, request, { now: () => 2000 })).toBe('ok');
});
