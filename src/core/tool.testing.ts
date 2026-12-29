import { inputJsonSchema, outputJsonSchema, type ToolSpec } from "./tool"

/** The arguments and the fields of a result that a tool leaves without a description, by their paths. */
export function undescribed(tool: ToolSpec): string[] {
  const missing: string[] = []
  const walk = (schema: any, path: string) => {
    for (const [key, property] of Object.entries<any>(schema.properties ?? {})) {
      if (!property.description) missing.push(`${path}${key}`)
      walk(property, `${path}${key}.`)
    }
    if (schema.items) walk(schema.items, path)
  }
  walk(inputJsonSchema(tool), "input.")
  walk(outputJsonSchema(tool), "output.")
  return missing
}
