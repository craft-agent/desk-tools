import { describe, expect, test } from "bun:test"
import { homedir } from "node:os"
import { join } from "node:path"
import { defaultLayoutFile, type Environment } from "./layout-file"
import { PROJECT_PROFILE, type EntryProfile } from "./profile"
import {
  parseLayoutFileOnly,
  parseSettings,
  parseTargetSettings,
  parseToolSettings,
  settingsFromOptions,
} from "./settings"

const profile: EntryProfile = {
  name: "demo-tools",
  envPrefix: "DEMO",
  toolsets: { names: [], defaults: [] },
  options: { layout_file: "path" },
}

const HOME = "/home/demo"
const DEFAULT_FILE = join(HOME, ".config", "demo-tools", "layout.json")

const PARSERS: Record<string, (given: string | undefined, env: Environment, entry: EntryProfile) => unknown> = {
  parseSettings: (given, env, entry) =>
    parseSettings(given === undefined ? [] : [`--layout-file=${given}`], env, entry).options,
  parseTargetSettings: (given, env, entry) =>
    parseTargetSettings(given === undefined ? [] : [`--layout-file=${given}`], env, entry).options,
  parseToolSettings: (given, env, entry) =>
    parseToolSettings(given === undefined ? [] : [`--layout-file=${given}`], env, entry).options,
  settingsFromOptions: (given, env, entry) =>
    settingsFromOptions(given === undefined ? {} : { layout_file: given }, env, entry).options,
}

describe("defaultLayoutFile", () => {
  test("is under XDG_CONFIG_HOME when that is absolute", () => {
    expect(defaultLayoutFile({ HOME, XDG_CONFIG_HOME: "/config" }, profile)).toBe("/config/demo-tools/layout.json")
  })

  test("ignores a relative or blank XDG_CONFIG_HOME", () => {
    for (const XDG_CONFIG_HOME of ["config", "", "  "]) {
      expect(defaultLayoutFile({ HOME, XDG_CONFIG_HOME }, profile)).toBe(DEFAULT_FILE)
    }
  })

  test("falls back to the user's home without a usable HOME", () => {
    const expected = join(homedir(), ".config", "demo-tools", "layout.json")
    expect(defaultLayoutFile({}, profile)).toBe(expected)
    expect(defaultLayoutFile({ HOME: "relative" }, profile)).toBe(expected)
  })
})

describe.each(Object.entries(PARSERS))("layout_file through %s", (_name, parse) => {
  const env = { HOME, DEMO_LAYOUT_FILE: "/from/variable.json" }

  test("is the default when nothing names one", () => {
    expect(parse(undefined, { HOME }, profile)).toEqual({ layout_file: DEFAULT_FILE })
  })

  test("takes the value given over the variable, and the variable over the default", () => {
    expect(parse("/given.json", env, profile)).toEqual({ layout_file: "/given.json" })
    expect(parse(undefined, env, profile)).toEqual({ layout_file: "/from/variable.json" })
  })

  test("expands the home directory", () => {
    expect(parse("~/x", { HOME }, profile)).toEqual({ layout_file: join(HOME, "x") })
    expect(parse(undefined, { HOME, DEMO_LAYOUT_FILE: "~/x" }, profile)).toEqual({ layout_file: join(HOME, "x") })
  })

  test("gives the default, not the variable, for a blank value", () => {
    expect(parse("  ", env, profile)).toEqual({ layout_file: DEFAULT_FILE })
  })

  test("adds nothing to a profile without the option", () => {
    expect(parse(undefined, { HOME }, { ...profile, options: undefined })).toEqual({})
  })
})

describe("parseLayoutFileOnly", () => {
  const env = { HOME, DEMO_LAYOUT_FILE: "/from/variable.json" }

  test("takes the flag over the variable over the default", () => {
    expect(parseLayoutFileOnly(["--layout-file", "/given.json"], env, profile)).toBe("/given.json")
    expect(parseLayoutFileOnly([], env, profile)).toBe("/from/variable.json")
    expect(parseLayoutFileOnly([], { HOME }, profile)).toBe(DEFAULT_FILE)
  })

  test("gives the default for a blank flag", () => {
    expect(parseLayoutFileOnly(["--layout-file=  "], env, profile)).toBe(DEFAULT_FILE)
  })

  test("refuses another flag", () => {
    expect(() => parseLayoutFileOnly(["--read-only"], env, profile)).toThrow('Unknown option "--read-only".')
  })

  test("reads no other setting's variable", () => {
    expect(parseLayoutFileOnly([], { HOME, DEMO_READ_ONLY: "maybe" }, profile)).toBe(DEFAULT_FILE)
  })
})

describe("the package's own profile", () => {
  test("declares layout_file", () => {
    const file = parseSettings([], {}, PROJECT_PROFILE).options.layout_file
    expect(file).toStartWith("/")
    expect(file).toEndWith("/desk-tools/layout.json")
  })
})
