import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { removeTemporaryFolders, withMode } from "../core/layout/load.testing"
import { putPerson, ROLODEX } from "../core/people/read.testing"
import {
  boxes,
  editing,
  janeDesk,
  letGo,
  peopleBox,
  PEOPLE_TRASH,
  recordWith,
  versions,
} from "../core/people/version.testing"
import { ROOT } from "../core/projects/calls.testing"
import { realDisk } from "../core/moves/disk"
import { realEraseDisk } from "../core/trash/erase"
import { trash } from "./trash.testing"

afterEach(removeTemporaryFolders)

const CLEARED = ["--clearance", "restricted"]

const OLD = { discarded: "2026-05-12T10:00:00.000Z" }

/** Two versions of Jane and one of Sam in the trash, one of them made by hand on an old day. */
async function emptyingDesk() {
  const desk = await janeDesk()
  await editing.call(desk.file, { person: "jane-doe", add_notes: ["Writes late."] })
  await letGo(desk.file, "jane-doe")
  const text = recordWith("Sam Roe")
  const entry = await peopleBox(desk.root, 1, "sam.json", text, { ...OLD, bytes: text.length })
  const then = new Date(OLD.discarded)
  await utimes(join(desk.root, entry, "item/sam.json"), then, then)
  return desk
}

const empty = (file: string, more: string[] = []) => ["empty", "--layout-file", file, ...more]

const all = ({ stdout, stderr, asked }: { stdout: string; stderr: string; asked: string[] }) =>
  [stdout, stderr, ...asked].join("\n")

/** The words that stand in the records of the desk, and the names of their files. */
const NAMES = /jane|sam\b|sam\.json|roe|doe|writes|short messages/i

const sizeOf = /\d+(\.\d)? [kM]?B/

