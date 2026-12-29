import { abortError } from "./exec"

/** Throws the `AbortError` of a signal that has aborted, for work between two awaits that take no signal. */
export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError(signal)
}
