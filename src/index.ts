/**
 * Tuple-style error handling: await a promise (or call a function) and get back
 * `[data, null]` or `[null, error]` instead of a thrown exception.
 *
 * The callbacks are fired inside their own try/catch on purpose — a throwing
 * `onSuccess` must not turn a successful call into a failed one.
 */
export const tryCatch = async <T, E = Error>(
	promiseOrFn: Promise<T> | (() => T | Promise<T>),
	options?: {
		onSuccess?: (data: T) => void;
		onError?: (error: E) => void;
		onSettled?: () => void;
	},
): Promise<readonly [T, null] | readonly [null, E]> => {
	try {
		const data = await (typeof promiseOrFn === "function"
			? promiseOrFn()
			: promiseOrFn);
		try {
			options?.onSuccess?.(data);
		} catch {}
		return [data, null] as const;
	} catch (error) {
		try {
			options?.onError?.(error as E);
		} catch {}
		return [null, error as E] as const;
	} finally {
		try {
			options?.onSettled?.();
		} catch {}
	}
};

/** The resolved return type of an async function — `ReturnType` minus the Promise. */
export type AsyncReturnType<T extends (...args: never[]) => unknown> = Awaited<
	ReturnType<T>
>;
