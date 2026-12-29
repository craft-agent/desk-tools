/** The longest the name of a job may be in that of its draft's folder. */
export const MAX_JOB_NAME_LENGTH = 60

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

/** Whether a text is the name of a job, as the folder of its draft can hold it. */
export function isJobName(name: string): boolean {
  return name.length <= MAX_JOB_NAME_LENGTH && JOB_NAME_PATTERN.test(name)
}

/** A name of a job made of the letters and digits of a text, accents dropped; `undefined` where it has none. */
export function proposedJobName(text: string): string | undefined {
  const plain = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  const words = plain.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  const name = words.slice(0, MAX_JOB_NAME_LENGTH).replace(/-$/, "")
  return name === "" ? undefined : name
}

/** What the name of a draft's folder says, or `undefined` for a name of another form. */
export function readDraftName(name: string): DraftName | undefined {
  const parts = DRAFT_NAME_PATTERN.exec(name)
  if (parts === null) return undefined
  const [, year, month, date, job = ""] = parts
  const started = `${year}-${month}-${date}`
  if (!isDay(started) || !isJobName(job)) return undefined
  return { started, job }
}

/** The day of a time by the machine's own calendar, as `YYYY-MM-DD`. */
export function localDay(time: Date): string {
  const twoDigits = (part: number) => String(part).padStart(2, "0")
  return `${time.getFullYear()}-${twoDigits(time.getMonth() + 1)}-${twoDigits(time.getDate())}`
}

/** The name of the folder of a job's draft that started on a day given as `YYYY-MM-DD`. */
export function draftFolderName(started: string, job: string): string {
  return `${started.replaceAll("-", "")}-${job}`
}
