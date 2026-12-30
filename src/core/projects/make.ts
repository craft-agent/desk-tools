import { join, posix } from "node:path"
import { deskChanged } from "../layout/desk"
import { folderAt, OWNER_FOLDER_MODE } from "../layout/folders"
import { realDisk } from "../moves/disk"
import { appearedError, makeFolder, writeNewRecord } from "../records/write"
import { StepErrors } from "../tool"
import type { EnsurePlan } from "./ensure-plan"
import type { KnownProject } from "./known"
import { judgeRecord, readRecordFile } from "./record"

/** The mode of a folder that is made in a project: its owner's alone where the project is restricted. */
const modeOf = ({ place }: EnsurePlan) => (place.audience === "restricted" ? OWNER_FOLDER_MODE : undefined)

/** Makes the project's folder by a step that fails where the name is taken, in the area that was found. */
async function makeProjectFolder(plan: EnsurePlan): Promise<void> {
  const { area, name, path } = plan.place
  if ((await folderAt(area.path)) !== area.id) throw deskChanged()
  if (!(await makeFolder(join(area.path, name), modeOf(plan), path))) throw appearedError(path)
}

/** Makes the required folders in a project that is still the one that was found or made. */
async function makeRequired(plan: EnsurePlan, made: string[]): Promise<void> {
  const { area, name, path, folder } = plan.place
  const dir = join(area.path, name)
  const id = folder?.id ?? (await folderAt(dir))
  for (const required of plan.missing) {
    if (id === undefined || (await folderAt(dir)) !== id) throw deskChanged()
    const at = join(dir, required)
    const inProject = `${path}/${required}`
    if (await makeFolder(at, modeOf(plan), inProject)) made.push(inProject)
    else if ((await folderAt(at)) === undefined) throw appearedError(inProject)
  }
}

/** The record that lies where a call was to write one and did not, such as one that another call has written. */
async function recordThere(root: string, file: string): Promise<KnownProject["record"]> {
  const inArea = posix.dirname(file)
  // A folder of the records that has become a link or a file leads to nobody's record.
  for (const path of [posix.dirname(inArea), inArea]) {
    if ((await folderAt(join(root, path))) === undefined) return undefined
  }
  const reading = await readRecordFile(join(root, file))
  return reading.state === "missing" ? undefined : { file, reading }
}

/** The record of the project as a call leaves it. */
async function recordAfter({ place, record }: EnsurePlan, recorded: boolean): Promise<KnownProject["record"]> {
  if (record === undefined) return place.project?.record
  if (recorded) return { file: record.file, reading: judgeRecord(record.text, JSON.parse(record.text)) }
  return recordThere(place.desk.layout.root, record.file)
}

/**
 * Does what a plan says, the record last. Once a folder is made, a later step
 * that fails is told under `errors` and does not take the result with it.
 */
export async function makeProject(plan: EnsurePlan) {
  const { place, record } = plan
  const made: string[] = []
  const steps = new StepErrors()
  const attempt = async (step: string, run: () => Promise<void>) => {
    try {
      await run()
    } catch (error) {
      if (made.length === 0) throw error
      await steps.record(step, () => Promise.reject(error))
    }
  }

  if (plan.making) {
    await makeProjectFolder(plan)
    made.push(place.path)
  }
  await attempt("folders", () => makeRequired(plan, made))
  let recorded = false
  if (record) {
    await attempt("record", async () => {
      await writeNewRecord(realDisk, record.home, record.file, record.text, made)
      recorded = true
    })
  }
  return {
    created: plan.making,
    made,
    record: await recordAfter(plan, recorded),
    recorded,
    ...(steps.any && { errors: steps.errors }),
  }
}
