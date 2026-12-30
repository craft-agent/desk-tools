import { afterEach, describe, expect, test } from "bun:test"
import { chmod, lstat, lutimes, mkdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders } from "../layout/load.testing"
import { cardDesk, CARDS } from "../projects/known.testing"
import { add, namesIn } from "../writes/writes.testing"
import { ACME_CARD, acmeDesk, CARD_TRASH, cardBox, filesBelow } from "./cards.testing"
import { box, boxName, list } from "./read.testing"
import { bring, letGo, refusedBack, stateOf } from "./restore.testing"

afterEach(removeTemporaryFolders)

const PAST = 1_600_000_000

const textAt = (root: string, path: string) => readFile(join(root, path), "utf8")

describe("a record on the way there and back", () => {
  test("keeps its bytes, times and mode", async () => {
    const { root, file } = await acmeDesk()
    await chmod(join(root, ACME_CARD), 0o640)
    await utimes(join(root, ACME_CARD), PAST, PAST)
    const before = [await stateOf(root, ACME_CARD), await textAt(root, ACME_CARD)]
    const items = await letGo(file, [ACME_CARD])
    expect((await lstat(join(root, CARD_TRASH))).mode & 0o777).toBe(0o700)
    expect((await list(file)).entries).toMatchObject([{ entry: items[0]!.entry, from: ACME_CARD }])

    const { restored } = await bring(file, items)
    expect(restored).toMatchObject([{ path: ACME_CARD, kind: "file" }])
    expect([await stateOf(root, ACME_CARD), await textAt(root, ACME_CARD)]).toEqual(before)
    expect(await namesIn(root, CARD_TRASH)).toEqual([".gitignore"])
  })

  test("takes the place of a newer one, which goes into the same trash and comes back", async () => {
    const { root, file } = await acmeDesk()
    const old = await textAt(root, ACME_CARD)
    const items = await letGo(file, [ACME_CARD])
    await writeFile(join(root, ACME_CARD), "newer")
    expect((await refusedBack(file, items)).details).toMatchObject({ reason: "taken" })

    const [{ replaced }] = (await bring(file, [{ ...items[0]!, replace: true }])).restored
    expect([replaced.startsWith(`${CARD_TRASH}/`), await textAt(root, ACME_CARD)]).toEqual([true, old])
    await bring(file, [{ entry: replaced, to: ACME_CARD, replace: true }])
    expect(await textAt(root, ACME_CARD)).toBe("newer")
    expect(Object.values(await filesBelow(root, CARD_TRASH))).toContain(old)
  })

  test.each([
    ["of a project without a folder", "Old Shop", "{}"],
    ["in another spelling than its folder", "ACME", "{}"],
    ["that is broken", "Ledger", "{"],
  ])("goes and comes back where it is one %s", async (_, name, text) => {
    const { root, file } = await cardDesk([{ name: "Projects" }], ["Projects/Acme", "Projects/Ledger"], {
      [`Projects/${name}`]: text,
    })
    const path = `${CARDS}/Projects/${name}.json`
    await bring(file, await letGo(file, [path]))
    expect(await textAt(root, path)).toBe(text)
  })

  test("is a link again where it was one", async () => {
    const { root, file } = await acmeDesk()
    await rm(join(root, ACME_CARD))
    await symlink("nowhere", join(root, ACME_CARD))
    await lutimes(join(root, ACME_CARD), PAST, PAST)
    const before = await stateOf(root, ACME_CARD)
    await bring(file, await letGo(file, [ACME_CARD]))
    expect(await stateOf(root, ACME_CARD)).toEqual(before)
  })

  test("makes the folder of its area again, for its owner alone", async () => {
    const { root, file } = await acmeDesk()
    const items = await letGo(file, [ACME_CARD])
    await rm(join(root, CARDS, "Projects"), { recursive: true })
    const { restored } = await bring(file, items)
    expect(restored[0].made).toEqual([`${CARDS}/Projects`])
    expect((await lstat(join(root, CARDS, "Projects"))).mode & 0o777).toBe(0o700)
  })

  test("comes back where a person keeps the folder of its area under git", async () => {
    const { root, file } = await acmeDesk()
    const items = await letGo(file, [ACME_CARD])
    await mkdir(join(root, CARDS, "Projects/.git/objects"), { recursive: true })
    await mkdir(join(root, CARDS, "Projects/.git/refs"))
    await writeFile(join(root, CARDS, "Projects/.git/HEAD"), "ref: refs/heads/main\n")
    expect((await bring(file, items)).restored).toHaveLength(1)
  })
})

