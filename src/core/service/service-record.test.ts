import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  missingServiceFiles,
  readServiceRecord,
  removeServiceRecord,
  writeServiceRecord,
  type ServiceRecordPaths,
} from "./service-record"

let root: string
let paths: ServiceRecordPaths

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "service-record-"))
  const dir = join(root, "state", "example-tools")
  paths = { dir, serviceRecord: join(dir, "service.json") }
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const record = { program: "/made/up/program", script: "/made/up/script.js" }

describe("write and read", () => {
  test("round-trips", async () => {
    await writeServiceRecord(paths, record)
    expect(readServiceRecord(paths)).toEqual(record)
  })

  test("round-trips the settings", async () => {
    const settings = ["--layout-file", "/made/up/layout.json", "--open-places=--odd,two words"]
    await writeServiceRecord(paths, { ...record, settings })
    expect(readServiceRecord(paths)).toEqual({ ...record, settings })
  })

  test("file mode is 0600, a folder that is made is 0700 and no staging file remains", async () => {
    await writeServiceRecord(paths, record)
    expect(statSync(paths.serviceRecord).mode & 0o777).toBe(0o600)
    expect(statSync(paths.dir).mode & 0o777).toBe(0o700)
    expect(readdirSync(paths.dir)).not.toContain(".service.json.tmp")
  })

  test("a folder that is there keeps its mode", async () => {
    mkdirSync(paths.dir, { recursive: true })
    chmodSync(paths.dir, 0o755)
    await writeServiceRecord(paths, record)
    expect(statSync(paths.dir).mode & 0o777).toBe(0o755)
  })

  test("a second write replaces the first", async () => {
    await writeServiceRecord(paths, record)
    const next = { program: "/made/up/other", script: "/made/up/other.js" }
    await writeServiceRecord(paths, next)
    expect(readServiceRecord(paths)).toEqual(next)
  })

  test("a leftover staging file is replaced", async () => {
    mkdirSync(paths.dir, { recursive: true })
    writeFileSync(join(paths.dir, ".service.json.tmp"), "stale")
    await writeServiceRecord(paths, record)
    expect(readServiceRecord(paths)).toEqual(record)
  })
})

describe("readServiceRecord returns null", () => {
  beforeEach(() => {
    mkdirSync(paths.dir, { recursive: true })
  })

  test("for a missing file", () => {
    expect(readServiceRecord(paths)).toBeNull()
  })

  test("for invalid JSON", () => {
    writeFileSync(paths.serviceRecord, "{not json")
    expect(readServiceRecord(paths)).toBeNull()
  })

  test.each([
    ["not an object", "[]"],
    ["null", "null"],
    ["missing program", JSON.stringify({ script: "/made/up/script.js" })],
    ["missing script", JSON.stringify({ program: "/made/up/program" })],
    ["empty program", JSON.stringify({ program: "", script: "/made/up/script.js" })],
    ["empty script", JSON.stringify({ program: "/made/up/program", script: "" })],
    ["non-string program", JSON.stringify({ program: 1, script: "/made/up/script.js" })],
    ["non-string script", JSON.stringify({ program: "/made/up/program", script: null })],
  ])("for %s", (_name, body) => {
    writeFileSync(paths.serviceRecord, body)
    expect(readServiceRecord(paths)).toBeNull()
  })

  test.each<[string, unknown]>([
    ["a text", "--quiet"],
    ["a number among the texts", ["--clearance", 1]],
    ["an object", {}],
    ["null", null],
  ])("a record whose settings are %s reads as one without", (_name, settings) => {
    writeFileSync(paths.serviceRecord, JSON.stringify({ ...record, settings }))
    expect(readServiceRecord(paths)).toStrictEqual(record)
  })

  test("ignores extra keys", () => {
    writeFileSync(paths.serviceRecord, JSON.stringify({ ...record, extra: "x" }))
    expect(readServiceRecord(paths)).toEqual(record)
  })
})

describe("removeServiceRecord", () => {
  test("deletes the file", async () => {
    await writeServiceRecord(paths, record)
    await removeServiceRecord(paths)
    expect(existsSync(paths.serviceRecord)).toBe(false)
  })

  test("is a no-op when missing", async () => {
    await removeServiceRecord(paths)
    expect(existsSync(paths.serviceRecord)).toBe(false)
  })
})

describe("missingServiceFiles", () => {
  const program = () => join(root, "program")
  const script = () => join(root, "script.js")

  test("reports which paths are gone", () => {
    const rec = { program: program(), script: script() }
    expect(missingServiceFiles(rec)).toEqual(["program", "script"])
    writeFileSync(program(), "")
    expect(missingServiceFiles(rec)).toEqual(["script"])
    writeFileSync(script(), "")
    expect(missingServiceFiles(rec)).toEqual([])
    rmSync(program())
    expect(missingServiceFiles(rec)).toEqual(["program"])
  })

  test("a dangling symlink counts as missing", () => {
    symlinkSync(join(root, "gone"), program())
    writeFileSync(script(), "")
    expect(missingServiceFiles({ program: program(), script: script() })).toEqual(["program"])
  })
})
