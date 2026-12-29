import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { chmod, mkdir, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { ToolOptions } from "../tool"
import { openAs } from "./desk.testing"
import { guideState, liesBelow, type GuideState } from "./guide"
import { deskOf, idOf, removeTemporaryFolders, temporaryFolder } from "./load.testing"

/** Where macOS also shows the files of the data volume, under paths that do not start as theirs do. */
const DATA_VOLUME = "/System/Volumes/Data"

afterEach(removeTemporaryFolders)

async function file(...path: string[]): Promise<void> {
  await mkdir(join(...path, ".."), { recursive: true })
  await writeFile(join(...path), "Do the work.\n")
}

/** A desk with a guide at each place a link may or may not lead to, and a folder outside it. */
async function fixture() {
  const areas = [
    { name: "Work", projects: [{ name: "Secret", audience: "restricted" }] },
    { name: "Vault", audience: "restricted" },
  ]
  const { root, file: layout } = await deskOf(areas, [
    "Work/Acme",
    "Work/Ledger",
    "Work/Secret",
    "Vault/Key",
    "Other/Acme",
    "inbox/mail",
  ])
  const outside = await temporaryFolder()
  const guides = [
    "",
    "Work",
    "Work/Ledger",
    "Work/Secret",
    "Work/Acme/docs",
    "Vault",
    "Vault/Key",
    "Other",
    "inbox/mail",
    "drafts/20260101-job",
  ]
  for (const place of guides) await file(root, place, "AGENTS.md")
  await file(outside, "AGENTS.md")
  await file(outside, "lower", "agents.md")
  await file(outside, "notes.md")
  return { root, layout, outside }
}

type Fixture = Awaited<ReturnType<typeof fixture>>

/** What the guide of `Work/Acme` is when it is a link to the target. */
async function linked(desk: Fixture, target: string, settings: ToolOptions = {}): Promise<GuideState> {
  await symlink(target, join(desk.root, "Work", "Acme", "AGENTS.md"))
  return guideState(await openAs(desk.layout, settings), join(desk.root, "Work", "Acme"))
}

type Case = [string, (desk: Fixture) => string, GuideState]

const onDesk =
  (path: string) =>
  ({ root }: Fixture) =>
    join(root, path)

const outOfDesk =
  (path: string) =>
  ({ outside }: Fixture) =>
    join(outside, path)

const LINKS: Case[] = [
  ["outside the desk, under the guide's name", outOfDesk("AGENTS.md"), "there"],
  ["outside the desk, under that name in another case", outOfDesk("lower/agents.md"), "there"],
  ["outside the desk, under another name", outOfDesk("notes.md"), "refused"],
  ["to the root's guide", onDesk("AGENTS.md"), "there"],
  ["to an area's guide", onDesk("Work/AGENTS.md"), "there"],
  ["to the guide of a project the caller sees", onDesk("Work/Ledger/AGENTS.md"), "there"],
  ["to the guide of a project hidden from the caller", onDesk("Work/Secret/AGENTS.md"), "refused"],
  ["to the guide of a closed area", onDesk("Vault/AGENTS.md"), "refused"],
  ["to the guide of a project of a closed area", onDesk("Vault/Key/AGENTS.md"), "refused"],
  ["into the inbox", onDesk("inbox/mail/AGENTS.md"), "refused"],
  ["into a draft", onDesk("drafts/20260101-job/AGENTS.md"), "refused"],
  ["to a folder of the root that the layout does not name", onDesk("Other/AGENTS.md"), "refused"],
  ["to a file of the guide's name in a project's folder", onDesk("Work/Acme/docs/AGENTS.md"), "refused"],
  ["to nothing", onDesk("Work/gone/AGENTS.md"), "refused"],
  ["to a folder", onDesk("Work/Ledger"), "refused"],
  ["to itself", onDesk("Work/Acme/AGENTS.md"), "refused"],
]

describe("guideState of a link", () => {
  for (const [where, target, expected] of LINKS) {
    test(`is ${expected} ${where}`, async () => {
      const desk = await fixture()
      expect(await linked(desk, target(desk))).toBe(expected)
    })
  }

  test("is there to a hidden project's guide for a caller that may see it", async () => {
    const opening: ToolOptions[] = [{ clearance: "restricted" }, { open_places: ["Work/Secret"] }]
    for (const settings of opening) {
      const desk = await fixture()
      expect(await linked(desk, join(desk.root, "Work/Secret/AGENTS.md"), settings)).toBe("there")
    }
  })

  test("is there to the guide of a closed area in which the caller sees a project", async () => {
    const desk = await fixture()
    expect(await linked(desk, join(desk.root, "Vault/AGENTS.md"), { open_places: ["Vault/Key"] })).toBe("there")
  })

  for (const [end, expected] of [
    ["AGENTS.md", "there"],
    ["inbox/mail/AGENTS.md", "refused"],
  ] as const) {
    test(`is ${expected} by the end of a chain of links`, async () => {
      const desk = await fixture()
      const step = join(desk.outside, "step")
      await symlink(join(desk.root, end), step)
      expect(await linked(desk, step)).toBe(expected)
    })
  }

  test.skipIf(!existsSync(DATA_VOLUME))("is refused into a hidden project by a path spelled another way", async () => {
    const desk = await fixture()
    const alias = join(DATA_VOLUME, desk.root, "Work/Secret/AGENTS.md")
    // A runtime may give this path back as it is or in its plain form, so the walk is held to it apart.
    expect(await liesBelow(alias, await idOf(desk.root))).toBe(true)
    expect(await linked(desk, alias)).toBe("refused")
  })
})

describe("guideState of what is no link", () => {
  test("is there for a file and none where nothing is", async () => {
    const { root, layout } = await fixture()
    const desk = await openAs(layout)
    expect(await guideState(desk, root)).toBe("there")
    expect(await guideState(desk, join(root, "Work", "Acme"))).toBe("none")
    expect(await guideState(desk, join(root, "Work", "gone"))).toBe("none")
    expect(await guideState(desk, join(root, "AGENTS.md"))).toBe("none")
  })

  test("is refused for a folder of the guide's name", async () => {
    const { root, layout } = await fixture()
    await mkdir(join(root, "Work", "Acme", "AGENTS.md"))
    expect(await guideState(await openAs(layout), join(root, "Work", "Acme"))).toBe("refused")
  })

  test.skipIf(process.getuid?.() === 0)("is unreadable in a folder that cannot be looked into", async () => {
    const { root, layout } = await fixture()
    const desk = await openAs(layout)
    await chmod(join(root, "Work", "Ledger"), 0o000)
    try {
      expect(await guideState(desk, join(root, "Work", "Ledger"))).toBe("unreadable")
    } finally {
      await chmod(join(root, "Work", "Ledger"), 0o700)
    }
  })

  test.skipIf(process.getuid?.() === 0)("is refused for a link into a folder that cannot be looked into", async () => {
    const desk = await fixture()
    await chmod(desk.outside, 0o000)
    try {
      expect(await linked(desk, join(desk.outside, "AGENTS.md"))).toBe("refused")
    } finally {
      await chmod(desk.outside, 0o700)
    }
  })

  test("throws an AbortError for a cancelled call", async () => {
    const { root, layout } = await fixture()
    const state = guideState(await openAs(layout), root, AbortSignal.abort())
    await expect(state).rejects.toMatchObject({ name: "AbortError" })
  })
})
