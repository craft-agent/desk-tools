import { afterEach, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { makeFolders, removeTemporaryFolders, withMode } from "../layout/load.testing"
import { context, DRAFTS, namesIn, ROOT, todays, tool } from "./ensure.testing"
import { draftsDesk, HIDDEN } from "./read.testing"

const ACME = { name: "job", project: "Acme" }

afterEach(removeTemporaryFolders)

const parsed = (args: Record<string, unknown>) => tool.input.strict().parse(args)

const gate = async (file: string, args: Record<string, unknown>) => tool.gate!(parsed(args), context(file))

const targets = async (file: string, args: Record<string, unknown>) => tool.targets!(parsed(args), context(file))

const describeCall = async (file: string, args: Record<string, unknown>) => tool.describe!(parsed(args), context(file))

describe("desk_draft_ensure before anyone is asked", () => {
  test("refuses what is refused for the arguments, the project and the place", async () => {
    const { file } = await draftsDesk()
    const refused: [Record<string, unknown>, string][] = [
      [{ name: "No Name", project: "Acme" }, "invalid_argument"],
      [{ name: "job" }, "invalid_argument"],
      [{ name: "job", project: HIDDEN }, "not_found"],
    ]
    for (const [args, code] of refused) expect((await refusal(gate(file, args))).code).toBe(code)
    await expect(gate(file, ACME)).resolves.toBeUndefined()
  })

  test("answers for a hidden project at every step what it answers for one nobody has", async () => {
    const { root, file } = await draftsDesk()
    const execute = async (file: string, args: Record<string, unknown>) => tool.execute(parsed(args), context(file))
    for (const [step, run] of Object.entries({ gate, targets, describe: describeCall, execute })) {
      for (const front of ["", "Projects/"]) {
        const answers = []
        for (const project of [`${front}Nobody Has`, `${front}${HIDDEN}`]) {
          const told = await refusal(run(file, { name: "job", project }))
          answers.push({ ...told, message: told.message.replace(`"${project}"`, '"<name>"') })
        }
        expect([step, front, answers[1]]).toEqual([step, front, answers[0]!])
        expect(answers[0]!.code).toBe("not_found")
      }
    }
    expect(await namesIn(root, `Projects/${HIDDEN}`)).toEqual([])
    expect(await namesIn(root, "Projects")).toEqual(["Acme", "Ledger", HIDDEN])
  })

  test.skipIf(ROOT)("refuses a folder that would have to be made where none may be", async () => {
    const { root, file } = await draftsDesk()
    await makeFolders(root, `${DRAFTS}/20260101-old`)
    await withMode(join(root, DRAFTS), 0o500, async () => {
      expect((await refusal(gate(file, ACME))).details).toEqual({ reason: "not_writable" })
      await expect(gate(file, { name: "old", project: "Acme" })).resolves.toBeUndefined()
    })
    await withMode(join(root, "Projects/Ledger"), 0o500, async () => {
      expect((await refusal(gate(file, { name: "job", project: "Ledger" }))).message).toBe(
        'There is no permission to make a folder in "Projects/Ledger".',
      )
    })
  })

  test("names the drafts folder as what is written to, and makes nothing", async () => {
    const { root, file } = await draftsDesk()
    expect(await targets(file, ACME)).toEqual([join(root, DRAFTS)])
    expect(await targets(file, { name: "job", no_project: true })).toEqual([join(root, "drafts")])
    await gate(file, ACME)
    await describeCall(file, ACME)
    expect(await namesIn(root, "Projects/Acme")).toEqual([])
  })

  test("describes the folder a call would make, or the one that is there", async () => {
    const { root, file } = await draftsDesk()
    expect(await describeCall(file, ACME)).toEqual({
      headline: { text: "About to open the draft {name}", values: { name: todays("job") } },
      facts: [
        { label: "Project", value: "Projects/Acme" },
        { label: "Makes", value: { text: "a new folder" } },
      ],
    })
    await makeFolders(root, "drafts/20260101-job")
    expect(await describeCall(file, { name: "job", no_project: true })).toEqual({
      headline: { text: "About to open the draft {name}", values: { name: "20260101-job" } },
      facts: [
        { label: "Project", value: { text: "none, at the desk's root" } },
        { label: "Makes", value: { text: "nothing, it is there since {day}", values: { day: "2026-01-01" } } },
      ],
    })
  })

  test("refuses a name that something other than a draft holds for today", async () => {
    const { root, file } = await draftsDesk()
    await makeFolders(root, DRAFTS)
    await writeFile(join(root, DRAFTS, todays("job")), "mine\n")
    expect((await refusal(gate(file, ACME))).details).toEqual({ reason: "taken" })
  })
})
