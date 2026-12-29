import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, symlink } from "node:fs/promises"
import { join } from "node:path"
import { deskFolderIds, type Desk } from "./desk"
import { openAs } from "./desk.testing"
import { guideState } from "./guide"
import { acmeDesk, file, type AcmeDesk } from "./guide.testing"
import { removeTemporaryFolders, withMode } from "./load.testing"

const ROOT = process.getuid?.() === 0

afterEach(removeTemporaryFolders)

/** The open desk with one more area, whose folder lies outside the root, as a second mount of it would. */
function withAreaAt(desk: Desk, path: string): Desk {
  const [first] = desk.layout.areas
  const second = { ...first!, name: "Mirror", path, audience: "restricted" as const, marks: new Map() }
  return { ...desk, layout: { ...desk.layout, areas: [first!, second] } }
}

describe("a link to a place of the desk by another way", () => {
  /** The state of a guide of `Work/Acme` that is a link to a file outside the root. */
  async function linked(target: string, prepare: (desk: AcmeDesk) => Promise<void> = async () => {}) {
    const desk = await acmeDesk()
    await prepare(desk)
    await symlink(await file(join(desk.outside, target)), join(desk.place, "AGENTS.md"))
    return await guideState(await openAs(desk.layout), desk.place)
  }

  test("is refused into an area mounted a second time, into a project hidden in it too", async () => {
    for (const target of ["mirror/AGENTS.md", "mirror/Secret/AGENTS.md", "mirror/Secret/docs/deep/AGENTS.md"]) {
      const desk = await acmeDesk()
      await symlink(await file(join(desk.outside, target)), join(desk.place, "AGENTS.md"))
      const opened = withAreaAt(await openAs(desk.layout), join(desk.outside, "mirror"))
      expect(await guideState(opened, desk.place)).toBe("refused")
    }
  })

  test("is refused into the inbox and a drafts folder that lie elsewhere", async () => {
    for (const place of ["inbox", "Work/Acme/drafts"]) {
      const elsewhere = async ({ root, outside }: AcmeDesk) => {
        await mkdir(join(outside, "held"), { recursive: true })
        await symlink(join(outside, "held"), join(root, place))
      }
      expect(await linked("held/mail/AGENTS.md", elsewhere)).toBe("refused")
    }
  })

  test("leads off the desk where no folder on its way is one of the desk's", async () => {
    expect(await linked("kept/AGENTS.md")).toBe("there")
  })

  test.skipIf(ROOT)("is refused while an area cannot be listed, since its projects are unknown", async () => {
    const desk = await acmeDesk()
    await symlink(await file(join(desk.outside, "AGENTS.md")), join(desk.root, "AGENTS.md"))
    const opened = await openAs(desk.layout)
    await withMode(join(desk.root, "Work"), 0o000, async () => {
      expect(await guideState(opened, desk.root)).toBe("refused")
    })
    expect(await guideState(await openAs(desk.layout), desk.root)).toBe("there")
  })

  test("lists the desk once for the linked guides of one open desk, also for calls at once", async () => {
    const desk = await acmeDesk()
    await symlink(await file(join(desk.outside, "kept/AGENTS.md")), join(desk.root, "AGENTS.md"))
    await symlink(await file(join(desk.outside, "held/AGENTS.md")), join(desk.place, "AGENTS.md"))
    const opened = await openAs(desk.layout)
    const [first, second] = await Promise.all([deskFolderIds(opened), deskFolderIds(opened)])
    expect(second).toBe(first!)
    expect(await guideState(opened, desk.root)).toBe("there")
    await symlink(join(desk.outside, "held"), join(desk.place, "drafts"))
    expect(await guideState(opened, desk.place)).toBe("there")
    expect(await guideState(await openAs(desk.layout), desk.place)).toBe("refused")
  })
})
