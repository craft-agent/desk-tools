/** The longest the name of a job may be in that of its draft's folder. */
const MAX_JOB_NAME_LENGTH = 60

/** The name of a job: lowercase letters and digits with single hyphens between them. */
const JOB_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** A draft's folder is named for the day its job started and for the job. */
const DRAFT_NAME_PATTERN = /^(\d{4})(\d{2})(\d{2})-(.+)$/

/** `started` is the day as `YYYY-MM-DD`. */
export type DraftName = { started: string; job: string }

/** Whether the calendar has the day: a date rolls one that it does not have over into another. */
function isDay(day: string): boolean {
  const time = Date.parse(`${day}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(day)
}

/** What the name of a draft's folder says, or `undefined` for a name of another form. */
export function readDraftName(name: string): DraftName | undefined {
  const parts = DRAFT_NAME_PATTERN.exec(name)
  if (parts === null) return undefined
  const [, year, month, date, job = ""] = parts
  const started = `${year}-${month}-${date}`
  if (!isDay(started) || job.length > MAX_JOB_NAME_LENGTH || !JOB_NAME_PATTERN.test(job)) return undefined
  return { started, job }
}
