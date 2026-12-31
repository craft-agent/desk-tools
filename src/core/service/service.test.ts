import { describe, expect, test } from "bun:test"
import { ToolError } from "../errors"
import {
  defaultServiceHost,
  installService,
  serviceStatus,
  serviceWorkingDirectory,
  uninstallService,
  type ServiceHost,
  type ServiceSpec,
} from "./service"
import { mapProgramError } from "./service-types"

describe("service dispatcher", () => {
  const spec: ServiceSpec = {
    id: "io.github.example.tools",
    name: "tidy",
    program: "/bin/node",
    args: [],
    path: "/bin",
    launcher: "example-tools",
    everySeconds: 300,
    description: "Tidies the example",
  }

  test("refuses unsupported platforms with invalid_argument", async () => {
    const host: ServiceHost = {
      platform: "win32",
      home: "C:\\Users\\test",
      uid: 0,
      env: {},
      run: async () => ({ code: 0, stdout: "", stderr: "" }),
    }

    const installError = await installService(spec, host).catch((e: unknown) => e)
    expect(installError).toBeInstanceOf(ToolError)
    expect((installError as ToolError).code).toBe("invalid_argument")
    expect((installError as ToolError).message).toBe("Running the service is supported on macOS and Linux only.")

    const uninstallError = await uninstallService({ id: spec.id, launcher: spec.launcher }, spec.name, host).catch(
      (e: unknown) => e,
    )
    expect((uninstallError as ToolError).code).toBe("invalid_argument")

    const statusError = await serviceStatus(spec.id, spec.name, host).catch((e: unknown) => e)
    expect((statusError as ToolError).code).toBe("invalid_argument")
  })

  test("mapProgramError truncates to 300 characters", () => {
    const longStderr = "x".repeat(350)
    const error = mapProgramError("launchctl", { code: 1, stdout: "", stderr: longStderr })
    expect(error.code).toBe("upstream_error")
    expect(error.message).toBe(`launchctl failed: ${"x".repeat(300)}`)

    const emptyError = mapProgramError("launchctl", { code: 1, stdout: "", stderr: "" })
    expect(emptyError.message).toBe("launchctl failed.")
  })

  test("serviceWorkingDirectory is the directory the service manager starts the service in", () => {
    const host = (platform: NodeJS.Platform): ServiceHost => ({
      platform,
      home: "/home/test",
      uid: 1000,
      env: {},
      run: async () => ({ code: 0, stdout: "", stderr: "" }),
    })

    expect(serviceWorkingDirectory(host("darwin"))).toBe("/")
    expect(serviceWorkingDirectory(host("linux"))).toBe("/home/test")
    expect(() => serviceWorkingDirectory(host("win32"))).toThrow(
      "Running the service is supported on macOS and Linux only.",
    )
  })

  test("defaultServiceHost provides required host properties", () => {
    const host = defaultServiceHost()
    expect(host.platform).toBe(process.platform)
    expect(typeof host.home).toBe("string")
    expect(typeof host.uid).toBe("number")
    expect(typeof host.run).toBe("function")
  })
})
