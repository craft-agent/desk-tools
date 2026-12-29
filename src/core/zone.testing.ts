/** What a function gives on a machine whose clock is set to a time zone. */
export function inZone<T>(zone: string, run: () => T): T {
  const set = process.env.TZ
  process.env.TZ = zone
  try {
    return run()
  } finally {
    if (set === undefined) delete process.env.TZ
    else process.env.TZ = set
  }
}
