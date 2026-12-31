import { afterEach, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { INIT_COMMAND, removeTemporaryFolders } from "../core/layout/load.testing"
import { personDiscardTool } from "../core/people/discard"
import { boxes, editing, letGo, versionDesk } from "../core/people/version.testing"
import { writeCalls } from "../core/projects/calls.testing"
import { peopleEmptyCommand } from "../entry/person-command"
import { trash } from "./trash.testing"

afterEach(removeTemporaryFolders)

const discarding = writeCalls(personDiscardTool(INIT_COMMAND, peopleEmptyCommand))

/** The arguments of the `trash` command that a sentence of an answer ends in, as a shell reads them. */
function argumentsIn(sentence: string): string[] {
  const words = sentence.slice(sentence.indexOf(" trash empty") + " trash ".length)
  return execFileSync("/bin/sh", ["-c", `printf '%s\\0' ${words}`], { encoding: "utf8" })
    .split("\0")
    .slice(0, -1)
}

test.each(["jane-doe", `Jane "JD" O'Neil; $HOME`, "=jane", "--check"])(
  "the command that a discard names deletes what is left of the record %j and no other",
  async (person) => {
    const { root, file } = await versionDesk({ [person]: { names: ["Jane Doe"] }, sam: { names: ["Sam Roe"] } })
    await editing.call(file, { person, add_notes: ["Writes late."] })
    await letGo(file, "sam")
    const { to_free_space } = await discarding.call(file, { person })
    const argv = argumentsIn(to_free_space)
    const done = await trash(argv, { answer: "2" })
    expect(done.stdout).toContain("Deleted 2 items")
    expect([done.code, (await boxes(root)).length]).toEqual([0, 1])
  },
)