describe("an entry of the records whose record gives no record's place", () => {
  const froms = ["../x", "Projects", "Projects/Work/Acme.json", "Projects/Acme/drafts/x", "Elsewhere/Acme.json"]

  test.each(froms)("is not restorable for a caller that sees all, and not there for any other: %s", async (from) => {
    for (const closed of [false, true]) {
      const { root, file } = await acmeDesk({ closed })
      const entry = await cardBox(root, 1, from)
      const found = await refusedBack(file, [{ entry, to: ACME_CARD }])
      expect(found.details).toMatchObject({ reason: closed ? "unknown_item" : "not_restorable" })
      expect(await filesBelow(root, entry)).toHaveProperty([`${entry}/record.json`])
    }
  })

  test("is the same without a record that can be read", async () => {
    const all = await acmeDesk()
    await box(all.root, CARDS, 1, "broken")
    const items = [{ entry: `${CARD_TRASH}/${boxName(1)}`, to: ACME_CARD }]
    expect((await refusedBack(all.file, items)).details).toMatchObject({ reason: "not_restorable" })
    const closed = await acmeDesk({ closed: true })
    await box(closed.root, CARDS, 1, "broken")
    expect((await refusedBack(closed.file, items)).details).toMatchObject({ reason: "unknown_item" })
  })

  test("leads nowhere else than to a record", async () => {
    const { root, file } = await acmeDesk()
    const entry = await cardBox(root, 1, "Projects/Acme.json")
    const found = await refusedBack(file, [{ entry, to: "Projects/Acme/drafts/x" }])
    expect(found.details).toEqual({ reason: "other_place", to: ACME_CARD })
  })
})

describe("two calls at once on one record", () => {
  /** How each of two calls ended: the reason of a refusal, or `done`. */
  async function both(calls: Promise<unknown>[]): Promise<string[]> {
    const ended = await Promise.allSettled(calls)
    return ended.map((one) => (one.status === "fulfilled" ? "done" : String(one.reason.code))).sort()
  }

  test("discard it once, and nothing of it is lost", async () => {
    const { root, file } = await acmeDesk()
    const text = await textAt(root, ACME_CARD)
    const [first, second] = await both([add(file, [ACME_CARD]), add(file, [ACME_CARD])])
    expect(first).toBe("done")
    expect(["stale", "not_found"]).toContain(second!)
    expect(Object.values(await filesBelow(root, CARD_TRASH)).filter((held) => held === text)).toHaveLength(1)
    expect(await namesIn(root, `${CARDS}/Projects`)).toEqual([])
  })

  test("bring it back once", async () => {
    const { root, file } = await acmeDesk()
    const text = await textAt(root, ACME_CARD)
    const items = await letGo(file, [ACME_CARD])
    const [first, second] = await both([bring(file, items), bring(file, items)])
    expect(first).toBe("done")
    expect(["stale", "not_found", "invalid_argument"]).toContain(second!)
    expect(await textAt(root, ACME_CARD)).toBe(text)
  })

  test("bring one back over a newer one that is discarded meanwhile, and keep both", async () => {
    const { root, file } = await acmeDesk()
    const old = await textAt(root, ACME_CARD)
    const items = await letGo(file, [ACME_CARD])
    await writeFile(join(root, ACME_CARD), "newer")
    await both([bring(file, [{ ...items[0]!, replace: true }]), add(file, [ACME_CARD])])
    const held = Object.values(await filesBelow(root, CARDS))
    expect([held.includes(old), held.includes("newer")]).toEqual([true, true])
  })
})
