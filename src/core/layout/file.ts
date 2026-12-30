import { readJsonFile, type JsonReading } from "../json-file"
import { layoutProblem, type LayoutProblem } from "./problems"

/** The most a layout file may hold, so that reading it on every call stays cheap. */
const MAX_LAYOUT_BYTES = 256 * 1024

/** What the layout file holds, what is wrong with its bytes as a problem of the layout. */
export type FileReading = Exclude<JsonReading, { state: "broken" }> | { state: "broken"; problem: LayoutProblem }

export async function readLayoutFile(file: string, signal?: AbortSignal): Promise<FileReading> {
  const reading = await readJsonFile(file, { maxBytes: MAX_LAYOUT_BYTES, followLink: true }, signal)
  if (reading.state !== "broken") return reading
  const { kind, detail } = reading.problem
  return { state: "broken", problem: layoutProblem(kind, [], detail) }
}
