import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { installLaunchdService, uninstallLaunchdService } from "./service-launchd"
import { createFakeHost, NOT_FOUND, SPEC } from "./service-launchd.testing"
import type { ExecResult } from "../exec"

const FOUND: ExecResult = { code: 0, stdout: "state = running\n", stderr: "" }

describe("waiting for launchd to let go of the job", () => {
  const service = { id: SPEC.id, launcher: SPEC.launcher }
  const plistRelative = `Library/LaunchAgents/${SPEC.id}.${SPEC.name}.plist`
  const maxPolls = 150

  /** A host whose `print` finds the job for the first `found` polls, or always when `found` is Infinity. */
  function lingeringHost(dir: string, found: number, onPrint: () => void = () => {}) {
    const sleeps: number[] = []
    let prints = 0
    const fake = createFakeHost(dir, {
      sleep: async (ms) => {
        sleeps.push(ms)
      },
      run: async (argv) => {
        if (argv[1] !== "print") return { code: 0, stdout: "", stderr: "" }
        prints++
        onPrint()
        return prints <= found ? FOUND : NOT_FOUND
      },
    })
    return { ...fake, sleeps, prints: () => prints }
  }

  test("install bootstraps only once the job is gone", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      const { host, calls, sleeps } = lingeringHost(dir, 2)

      await installLaunchdService(SPEC, host)

      expect(calls.map((argv) => argv[1])).toEqual(["bootout", "print", "print", "print", "bootstrap"])
      expect(sleeps).toEqual([200, 200])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("install gives up when the job never goes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      const { host, calls, prints } = lingeringHost(dir, Infinity)

      const error = await installLaunchdService(SPEC, host).catch((e: unknown) => e)

      expect((error as { code: string }).code).toBe("upstream_error")
      expect((error as Error).message).toContain("30 seconds")
      expect(calls.some((argv) => argv[1] === "bootstrap")).toBe(false)
      expect(prints()).toBe(maxPolls)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("uninstall deletes the plist only once the job is gone", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      await installLaunchdService(SPEC, createFakeHost(dir).host)
      const plist = join(dir, plistRelative)
      const plistPresentAtPrint: boolean[] = []
      const { host } = lingeringHost(dir, 2, () => {
        plistPresentAtPrint.push(existsSync(plist))
      })

      await uninstallLaunchdService(service, SPEC.name, host)

      expect(plistPresentAtPrint).toEqual([true, true, true])
      expect(existsSync(plist)).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("uninstall that times out leaves the plist and launcher in place", async () => {
    const dir = await mkdtemp(join(tmpdir(), "service-"))
    try {
      await installLaunchdService(SPEC, createFakeHost(dir).host)
      const { host } = lingeringHost(dir, Infinity)

      const error = await uninstallLaunchdService(service, SPEC.name, host).catch((e: unknown) => e)

      expect((error as { code: string }).code).toBe("upstream_error")
      expect(existsSync(join(dir, plistRelative))).toBe(true)
      expect(existsSync(join(dir, `Library/Application Support/${SPEC.id}/${SPEC.launcher}-${SPEC.name}`))).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
