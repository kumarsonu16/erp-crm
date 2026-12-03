import type { components } from '@/api/schema'

export type Issue = components['schemas']['Issue']

/** Issues reported against exactly this field (e.g. `lines[0].quantity`). */
export function issuesFor(issues: Issue[], field: string): Issue[] {
  return issues.filter((i) => i.field === field)
}
