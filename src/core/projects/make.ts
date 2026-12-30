import { join } from "node:path"
import { deskChanged } from "../layout/desk"
import { folderAt, OWNER_FOLDER_MODE } from "../layout/folders"
import { realDisk } from "../moves/disk"
import { StepErrors } from "../tool"
import type { EnsurePlan } from "./ensure-plan"
import { lookOnDesk } from "./on-desk"
import { appearedError, makeFolder, writeNewRecord } from "./write"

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
  let recordFile = recorded ? record!.file : place.project?.record?.file
  if (record && !recorded) {
    // One that another call has written is there all the same.
    const look = await lookOnDesk(join(place.desk.layout.root, record.file), record.file).catch(() => undefined)
    if (look !== undefined) recordFile = record.file
  }
  return { created: plan.making, made, recordFile, recorded, ...(steps.any && { errors: steps.errors }) }
}
