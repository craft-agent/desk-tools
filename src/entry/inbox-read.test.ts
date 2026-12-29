import { afterEach, describe, expect, test } from "bun:test"
import { deskOf, removeTemporaryFolders } from "../core/layout/load.testing"
import { listThroughEntries } from "./read.testing"

const DAYS = 30

afterEach(removeTemporaryFolders)

const { commandLine, plugin } = listThroughEntries("desk_inbox_read")

const ENTRIES: Record<string, (file: string) => Promise<unknown>> = {
  "a flag": (file) => commandLine(["--layout-file", file, "--inbox-wait-days", String(DAYS)], {}),
  "a variable": (file) => commandLine([], { DESK_TOOLS_LAYOUT_FILE: file, DESK_TOOLS_INBOX_WAIT_DAYS: String(DAYS) }),
  "a plugin option": (file) => plugin({ layout_file: file, inbox_wait_days: DAYS }),
}

describe("inbox_wait_days", () => {
  test.each(Object.entries(ENTRIES))("reaches desk_inbox_read as %s", async (_name, entry) => {
    const { file } = await deskOf([], ["inbox/mail/letter"])
    expect(await entry(file)).toMatchObject({ overdue_after_days: DAYS, totals: { items: 1, overdue: 0 } })
  })
})
