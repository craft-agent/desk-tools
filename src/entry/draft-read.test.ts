import { afterEach, describe, expect, test } from "bun:test"
import { deskOf, removeTemporaryFolders } from "../core/layout/load.testing"
import { listThroughEntries } from "./read.testing"

const DAYS = 30

afterEach(removeTemporaryFolders)

const { commandLine, plugin } = listThroughEntries("desk_draft_read")

const ENTRIES: Record<string, (file: string) => Promise<unknown>> = {
  "a flag": (file) => commandLine(["--layout-file", file, "--draft-idle-days", String(DAYS)], {}),
  "a variable": (file) => commandLine([], { DESK_TOOLS_LAYOUT_FILE: file, DESK_TOOLS_DRAFT_IDLE_DAYS: String(DAYS) }),
  "a plugin option": (file) => plugin({ layout_file: file, draft_idle_days: DAYS }),
}

describe("draft_idle_days", () => {
  test.each(Object.entries(ENTRIES))("reaches desk_draft_read as %s", async (_name, entry) => {
    const { file } = await deskOf([], ["drafts/20260401-job"])
    expect(await entry(file)).toMatchObject({ idle_after_days: DAYS, totals: { drafts: 1, idle: 0 } })
  })
})