describe("trash empty and the trash of the records of people", () => {
  test("leaves it alone without the clearance, and names its folder as closed", async () => {
    const { root, file } = await emptyingDesk()
    for (const more of [[], ["--clearance", "private"], ["--open-places", "inbox"]]) {
      const run = await trash(empty(file, more), { answer: "3" })
      expect(run.stdout).toBe(
        `Nothing to delete.\nClosed to this command: Vault, ${ROLODEX}. With --clearance restricted they are shown as well.\n`,
      )
      expect(run.asked).toEqual([])
    }
    expect(await boxes(root)).toHaveLength(3)
  })

  test.each([[["--no-project"]], [["--project", "Acme"]]])("leaves it alone and unnamed with %j", async (flags) => {
    const { root, file } = await emptyingDesk()
    for (const more of [flags, [...flags, ...CLEARED]]) {
      const run = await trash(empty(file, more), { answer: "3" })
      expect(all(run)).not.toContain(ROLODEX)
    }
    expect(await boxes(root)).toHaveLength(3)
  })

  test("shows one line that names nobody, deletes nothing by --check, and counts them in the question", async () => {
    const { root, file } = await emptyingDesk()
    const checked = await trash(empty(file, [...CLEARED, "--check"]))
    expect(checked.stdout).toMatch(
      new RegExp(`^${ROLODEX}: 3 versions of people's records, ${sizeOf.source}, the oldest from `),
    )
    expect(checked.stdout.split("\n")[0]).toEndWith("the oldest from 2026-05-12")
    expect(checked.stdout).toContain("3 items in all")
    expect(checked.stdout).not.toContain(".trash")
    expect(await boxes(root)).toHaveLength(3)

    const run = await trash(empty(file, CLEARED), { answer: "3" })
    expect(run.asked).toEqual(["Delete these 3 items for good? Type 3 to agree: "])
    expect(run.stdout).toContain("Deleted 3 items")
    expect([run.code, await boxes(root)]).toEqual([0, []])
    expect(all(checked) + all(run)).not.toMatch(NAMES)
  })

  test("holds --older-than for them as for all", async () => {
    const { root, file } = await emptyingDesk()
    const run = await trash(empty(file, [...CLEARED, "--older-than", "100"]), { answer: "1" })
    expect(run.stdout).toContain(`${ROLODEX}: 1 version of people's records, `)
    expect(await boxes(root)).toHaveLength(2)
  })

  test("marks in the line what was written there after it was let go", async () => {
    const { root, file } = await janeDesk()
    const { entry } = await letGo(file, "jane-doe")
    await writeFile(join(root, entry, "item/jane-doe.json"), "written since, longer than before it was let go")
    const run = await trash(empty(file, [...CLEARED, "--check"]))
    expect(run.stdout).toContain(", 1 changed since\n")
    expect(run.stdout).toContain("changed since: something was written there")
    expect(all(run)).not.toMatch(NAMES)
  })

  test("counts what nobody can make out, and names none of it", async () => {
    const { root, file } = await emptyingDesk()
    await writeFile(join(root, PEOPLE_TRASH, "jane-doe.json"), "x")
    await writeFile(join(root, PEOPLE_TRASH, "sam.json"), "x")
    const run = await trash(empty(file, [...CLEARED, "--check"]))
    expect(run.stdout).toContain(
      `Not taken, since nobody knows what they are; delete them by hand: 2 entries in ${PEOPLE_TRASH}\n`,
    )
    expect(all(run)).not.toMatch(NAMES)
  })

  test.skipIf(ROOT)("counts what cannot be read in full", async () => {
    const { root, file } = await janeDesk()
    const { entry } = await letGo(file, "jane-doe")
    await withMode(join(root, entry, "item"), 0o000, async () => {
      const run = await trash(empty(file, [...CLEARED, "--check"]))
      expect(run.stdout).toContain(`not all of it can be read; delete it by hand: 1 entry in ${PEOPLE_TRASH}\n`)
      expect(all(run)).not.toMatch(NAMES)
    })
  })

  test("tells what stays of a record without a path, where the box changed or a file cannot go", async () => {
    const { root, file } = await emptyingDesk()
    const [first] = await boxes(root)
    const remove = realEraseDisk.unlink
    const unlink = spyOn(realEraseDisk, "unlink").mockImplementation((name) => {
      if (name === "jane-doe.json") throw Object.assign(new Error(name), { code: "EPERM" })
      remove(name)
    })
    const answer = async () => {
      await writeFile(join(root, PEOPLE_TRASH, first!, "item/added.json"), "x")
      return "3"
    }
    const run = await trash(empty(file, CLEARED), { answer }).finally(() => unlink.mockRestore())
    expect(run.code).toBe(1)
    expect(run.stdout).toContain("  a record of a person: changed since it was shown\n")
    expect(run.stdout).toContain("  a record of a person: EPERM\n")
    expect(run.stdout.slice(run.stdout.indexOf("Deleted"))).not.toContain(PEOPLE_TRASH)
    expect(all(run)).not.toMatch(NAMES)
  })

  test("tells a box that could not be set aside by its code alone", async () => {
    const { file } = await emptyingDesk()
    const rename = spyOn(realDisk, "rename").mockRejectedValue(Object.assign(new Error("jane-doe"), { code: "EIO" }))
    const run = await trash(empty(file, CLEARED), { answer: "3" }).finally(() => rename.mockRestore())
    expect(run.stdout).toContain("  a record of a person: EIO\n")
    expect(all(run)).not.toMatch(NAMES)
  })

  test.skipIf(ROOT)("says of the trash alone that it cannot be listed, where the system refuses a look", async () => {
    const { root, file } = await emptyingDesk()
    await writeFile(join(root, PEOPLE_TRASH, "jane-doe.json"), "x")
    await withMode(join(root, PEOPLE_TRASH), 0o400, async () => {
      const run = await trash(empty(file, [...CLEARED, "--check"]))
      expect(run.stdout).toContain(`Cannot be listed:\n  ${PEOPLE_TRASH}\n`)
      expect(all(run)).not.toMatch(NAMES)
    })
  })

  test("goes on without the records of people on a desk that has none", async () => {
    const { file, root } = await janeDesk()
    await putPerson(root, "sam.json", recordWith("Sam"))
    const run = await trash(empty(file, CLEARED))
    expect(run.stdout).toBe("Nothing to delete.\n")
    expect((await versions(file)).entries).toEqual([])
  })
})
