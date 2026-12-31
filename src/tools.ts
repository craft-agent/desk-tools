import type { ToolSpec } from "./core"
import { draftEnsureTool } from "./core/drafts/ensure"
import { draftReadTool } from "./core/drafts/read"
import { inboxMoveTool } from "./core/filing/move"
import { promoteTool } from "./core/filing/promote"
import { inboxReadTool } from "./core/inbox/read"
import { layoutReadTool } from "./core/layout"
import { projectLinkTool } from "./core/links/link"
import { personDiscardTool } from "./core/people/discard"
import { personEditTool } from "./core/people/edit"
import { personEnsureTool } from "./core/people/ensure"
import { personReadTool } from "./core/people/read"
import { personRestoreTool } from "./core/people/restore"
import { projectEditTool } from "./core/projects/edit"
import { projectEnsureTool } from "./core/projects/ensure"
import { projectReadTool } from "./core/projects/read"
import { trashAddTool } from "./core/trash/add"
import { trashReadTool } from "./core/trash/read"
import { trashRestoreTool } from "./core/trash/restore"
import { INIT_COMMAND, peopleEmptyCommand, trashEmptyCommand } from "./entry/person-command"

/** Every tool spec of the package; entry points register their tools from this list. */
export const ALL_TOOLS: ToolSpec[] = [
  layoutReadTool(INIT_COMMAND),
  draftReadTool(INIT_COMMAND),
  inboxReadTool(INIT_COMMAND),
  draftEnsureTool(INIT_COMMAND),
  promoteTool(INIT_COMMAND),
  inboxMoveTool(INIT_COMMAND),
  trashReadTool(INIT_COMMAND, trashEmptyCommand),
  trashAddTool(INIT_COMMAND, trashEmptyCommand),
  trashRestoreTool(INIT_COMMAND),
  projectReadTool(INIT_COMMAND),
  projectEnsureTool(INIT_COMMAND),
  projectEditTool(INIT_COMMAND),
  projectLinkTool(INIT_COMMAND),
  personReadTool(INIT_COMMAND, peopleEmptyCommand),
  personEnsureTool(INIT_COMMAND),
  personEditTool(INIT_COMMAND),
  personDiscardTool(INIT_COMMAND, peopleEmptyCommand),
  personRestoreTool(INIT_COMMAND),
]
