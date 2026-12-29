import { daysThatApply } from "../items/fields"
import { viewItem, type ViewRequest } from "../items/view"
import { openDesk } from "../layout/desk"
import type { ToolContext } from "../tool"
import { describeDraft } from "./draft"
import { draftAt } from "./places"

export async function viewDraft(request: ViewRequest, ctx: ToolContext, initCommand: string) {
  const desk = await openDesk(ctx, initCommand)
  const now = Date.now()
  const entry = await draftAt(desk, request.path, ctx.signal)
  const { measured, fields } = await viewItem("draft", entry, request, { layout: desk.layout, signal: ctx.signal })
  const idleAfter = daysThatApply(undefined, ctx.options, "draft_idle_days")
  return {
    root: desk.layout.root,
    ...describeDraft(entry, measured, now, idleAfter),
    idle_after_days: idleAfter,
    ...fields,
  }
}
