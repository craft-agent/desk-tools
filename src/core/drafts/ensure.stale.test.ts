import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, renameSync } from "node:fs"
import { mkdir, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { refusal } from "../layout/desk.testing"
import { INIT_COMMAND, removeTemporaryFolders, temporaryFolder } from "../layout/load.testing"
import { invoke } from "../tool"
import { context, DRAFTS, todays, tool } from "./ensure.testing"
import { handedGuides } from "./handover"
import { jobPlace } from "./job"
import { draftsDesk } from "./read.testing"

const ACME = { name: "job", project: "Acme" }
const STALE = { code: "stale", message: "The desk changed while it was read. Call again.", details: undefined }

afterEach(removeTemporaryFolders)

/** A signal that replaces the project's folder once the draft is there, so between the folder and its guides. */
function replacingProject(root: string, elsewhere: string): AbortSignal {
  const project = join(root, "Projects/Acme")
  const draft = join(root, DRAFTS, todays("job"))
  let replaced = false
  return Object.defineProperty(new AbortController().signal, "aborted", {
    get() {
      if (!replaced && existsSync(draft)) {
        replaced = true
        renameSync(project, join(elsewhere, "Acme"))
        mkdirSync(project)
      }
      return false
    },
  })
}

describe("desk_draft_ensure and a desk that changes before the guides are handed over", () => {
  test("says in errors that the guides of a folder it made are missing", async () => {
    const { root, file } = await draftsDesk()
    await writeFile(join(root, "AGENTS.md"), "Do the work.\n")
    const signal = replacingProject(root, await temporaryFolder())
    const opened = await invoke(tool, ACME, { ...context(file), signal })
    expect(opened).toMatchObject({
      path: `${DRAFTS}/${todays("job")}`,
      created: true,
      guides: [],
      errors: { guides: `stale: ${STALE.message}` },
    })
  })

  const changes: Record<string, (root: string, outside: string) => Promise<void>> = {
    "the project's folder is another": async (root, outside) => {
      await rename(join(root, "Projects/Acme"), join(outside, "Acme"))
      await mkdir(join(root, "Projects/Acme"))
    },
    "the area's folder is another, the project's the same": async (root, outside) => {
      await rename(join(root, "Projects"), join(outside, "Projects"))
      await mkdir(join(root, "Projects"))
      await rename(join(outside, "Projects/Acme"), join(root, "Projects/Acme"))
    },
  }

  for (const [what, change] of Object.entries(changes)) {
    test(`is stale where ${what}`, async () => {
      const { root, file } = await draftsDesk()
      const place = await jobPlace(ACME, context(file), INIT_COMMAND)
      await expect(handedGuides(place)).resolves.toEqual([])
      await change(root, await temporaryFolder())
      expect(await refusal(handedGuides(place))).toEqual(STALE)
    })
  }
})
