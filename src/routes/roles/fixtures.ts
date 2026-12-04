const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export', 'download'] as const
const LABELS = ['View', 'Create', 'Edit', 'Delete', 'Approve', 'Export', 'Download']

const section = (module: string, label: string, group: 'in_use' | 'coming_soon') => ({
  module,
  label,
  group,
  actions: ACTIONS.map((a) => `${module}.${a}`),
})

export const catalog = {
  actions: ACTIONS.map((code, i) => ({ code, label: LABELS[i] })),
  sections: [
    section('vendors', 'Vendors', 'in_use'),
    section('purchases', 'Purchases', 'in_use'),
    section('sales', 'Sales', 'coming_soon'),
    section('gst', 'GST', 'coming_soon'),
  ],
}

export const allCodes = catalog.sections.flatMap((s) => s.actions)

export const customRole = {
  id: 'r-custom',
  name: 'Accountant',
  description: 'Books and ledgers',
  is_system: false,
  permissions: ['vendors.view'],
  user_count: 0,
  held_by_me: false,
}
export const systemRole = {
  id: 'r-system',
  name: 'Purchase Manager',
  description: 'Seeded',
  is_system: true,
  permissions: ['vendors.view', 'purchases.view'],
  user_count: 3,
  held_by_me: false,
}
export const superAdmin = {
  id: 'r-super',
  name: 'Super Admin',
  description: 'Everything',
  is_system: true,
  permissions: [],
  user_count: 1,
  held_by_me: false,
}
