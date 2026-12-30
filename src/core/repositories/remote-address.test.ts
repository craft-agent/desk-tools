import { afterEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { addressText } from "./address"
import { remoteAddress } from "./remote-address"

afterEach(removeTemporaryFolders)

const SHOP = "github.com/acme/shop"
const URL_ = "https://github.com/acme/shop.git"

const textOf = (config: string) => {
  const address = remoteAddress(config)
  return address && addressText(address)
}

const origin = (lines: string) => `[remote "origin"]\n${lines}\n`

const remote = (name: string, url: string) => `[remote "${name}"]\n\turl = ${url}\n`

/** The person's own settings must not decide what a test writes. */
const ENVIRONMENT = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" }

/** The settings of a new repository after these commands, as git writes them. */
async function writtenByGit(...commands: string[][]): Promise<string> {
  const folder = await temporaryFolder()
  for (const args of [["init", "--quiet"], ...commands]) {
    execFileSync("git", ["-C", folder, ...args], { env: ENVIRONMENT })
  }
  return readFile(join(folder, ".git", "config"), "utf8")
}

describe.skipIf(Bun.which("git") === null)("settings as git writes them", () => {
  test.each([URL_, "git@github.com:acme/shop.git", "ssh://git@github.com:22/acme/shop"])(
    "with the remote %s give its address",
    async (url) => {
      expect(textOf(await writtenByGit(["remote", "add", "origin", url]))).toBe(SHOP)
    },
  )

  test("with a password that git puts in quotes give no password", async () => {
    const config = await writtenByGit(["remote", "add", "origin", "https://jane:a;b@github.com/acme/shop"])
    expect(config).toContain('"')
    expect(remoteAddress(config)).toEqual({ host: "github.com", path: "acme/shop" })
  })

  test("with a remote of another name, and with two", async () => {
    const one = ["remote", "add", "upstream", URL_]
    expect(textOf(await writtenByGit(one))).toBe(SHOP)
    expect(textOf(await writtenByGit(one, ["remote", "add", "fork", URL_]))).toBeUndefined()
    const both = await writtenByGit(one, ["remote", "add", "origin", "git@git.example:themes/garden.git"])
    expect(textOf(both)).toBe("git.example/themes/garden")
  })
})

describe("the remote that names the repository", () => {
  test.each<[string, string, string | undefined]>([
    ["origin", remote("fork", "github-work:acme/fork") + remote("origin", URL_), SHOP],
    ["the only remote", remote("upstream", URL_), SHOP],
    ["none of two without origin", remote("upstream", URL_) + remote("fork", URL_), undefined],
    ["the only one with a url where origin has none", origin("\tprune = true") + remote("fork", URL_), SHOP],
    ["none where origin is a path, though another is not", origin("url = ../bare") + remote("fork", URL_), undefined],
    ["none where origin is a relative path without dots", origin("url = repos/shop"), undefined],
    ["none where origin is a file address", origin("url = file:///srv/shop"), undefined],
    ["the first url of a remote", origin(`url = ${URL_}\nurl = https://git.example/other/one`), SHOP],
    ["the url after an empty one", origin(`url = https://git.example/a/b\nurl =\nurl = ${URL_}`), SHOP],
    ["none after an empty url", origin(`url = ${URL_}\nurl =`), undefined],
    ["none of an empty file", "", undefined],
    ["none of settings without a remote", "[core]\n\tbare = false\n", undefined],
  ])("is %s", (_, config, expected) => {
    expect(textOf(config)).toBe(expected!)
  })

  test("is no url outside of a remote", () => {
    const others = `url = ${URL_}\n[url "${URL_}"]\n\tinsteadOf = x:\n[submodule "a"]\n\turl = ${URL_}\n`
    expect(textOf(others)).toBeUndefined()
    expect(textOf(`[remote]\n\turl = ${URL_}\n`)).toBeUndefined()
    expect(textOf(`[remote.a "origin"]\n\turl = ${URL_}\n`)).toBeUndefined()
    expect(textOf(`${others}${remote("fork", URL_)}`)).toBe(SHOP)
  })

  test("is not sought in a file that is included", () => {
    expect(textOf(`[include]\n\tpath = ./remotes\n`)).toBeUndefined()
  })
})

describe("the text of settings", () => {
  const other = remote("fork", "https://git.example/other/one")

  test.each<[string, string]>([
    ["names in another case", `[REMOTE "origin"]\n\tURL = ${URL_}\n`],
    ["a header in the dotted form, in any case", `[Remote.ORIGIN]\nurl=${URL_}\n`],
    ["a setting behind its header", `[remote "origin"] url = ${URL_}`],
    ["comments around", `# c\n; c\n[remote "origin"] # c\n\t; c\n\turl = ${URL_} # ${other}\n`],
    ["a comment without a space", `[remote "origin"]\nurl = ${URL_};x\n`],
    ["a value in quotes", origin(`url = "${URL_}"`)],
    ["quotes in the middle", origin(`url = https://git"hub.com/acme/"shop.git`)],
    ["a value that goes on in the next line", origin("url = https://github.com/ac\\\nme/shop.git")],
    ["a value that goes on inside quotes", origin('url = "https://github.com/ac\\\nme/shop.git"')],
    ["line ends of two characters", `[remote "origin"]\r\n\turl = https://github.com/ac\\\r\nme/shop\r\n`],
    ["a setting without a value", origin(`mirror\nurl = ${URL_}`)],
    ["a comment line that ends with a backslash", `# c\\\n${origin(`url = ${URL_}`)}`],
  ])("may have %s", (_, config) => {
    expect(textOf(config)).toBe(SHOP)
  })

  test("takes the name of a remote in quotes by its case", () => {
    expect(textOf(`[remote "Origin"]\nurl = ${URL_}\n${other}`)).toBeUndefined()
  })

  test("takes a backslash and a quote of a name in quotes as they are meant", () => {
    expect(textOf(`[remote "or\\igin"]\nurl = ${URL_}\n${other}`)).toBe(SHOP)
    expect(textOf(`[remote "a\\"]"]\nurl = ${URL_}\n`)).toBe(SHOP)
  })

  test("takes a quote behind a backslash for a part of the value", () => {
    expect(textOf(origin('url = https://github.com/\\"acme\\"'))).toBe('github.com/"acme"')
  })

  test.each<[string, string]>([
    ["a backslash of a path", "url = C:\\\\code\\\\shop"],
    ["a space in quotes", 'url = "https://github.com/acme/shop "'],
    ["a tab by its escape", "url = https://github.com/acme/shop\\t"],
    ["a line break by its escape", "url = https://github.com/acme/shop\\nx"],
    ["a backspace by its escape", "url = https://github.com/acme/shop\\b"],
    ["a space inside", `url = ${URL_} x`],
  ])("gives no address with %s", (_, line) => {
    expect(textOf(origin(line))).toBeUndefined()
  })

  test.each<[string, string]>([
    ["a quote that is not closed", 'name = "a'],
    ["an escape that git does not know", "name = a\\q"],
    ["a backslash at the very end", "name = a\\"],
    ["a header that is not closed", "[core"],
    ["a line that is no setting", "=x"],
    ["something behind a name without =", "name value"],
  ])("is refused as git refuses it with %s", (_, line) => {
    expect(textOf(`${origin(`url = ${URL_}`)}${line}`)).toBeUndefined()
  })

  test("of the largest size is read without delay", () => {
    const lines = `${"\tname = a b c # d\n".repeat(20_000)}x = "${"a".repeat(600_000)}`
    const started = performance.now()
    expect(remoteAddress(`[core]\n${lines}`)).toBeUndefined()
    expect(remoteAddress(`[remote "${"a".repeat(1_000_000)}`)).toBeUndefined()
    expect(performance.now() - started).toBeLessThan(2000)
  })
})
