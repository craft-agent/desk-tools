import { daysThatApply } from "../items/fields"
import { viewItem, type ViewRequest } from "../items/view"
import { openDesk } from "../layout/desk"
import type { ToolContext } from "../tool"
import { describeItem } from "./item"
import { inboxItemAt } from "./places"

export async function viewInboxItem(request: ViewRequest, ctx: ToolContext, initCommand: string) {
  const desk = await openDesk(ctx, initCommand)
  const now = Date.now()
  const entry = await inboxItemAt(desk, request.path, ctx.signal)
  const { measured, fields } = await viewItem("item", entry, request, { layout: desk.layout, signal: ctx.signal })
  const overdueAfter = daysThatApply(undefined, ctx.options, "inbox_wait_days")
  return {
    root: desk.layout.root,
    ...describeItem(entry, measured, now, overdueAfter),
    overdue_after_days: overdueAfter,
    ...fields,
  }
}
