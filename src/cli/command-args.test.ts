import { describe, expect, test } from "bun:test"
import { join } from "node:path"
import { ToolError } from "../core"
import { PROJECT } from "../project"
import { handleCommandError, parseFlagArgs, resolveCommandLayoutFile } from "./command-args"
import { EXIT_FAILED, EXIT_USAGE } from "./command-io"

const SPEC = { values: ["--name"], switches: ["--yes"], lists: ["--tag"] } as const

function collect(env: Record<string, string | undefined> = {}) {
  let stderr = ""
  return { io: { env, stdout: () => {}, stderr: (text: string) => (stderr += text) }, stderr: () => stderr }
}

describe("parseFlagArgs", () => {
  test("takes a value after the flag and after an equals sign", () => {
    expect(parseFlagArgs(["--name", "work"], SPEC).values).toEqual({ "--name": "work" })
    expect(parseFlagArgs(["--name=work"], SPEC).values).toEqual({ "--name": "work" })
  })

  test("takes a switch and leaves everything else in rest, in order", () => {
    const parsed = parseFlagArgs(["--layout-file", "/l", "--yes", "--name", "a", "extra"], SPEC)
    expect(parsed.switches.has("--yes")).toBe(true)
    expect(parsed.rest).toEqual(["--layout-file", "/l", "extra"])
  })

  test("keeps every value of a list flag in order, and none for an absent one", () => {
    expect(parseFlagArgs(["--tag", "b", "--tag=a"], SPEC).lists).toEqual({ "--tag": ["b", "a"] })
    expect(parseFlagArgs([], SPEC).lists).toEqual({ "--tag": [] })
  })

  test.each([
    [["--name"], "--name"],
    [["--name="], "--name"],
    [["--name", "--yes"], "--name"],
    [["--tag"], "--tag"],
    [["--yes=true"], "--yes"],
  ])("%j is a usage error naming the flag", (argv, flag) => {
    expect(() => parseFlagArgs(argv, SPEC)).toThrow(flag)
  })

  test.each([
    [["--name", "a", "--name=b"], "--name"],
    [["--yes", "--yes"], "--yes"],
  ])("%j is a usage error for a flag given twice", (argv, flag) => {
    expect(() => parseFlagArgs(argv, SPEC)).toThrow(`Option ${flag} is given twice.`)
  })
})

describe("resolveCommandLayoutFile", () => {
  const PREFIX = PROJECT.envPrefix
  const HOME = "/home/someone"

  test("takes the flag over the variable over the default", () => {
    const env = { HOME, [`${PREFIX}_LAYOUT_FILE`]: "/env.json" }
    expect(resolveCommandLayoutFile("/flag.json", collect(env).io)).toBe("/flag.json")
    expect(resolveCommandLayoutFile(undefined, collect(env).io)).toBe("/env.json")
    expect(resolveCommandLayoutFile(undefined, collect({ HOME }).io)).toBe(
      join(HOME, ".config", PROJECT.name, "layout.json"),
    )
  })

  test("reads no other setting's variable", () => {
    const env = { [`${PREFIX}_READ_ONLY`]: "maybe", [`${PREFIX}_GRANT_KEY`]: "short" }
    expect(resolveCommandLayoutFile("/flag.json", collect(env).io)).toBe("/flag.json")
  })

  test("refuses a relative path", () => {
    expect(() => resolveCommandLayoutFile("relative", collect().io)).toThrow("--layout-file must be an absolute path.")
  })
})

describe("handleCommandError", () => {
  test("says a tool error on one prefixed line, and picks the exit by mode", () => {
    const error = new ToolError("not_found", "lost")
    const { io, stderr } = collect()
    expect(handleCommandError(error, io)).toBe(EXIT_FAILED)
    expect(stderr()).toBe(`${PROJECT.cli}: lost\n`)
    expect(handleCommandError(error, io, { mode: "usage" })).toBe(EXIT_USAGE)
    expect(handleCommandError(error, io, { mode: "auto" })).toBe(EXIT_FAILED)
    expect(handleCommandError(new ToolError("invalid_argument", "bad"), io, { mode: "auto" })).toBe(EXIT_USAGE)
  })

  test("says a cancellation only when told how, else it is unexpected", () => {
    const abort = Object.assign(new Error("stopped"), { name: "AbortError" })
    const said = collect()
    expect(handleCommandError(abort, said.io, { abortMessage: "Cancelled." })).toBe(EXIT_FAILED)
    expect(said.stderr()).toBe(`${PROJECT.cli}: Cancelled.\n`)
    const unsaid = collect()
    expect(handleCommandError(abort, unsaid.io)).toBe(EXIT_FAILED)
    expect(unsaid.stderr()).toBe(`${PROJECT.cli}: Unexpected error; the command failed.\n`)
  })

  test("says an unexpected error generically, without its message or stack", () => {
    const { io, stderr } = collect()
    expect(handleCommandError(new TypeError("secret detail"), io)).toBe(EXIT_FAILED)
    expect(stderr()).toBe(`${PROJECT.cli}: Unexpected error; the command failed.\n`)
  })
})
