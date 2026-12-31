import { afterEach, describe, expect, test } from "bun:test"
import { link, mkdir, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { deskOf, emptyCommand, INIT_COMMAND, removeTemporaryFolders } from "../core/layout/load.testing"
import { ROLODEX } from "../core/people/read.testing"
import { boxes, editing, letGo, peopleBox, PEOPLE_TRASH, recordWith, versionDesk } from "../core/people/version.testing"
import { invoke } from "../core/tool"
import { trashAddTool } from "../core/trash/add"
import { boxName } from "../core/trash/read.testing"
import { trash } from "./trash.testing"

afterEach(removeTemporaryFolders)

const CLEARED = ["--clearance", "restricted"]

const DRAFT_TRASH = "Projects/Acme/.trash"

const run = (file: string, args: string[], answer?: string) =>
  trash(["empty", "--layout-file", file, ...args], { answer })

const ofJane = (file: string, more: string[] = [], answer?: string) =>
  run(file, [...CLEARED, "--person", "jane-doe", ...more], answer)

const all = ({ stdout, stderr, asked }: { stdout: string; stderr: string; asked: string[] }) =>
  [stdout, stderr, ...asked].join("\n")

/** Two versions of Jane, one of Sam, and a draft that was let go. */
async function personDesk() {
  const desk = await versionDesk({ "jane-doe": { names: ["Jane Doe"] }, sam: { names: ["Sam Roe"] } })
  await editing.call(desk.file, { person: "jane-doe", add_notes: ["Writes late."] })
  await letGo(desk.file, "jane-doe")
  await letGo(desk.file, "sam")
  await mkdir(join(desk.root, "Projects/Acme/drafts/job"), { recursive: true })
  await writeFile(join(desk.root, "Projects/Acme/drafts/job/a.txt"), "a")
  const context = { cwd: "/", options: { layout_file: desk.file } }
  await invoke(trashAddTool(INIT_COMMAND, emptyCommand), { paths: ["Projects/Acme/drafts/job/a.txt"] }, context)
  return desk
}

const draftsLeft = async (file: string) => (await run(file, ["--check"])).stdout.includes("Projects/Acme: 1 item")

describe("trash empty --person", () => {
  test("takes the versions of one record, and leaves those of others and every other trash", async () => {
    const { root, file } = await personDesk()
    const done = await ofJane(file, [], "2")
    expect(done.stdout).toMatch(
      new RegExp(`^${ROLODEX}: 2 versions of people's records, \\d+ B, the oldest from [\\d-]+\n`),
    )
    expect(done.stdout).toContain("Deleted 2 items")
    expect(done.asked).toEqual(["Delete these 2 items for good? Type 2 to agree: "])
    expect([done.code, (await boxes(root)).length]).toEqual([0, 1])
    expect(await draftsLeft(file)).toBe(true)
    expect(all(done)).not.toMatch(/jane|sam|roe|Projects|inbox/i)
  })

  test("shows the same and deletes nothing with --check", async () => {
    const { root, file } = await personDesk()
    const checked = await ofJane(file, ["--check"])
    expect(checked.stdout).toContain("2 items in all")
    expect([checked.asked, (await boxes(root)).length]).toEqual([[], 3])
  })

  test("takes a leftover, an empty box and an interrupted one too", async () => {
    const { root, file } = await versionDesk()
    await peopleBox(root, 1, "jane-doe.json")
    await peopleBox(root, 2, "jane-doe.json", "x", { reason: "given_up" })
    await link(join(root, PEOPLE_TRASH, boxName(2), "item/jane-doe.json"), join(root, ROLODEX, "kept.json"))
    await peopleBox(root, 3, "jane-doe.json", recordWith("Jane"))
    await rename(join(root, PEOPLE_TRASH, boxName(3)), join(root, PEOPLE_TRASH, ".emptying-0123456789ab"))
    const done = await ofJane(file, [], "3")
    expect(done.stdout).toContain("Deleted 3 items")
    expect([done.code, await boxes(root)]).toEqual([0, []])
    expect(await trash(["empty", "--layout-file", file, ...CLEARED, "--check"])).toMatchObject({
      stdout: "Nothing to delete.\n",
    })
  })

  test("takes a record as it is spelled, else as a volume compares names, whatever its age", async () => {
    const { root, file } = await versionDesk()
    await peopleBox(root, 1, "jane-doe.json", recordWith("Jane"))
    await peopleBox(root, 2, "Jane-Doe.json", recordWith("Jane"), { discarded: "2020-01-01T00:00:00.000Z" })
    const named = (person: string, more: string[] = []) =>
      run(file, [...CLEARED, "--person", person, "--check", ...more])
    expect((await named("jane-doe")).stdout).toContain("1 version of people's records")
    expect((await named("Jane-Doe")).stdout).toContain("the oldest from 2020-01-01")
    expect((await named("JANE-DOE")).stdout).toContain("2 versions of people's records")
    expect((await named("jane-doe", ["--older-than", "100"])).stdout).toBe("Nothing to delete.\n")
    expect((await named("JANE-DOE", ["--older-than", "100"])).stdout).toContain("1 version of people's records")
  })

  test("takes no box whose way back is not the place of that record", async () => {
    const { root, file } = await versionDesk()
    await peopleBox(root, 1, "old/jane-doe.json", "x")
    await peopleBox(root, 2, "jane-doe.txt", "x")
    expect((await ofJane(file, ["--check"])).stdout).toBe(
      "Nothing to delete: no version of a record of that name lies there.\n",
    )
  })

  test("says that nothing of the record is there only where all of it could be read", async () => {
    const { root, file } = await versionDesk()
    const said = async (more: string[] = []) => (await ofJane(file, ["--check", ...more])).stdout
    const missing = "Nothing to delete: no version of a record of that name lies there.\n"
    expect(await said()).toBe(missing)
    await writeFile(join(root, PEOPLE_TRASH), "x")
    expect(await said()).toBe(`Nothing to delete.\nCannot be listed:\n  ${PEOPLE_TRASH}\n`)
    await rm(join(root, PEOPLE_TRASH))
    await peopleBox(root, 1, "sam.json", recordWith("Sam"))
    expect(await said()).toBe(missing)
    expect(await said(["--older-than", "1"])).toBe("Nothing to delete.\n")
    await writeFile(join(root, PEOPLE_TRASH, "stray"), "x")
    expect(await said()).toStartWith("Nothing to delete.\nNot taken, since nobody knows what it is")
  })

  test("counts what nobody can make out, which can be the same person's", async () => {
    const { root, file } = await personDesk()
    await writeFile(join(root, PEOPLE_TRASH, "jane-doe.json"), "x")
    const checked = await ofJane(file, ["--check"])
    expect(checked.stdout).toContain(
      `Not taken, since nobody knows what it is; delete it by hand: 1 entry in ${PEOPLE_TRASH}\n`,
    )
    expect(all(checked)).not.toMatch(/jane/i)
  })

  test("names the folder of the records alone as closed without the clearance", async () => {
    const { root, file } = await personDesk()
    const closed = await run(file, ["--person", "jane-doe"], "2")
    expect(closed.stdout).toBe(
      `Nothing to delete.\nClosed to this command: ${ROLODEX}. With --clearance restricted it is shown as well.\n`,
    )
    expect(await boxes(root)).toHaveLength(3)
  })

  test.each([["--no-project"], ["--project=Acme"]])("goes not together with %s", async (flag) => {
    const { root, file } = await personDesk()
    const refused = await ofJane(file, [flag], "2")
    expect([refused.code, refused.stdout]).toEqual([2, ""])
    expect(refused.stderr).toContain("--person goes without --project and --no-project.")
    expect(all(refused)).not.toMatch(/jane/i)
    expect(await boxes(root)).toHaveLength(3)
  })

  test("is refused on a desk without records of people before anything is looked at", async () => {
    const { file } = await deskOf([])
    const refused = await ofJane(file, ["--check"])
    expect(refused.code).not.toBe(0)
    expect(refused.stdout).toBe("")
    expect(refused.stderr).toContain("The layout names no folder for the records of people.")
    expect(refused.stderr).not.toContain("Looking through")
  })

  test("is told of by the form of the command", async () => {
    const wrong = await trash(["fill"])
    expect(wrong.stderr).toContain("--person <record>: only the versions of this record of a person")
  })
})
