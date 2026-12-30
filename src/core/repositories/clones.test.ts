import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { chmod, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { gitForm } from "../items/read.testing"
import { walkBudget } from "../items/walk"
import * as jsonFile from "../json-file"
import { makeFolders, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { CLONE_LEVELS, CLONE_LIMITS } from "./clones"
import { clone, clonePaths, pathsBelow, place, search, shownClones } from "./clones.testing"

afterEach(removeTemporaryFolders)

describe("findClones", () => {
  test("gives a place that is a clone itself, and nothing in it", async () => {
    const { at, places } = await place()
    await clone(at, "shop")
    await clone(at, "shop/inner")
    const found = await search([{ given: "~/code/shop", at: join(at, "shop") }])
    expect(found).toEqual({
      clones: [{ path: join(at, "shop"), address: { host: "github.com", path: "acme/shop" } }],
      unread: [],
      incomplete: false,
    })
    expect(shownClones(at, await search(places))).toEqual(["shop github.com/acme/shop"])
  })

  test("finds clones on every level down to six, by path", async () => {
    const { at, places } = await place()
    for (const path of ["a/b/c/d/e/deep", "Zed", "a/b/three", "a/b/c/d/five", "a/b/c/d/e/f/deeper"]) {
      await clone(at, path)
    }
    const paths = clonePaths(at, await search(places))
    expect(paths).toEqual(["a/b/c/d/e/deep", "a/b/c/d/five", "a/b/three", "Zed"])
  })

  test("has the limits that the pages give", async () => {
    const page = (name: string) => readFile(new URL(`../../../docs/${name}`, import.meta.url), "utf8")
    const { entries, ms } = CLONE_LIMITS
    expect([entries, ms, CLONE_LEVELS]).toEqual([20_000, 10_000, 6])
    expect(await page("layout.md")).toContain("clones, up to six levels below it")
    expect(await page("conventions.md")).toContain("20,000 folders, 10 seconds, six levels below a place")
  })

  test("passes over what is another kind of repository, and all in it", async () => {
    const { at, places } = await place()
    for (const name of ["worktree", "submodule", "linked", "empty"]) await makeFolders(at, name)
    await writeFile(join(at, "worktree", ".git"), "gitdir: /srv/shop/.git/worktrees/one\n")
    await writeFile(join(at, "submodule", ".git"), "gitdir: ../.git/modules/one\n")
    await clone(at, "elsewhere")
    await symlink(join(at, "elsewhere", ".git"), join(at, "linked", ".git"))
    await makeFolders(at, "empty/.git")
    await gitForm(at, "bare.git")
    await gitForm(at, "bare")
    for (const name of ["worktree", "submodule", "linked", "empty", "bare.git", "bare"]) {
      await clone(at, `${name}/inner`)
    }
    expect(shownClones(at, await search(places))).toEqual(["elsewhere github.com/acme/elsewhere"])
  })

  test("looks into a folder that only has a file called HEAD", async () => {
    const { at } = await place()
    await clone(at, "notes/shop")
    await writeFile(join(at, "notes", "HEAD"), "x")
    expect(await pathsBelow(at)).toEqual(["notes/shop"])
  })

  test("passes over links, dot folders and node_modules below a place", async () => {
    const { at } = await place()
    const elsewhere = (await place()).at
    await clone(elsewhere, "shop")
    await symlink(elsewhere, join(at, "link"))
    await symlink(join(elsewhere, "shop"), join(at, "shop"))
    await clone(at, ".hidden/shop")
    await clone(at, ".dotted")
    await clone(at, "web/node_modules/kit")
    expect(await pathsBelow(at)).toEqual([])
  })

  test("takes a place that is a dot folder or node_modules", async () => {
    const { at } = await place()
    await clone(at, ".config/shop")
    await clone(at, "node_modules/kit")
    expect(await pathsBelow(at, join(at, ".config"))).toEqual([".config/shop"])
    expect(await pathsBelow(at, join(at, "node_modules"))).toEqual(["node_modules/kit"])
  })

  test("passes over a clone without an address", async () => {
    const { at } = await place()
    await clone(at, "no-remote", "[core]\n\tbare = false\n")
    await clone(at, "local", '[remote "origin"]\n\turl = ../shop\n')
    await gitForm(at, "no-config/.git")
    expect(await pathsBelow(at)).toEqual([])
  })

  test("takes no settings from a link, a large file or one that is no text", async () => {
    const { at } = await place()
    const settings = '[remote "origin"]\n\turl = github-work:acme/shop\n'
    const sized = (size: number) => settings + "#".repeat(size - settings.length)
    await clone(at, "whole", sized(1024 * 1024))
    await clone(at, "large", sized(1024 * 1024 + 1))
    await clone(at, "binary", Buffer.concat([Buffer.from(settings), Buffer.from([0x23, 0xff])]))
    await clone(at, "zero", `${settings}#\0`)
    await clone(at, "linked")
    await rm(join(at, "linked", ".git", "config"))
    await symlink(join(at, "whole", ".git", "config"), join(at, "linked", ".git", "config"))
    await gitForm(at, "folder/.git")
    await mkdir(join(at, "folder", ".git", "config"))
    expect(await pathsBelow(at)).toEqual(["whole"])
  })

  test("gives each clone once where places lie in each other or are given twice", async () => {
    const { at } = await place()
    await clone(at, "a/b/c/d/e/f/g/deep")
    await clone(at, "a/shop")
    const inner = { given: "~/code/a/b", at: join(at, "a", "b") }
    const outer = { given: "~/code", at }
    for (const places of [
      [outer, inner, outer],
      [inner, outer],
    ]) {
      const paths = clonePaths(at, await search(places))
      expect(paths).toEqual(["a/b/c/d/e/f/g/deep", "a/shop"])
    }
  })

  test("names a place that is not there, is no folder or cannot be listed, once", async () => {
    const { at } = await place()
    await clone(at, "shut/shop")
    await writeFile(join(at, "file"), "")
    await clone(at, "open/shop")
    const places = ["gone", "file", "shut", "open", "gone"].map((name) => {
      return { given: `~/${name}`, at: join(at, name) }
    })
    await withMode(join(at, "shut"), 0o000, async () => {
      const found = await search(places)
      expect(found.unread).toEqual(["~/gone", "~/file", "~/shut"])
      expect(found.clones.map(({ path }) => path)).toEqual([join(at, "open", "shop")])
    })
  })

  test("passes over a folder below that cannot be listed, without a word", async () => {
    const { at, places } = await place()
    await clone(at, "shut/shop")
    await withMode(join(at, "shut"), 0o000, async () => {
      expect(await search(places)).toEqual({ clones: [], unread: [], incomplete: false })
    })
  })

  test("stops at its limit of folders, the nearest clones found first", async () => {
    const { at, places } = await place()
    await clone(at, "a/b/far")
    await clone(at, "near")
    const within = (entries: number) => search(places, walkBudget({ entries, ms: 60_000 }))
    // The place, `a`, `near`, `a/b` and `a/b/far`.
    expect(await within(5)).toMatchObject({ incomplete: false, clones: [{}, {}] })
    const short = await within(4)
    expect([shownClones(at, short), short.incomplete]).toEqual([["near github.com/acme/near"], true])
    expect(await within(0)).toEqual({ clones: [], unread: [], incomplete: true })
  })

  test("stops when its time is over", async () => {
    const { at, places } = await place()
    await clone(at, "shop")
    const found = await search(places, walkBudget({ entries: 100, ms: 0 }))
    expect(found).toEqual({ clones: [], unread: [], incomplete: true })
  })

  test("is cancelled, also while the settings of a clone are read", async () => {
    const { at, places } = await place()
    await expect(search(places, undefined, AbortSignal.abort())).rejects.toThrow()
    await clone(at, "shop")
    const cancelled = new DOMException("cancelled", "AbortError")
    const spy = spyOn(jsonFile, "readAtMost").mockRejectedValue(cancelled)
    try {
      await expect(search([{ given: "~/code/shop", at: join(at, "shop") }])).rejects.toBe(cancelled)
    } finally {
      spy.mockRestore()
    }
  })

  test("starts no program that the settings of a repository name", async () => {
    const { at, places } = await place()
    const mark = join(at, "ran")
    const program = join(at, "program.sh")
    await writeFile(program, `#!/bin/sh\ntouch '${mark}'\n`)
    await chmod(program, 0o755)
    const core = `[core]\n\tfsmonitor = ${program}\n\thooksPath = ${at}\n\tsshCommand = ${program}\n`
    await clone(at, "shop", `${core}[remote "origin"]\n\turl = github-work:acme/shop\n`)
    expect(shownClones(at, await search(places))).toEqual(["shop github-work/acme/shop"])
    expect(await Bun.file(mark).exists()).toBe(false)
  })
})
