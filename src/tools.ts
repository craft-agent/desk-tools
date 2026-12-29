import type { ToolSpec } from "./core"
import { layoutReadTool } from "./core/layout"
import { INIT_COMMAND } from "./entry/person-command"

/** Every tool spec of the package; entry points register their tools from this list. */
export const ALL_TOOLS: ToolSpec[] = [layoutReadTool(INIT_COMMAND)]
