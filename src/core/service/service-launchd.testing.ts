import type { ExecResult } from "../exec"
import type { ServiceHost, ServiceSpec } from "./service-types"

/** Fixtures the launchd tests share. */

export const LAUNCHER = "example-tools"

export const NOT_FOUND: ExecResult = { code: 113, stdout: "", stderr: "Could not find service" }

export const SPEC: ServiceSpec = {
  id: "io.github.example.tools",
  name: "tidy",
  program: "/bin/node",
  args: ["cli.js", "tidy"],
  path: "/bin",
  launcher: LAUNCHER,
  everySeconds: 300,
  description: "Tidies the example",
}

export function createFakeHost(
  home: string,
  overrides: Partial<ServiceHost> = {},
): {
  host: ServiceHost
  calls: string[][]
} {
  const calls: string[][] = []
  const customRun = overrides.run
  const host: ServiceHost = {
    platform: "darwin",
    home,
    uid: 501,
    env: { PATH: "/usr/bin:/bin" },
    sleep: async () => {},
    ...overrides,
    run: async (argv: string[]): Promise<ExecResult> => {
      calls.push(argv)
      if (customRun) return customRun(argv)
      if (argv[1] === "print") return NOT_FOUND
      return { code: 0, stdout: "", stderr: "" }
    },
  }
  return { host, calls }
}
