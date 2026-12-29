import { afterEach, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { cli, json } from "../cli/testing"
import { deskOf, removeTemporaryFolders } from "../core/layout/load.testing"
import { nativeTool } from "./native.testing"
import { PROJECT_PROFILE } from "./profile"
import { PACKAGE_TOOLS } from "./tools"

const TOOL = "desk_layout_read"
const ARGS = { method: "check" }
const MOST = 500

afterEach(removeTemporaryFolders)

async function commandLine(flags: string[], env: Record<string, string>): Promise<unknown> {
  const options = { specs: PACKAGE_TOOLS, profile: PROJECT_PROFILE, env }
  return json(await cli(["run", TOOL, "--cwd", "/", ...flags], JSON.stringify(ARGS), options)).result
}

const ENTRIES: Record<string, (file: string) => Promise<unknown>> = {
  "a flag": (file) => commandLine(["--layout-file", file, "--guide-max-chars", String(MOST)], {}),
  "a variable": (file) => commandLine([], { DESK_TOOLS_LAYOUT_FILE: file, DESK_TOOLS_GUIDE_MAX_CHARS: String(MOST) }),
  "a plugin option": async (file) => (await nativeTool(TOOL, { layout_file: file, guide_max_chars: MOST })).run(ARGS),
}

describe("guide_max_chars", () => {
  test.each(Object.entries(ENTRIES))("reaches desk_layout_read as %s", async (_name, entry) => {
    const { root, file } = await deskOf([])
    await writeFile(join(root, "AGENTS.md"), "a".repeat(MOST + 1))
    expect(await entry(file)).toMatchObject({
      guide_max_chars: MOST,
      places: [{ path: ".", guide_findings: [{ kind: "too_long" }] }],
    })
  })
})
