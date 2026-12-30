import { describe, expect, test } from "bun:test"
import { defaultLayoutFile } from "./layout-file"
import { INIT_COMMAND, peopleEmptyCommand, trashEmptyCommand } from "./person-command"
import { PROJECT_PROFILE } from "./profile"

describe("the command that empties the trash", () => {
  const env = { HOME: "/home/someone" }
  const command = INIT_COMMAND.replace(/ init$/, " trash empty")

  test("names no layout file where it is the default", () => {
    expect(trashEmptyCommand(defaultLayoutFile(env, PROJECT_PROFILE), env)).toBe(command)
  })

  test("names another one as a shell reads it", () => {
    expect(trashEmptyCommand("/srv/my desk/layout.json", env)).toBe(
      `${command} --layout-file '/srv/my desk/layout.json'`,
    )
  })

  test("has the clearance that the records of people need", () => {
    expect(peopleEmptyCommand(defaultLayoutFile(env, PROJECT_PROFILE), env)).toBe(`${command} --clearance restricted`)
  })
})
