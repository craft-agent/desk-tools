import { draftsDesk, put } from "../drafts/read.testing"
import { readCalls } from "../items/read.testing"
import { INIT_COMMAND } from "../layout/load.testing"
import { inboxReadTool } from "./read"

export const tool = inboxReadTool(INIT_COMMAND)

export const { list, view } = readCalls(tool)

export const pathsOf = (result: Record<string, any>): string[] => result.items.map(({ path }: any) => path)

/** The desk of the drafts tests with an inbox that holds these folders. */
export const inboxDesk = (folders: string[] = []) => draftsDesk(["inbox", ...folders])

export const PHOTOS = "inbox/chat/photos"
export const LETTER = "inbox/mail/letter.eml"
export const LOOSE = "inbox/loose.pdf"

/** Items of two sources and a loose one, beside a source that has sent nothing and a draft. */
export async function threeItems() {
  const desk = await inboxDesk(["inbox/web"])
  await put(desk.root, `${PHOTOS}/a`, 20, 40)
  await put(desk.root, `${PHOTOS}/b`, 30, 1)
  await put(desk.root, LETTER, 100, 9)
  await put(desk.root, LOOSE, 7, 3)
  await put(desk.root, "drafts/20260401-job/a", 1, 500)
  return desk
}
