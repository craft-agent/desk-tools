import { ToolError } from "./errors"

/** The arguments one method of a read tool may be given and those it must be, `method` itself left out. */
export type MethodRule = { takes: readonly string[]; needs: readonly string[] }

/**
 * Refuses an argument that the method does not take, and a needed one that is
 * missing: a schema of one tool cannot say which arguments go with which
 * method.
 */
export function checkMethod<M extends string>(
  args: { method: M } & Readonly<Record<string, unknown>>,
  rules: Readonly<Record<M, MethodRule>>,
): void {
  const { method, ...rest } = args
  const { takes, needs } = rules[method]
  const given = Object.entries(rest).flatMap(([name, value]) => (value === undefined ? [] : [name]))
  const extra = given.find((name) => !takes.includes(name) && !needs.includes(name))
  if (extra !== undefined) throw new ToolError("invalid_argument", `Method ${method} takes no "${extra}".`)
  const missing = needs.find((name) => !given.includes(name))
  if (missing !== undefined) throw new ToolError("invalid_argument", `Method ${method} needs "${missing}".`)
}
