import { afterEach, describe, expect, test } from "bun:test"
import { deskOf, removeTemporaryFolders } from "../layout/load.testing"
import { put } from "../writes/writes.testing"
import { JOB, jobDesk, refusedSort, sort } from "./move.testing"

afterEach(removeTemporaryFolders)

const FROM = "inbox/mail/a.txt"
const OPEN = { clearance: "restricted" }
const AUDIENCES = ["public", "shared", "private", "restricted"]

/** An inbox and drafts at the root of these audiences, and a project of each audience with a job's draft. */
async function audienceDesk(inbox = "private", drafts = "private") {
  const projects = AUDIENCES.map((audience) => ({ name: `one-${audience}`, audience }))
  const folders = projects.map(({ name }) => `Work/${name}/drafts/job`)
  const areas = [{ name: "Work", form: { kept: ["docs"] }, projects }]
  const places = { inbox: { folder: "inbox", audience: inbox }, drafts: { folder: "drafts", audience: drafts } }
  const desk = await deskOf(areas, [...folders, "drafts/job"], places)
  await put(desk.root, FROM)
  return desk
}

const PLACES: Record<string, (audience: string) => { to: string; desk: () => ReturnType<typeof audienceDesk> }> = {
  "a kept folder": (audience) => ({ to: `Work/one-${audience}/docs/a`, desk: () => audienceDesk() }),
  "a draft in a project": (audience) => ({ to: `Work/one-${audience}/drafts/job/a`, desk: () => audienceDesk() }),
  "the drafts at the root": (audience) => ({ to: "drafts/job/a", desk: () => audienceDesk("private", audience) }),
}

describe("what moves out of the inbox", () => {
  for (const [place, of] of Object.entries(PLACES)) {
    test.each(AUDIENCES)(`names a wider audience only into ${place} that is %s`, async (audience) => {
      const { to, desk } = of(audience)
      const { file } = await desk()
      if (audience === "private" || audience === "restricted") {
        expect((await sort(file, [{ from: FROM, to }], OPEN)).totals.items).toBe(1)
        return
      }
      const error = await refusedSort(file, [{ from: FROM, to }], OPEN)
      expect(error.details).toEqual({ reason: "wider_audience", audiences: { from: "private", to: audience } })
      const named = [{ from: FROM, to, wider_audience: audience }]
      expect((await sort(file, named, OPEN)).totals.items).toBe(1)
    })
  }

  test("is told the place that it goes into", async () => {
    const { file } = await audienceDesk("private", "public")
    const error = await refusedSort(file, [{ from: FROM, to: "drafts/job/a" }])
    expect(error.message).toBe(
      `"${FROM}" would be seen by more: it lies where the audience is private, and that of "drafts/job" is public. Tell the person, and say wider_audience: "public".`,
    )
  })

  test("reaches others between an inbox and drafts that are both shared", async () => {
    const { file } = await audienceDesk("shared", "shared")
    const to = "drafts/job/a"
    const error = await refusedSort(file, [{ from: FROM, to }])
    expect(error.message).toContain(`others: where it lies and "drafts/job" are both shared`)
    expect((await sort(file, [{ from: FROM, to, wider_audience: "shared" }])).totals.items).toBe(1)
  })
})

describe("files that harnesses take for instructions", () => {
  test.each([
    ["in an item", "inbox/mail/unpacked", `${JOB}/unpacked`, `${JOB}/unpacked/AGENTS.md`],
    ["taken out of one", "inbox/mail/unpacked/AGENTS.md", `${JOB}/AGENTS.md`, `${JOB}/AGENTS.md`],
    ["by the folder it goes into", "inbox/mail/unpacked/settings.json", `${JOB}/.claude/s`, `${JOB}/.claude/s`],
  ])("are named where they come into a draft %s", async (_, from, to, found) => {
    const { root, file } = await jobDesk()
    await put(root, "inbox/mail/unpacked/AGENTS.md")
    await put(root, "inbox/mail/unpacked/settings.json")
    const error = await refusedSort(file, [{ from, to }])
    expect(error.details).toEqual({ reason: "instruction_files", files: [found] })
    expect((await sort(file, [{ from, to, instruction_files: true }])).totals.items).toBe(1)
  })

  test("are not all that lies in drafts whose folder has a name that harnesses know", async () => {
    const drafts = "Work/one/.agent"
    const areas = [{ name: "Work", form: { kept: ["docs"] } }]
    const { root, file } = await deskOf(areas, [`${drafts}/job`, `${drafts}/skills`], { drafts: { folder: ".agent" } })
    for (const name of ["a", "b", "c", "AGENTS.md"]) await put(root, `inbox/mail/${name}`)
    expect((await sort(file, [{ from: "inbox/mail/a", to: `${drafts}/job/a` }])).totals.items).toBe(1)
    for (const [from, to] of [
      ["b", `${drafts}/job/.claude/b`],
      ["c", `${drafts}/skills/c`],
      ["AGENTS.md", `${drafts}/job/AGENTS.md`],
    ] as const) {
      const error = await refusedSort(file, [{ from: `inbox/mail/${from}`, to }])
      expect(error.details).toEqual({ reason: "instruction_files", files: [to] })
    }
  })

  test("are named where a draft's own folder is one that harnesses read", async () => {
    const { root, file } = await jobDesk()
    await put(root, FROM)
    await put(root, "Projects/Acme/drafts/.claude/kept")
    const to = "Projects/Acme/drafts/.claude/a"
    const error = await refusedSort(file, [{ from: FROM, to }])
    expect(error.details).toEqual({ reason: "instruction_files", files: [to] })
  })
})
