import { afterEach, describe, expect, test } from "bun:test"
import { symlink, mkdir } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { known } from "../projects/known.testing"
import { findKnownProject } from "../projects/find"
import type { Clone } from "../repositories/clones"
import { repositoryAddress } from "../repositories/address"
import { cloneOf, contents, linksDesk, order } from "./links.testing"
import { wantedLinks } from "./wanted"

afterEach(removeTemporaryFolders)

const cloneAt = (path: string, address: string): Clone => ({ path, address: repositoryAddress(address)! })

/** The names that a project which names the owners of these addresses gets for clones of them. */
async function namesFor(addresses: string[]) {
  const owners = new Set(addresses.map((address) => address.split("/").slice(0, 2).join("/").toLowerCase()))
  const { file } = await linksDesk({ "Projects/Acme": [...owners] })
  const desk = await known(file)
  const clones = addresses.map((address, at) => cloneAt(`/code/${at}`, address))
  const { links, unnamed } = wantedLinks(desk.projects, findKnownProject(desk, "Acme"), clones)
  return { names: links.map(({ name, repository }) => `${name} ${repository}`), unnamed }
}

describe("the names of the links", () => {
  test.each<[string, string[], string[]]>([
    ["one owner", ["github.com/acme/shop"], ["shop github.com/acme/shop"]],
    [
      "two owners",
      ["github.com/acme/shop", "github.com/beta/shop"],
      ["acme--shop github.com/acme/shop", "beta--shop github.com/beta/shop"],
    ],
    [
      "three owners, and one other name",
      ["github.com/acme/shop", "github.com/beta/shop", "github.com/gamma/shop", "github.com/acme/web"],
      [
        "acme--shop github.com/acme/shop",
        "beta--shop github.com/beta/shop",
        "gamma--shop github.com/gamma/shop",
        "web github.com/acme/web",
      ],
    ],
    [
      "another case",
      ["github.com/Acme/Shop", "github.com/beta/shop"],
      ["Acme--Shop github.com/Acme/Shop", "beta--shop github.com/beta/shop"],
    ],
    [
      "groups in groups",
      ["git.example/one/sub/shop", "git.example/two/sub/shop", "git.example/x/shop"],
      [
        "one--sub--shop git.example/one/sub/shop",
        "two--sub--shop git.example/two/sub/shop",
        "x--shop git.example/x/shop",
      ],
    ],
    [
      "the host, last",
      ["github.com/acme/shop", "git.example/acme/shop"],
      ["git.example--acme--shop git.example/acme/shop", "github.com--acme--shop github.com/acme/shop"],
    ],
    [
      "a name that a longer one meets",
      ["github.com/acme/shop", "github.com/beta/shop", "github.com/gamma/acme--shop"],
      [
        "beta--shop github.com/beta/shop",
        "gamma--acme--shop github.com/gamma/acme--shop",
        "github.com--acme--shop github.com/acme/shop",
      ],
    ],
    [
      "an address that has no more to add",
      ["github.com/shop", "github.com/acme/shop"],
      ["acme--shop github.com/acme/shop", "github.com--shop github.com/shop"],
    ],
  ])("are told apart for %s", async (_, addresses, expected) => {
    const found = await namesFor(addresses)
    expect(found.unnamed).toEqual([])
    expect(found.names.sort()).toEqual([...expected].sort())
  })

  test.each<[string, string[], string[]]>([
    ["is no plain one", ["github.com/acme/.agents"], ["github.com/acme/.agents"]],
    [
      "is one of the private ones",
      ["github.com/acme/.unlinking-0123456789ab"],
      ["github.com/acme/.unlinking-0123456789ab"],
    ],
    [
      "nothing tells from another",
      ["github.com/acme/straße", "github.com/acme/strasse"],
      ["github.com/acme/strasse", "github.com/acme/straße"],
    ],
    ["is too long", [`github.com/acme/${"n".repeat(256)}`], [`github.com/acme/${"n".repeat(256)}`]],
  ])("give no link where the name %s", async (_, addresses, unnamed) => {
    const found = await namesFor(addresses)
    expect(found.names).toEqual([])
    expect(found.unnamed).toEqual(unnamed)
  })

  test("are of one repository, however its clones spell it, and the first clone spells it", async () => {
    const found = await namesFor(["github.com/Acme/Shop", "github.com/acme/shop"])
    expect(found.names).toEqual(["Shop github.com/Acme/Shop", "1 github.com/Acme/Shop"])
  })
})

describe("the clone that a link leads to", () => {
  /** Two places, each with a clone of one repository; the first place sorts last by path. */
  async function twoPlaces() {
    const top = await temporaryFolder()
    const places = [join(top, "z"), join(top, "a")]
    const [first, other] = [await cloneOf(places[0]!, "shop", "acme/shop"), join(places[1]!, "shop")]
    await cloneOf(places[1]!, "shop", "acme/shop")
    const desk = await linksDesk(undefined, { changes: { clones: places } })
    return { ...desk, first, other }
  }

  test("is the first by the order of the places", async () => {
    const { file, folderOf, first } = await twoPlaces()
    await order(file)
    expect(await contents(folderOf())).toEqual({ shop: `-> ${first}` })
  })

  test("is the one that the link there leads to, which stays", async () => {
    const { file, folderOf, other } = await twoPlaces()
    await mkdir(folderOf())
    await symlink(other, join(folderOf(), "shop"))
    const result = await order(file)
    expect([result.projects, result.in_order]).toEqual([[], 1])
    expect(await contents(folderOf())).toEqual({ shop: `-> ${other}` })
  })
})
