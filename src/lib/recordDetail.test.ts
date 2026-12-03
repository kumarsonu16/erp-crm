import { diffFields, loadErrorMessage, LoadError } from './recordDetail'

const keys = ['name', 'hsn', 'gst'] as const
const base = { name: 'A', hsn: '1', gst: '18.00' }
const equal = (k: string, a: string, b: string) => (k === 'gst' ? Number(a) === Number(b) : a === b)

describe('diffFields', () => {
  it('unchanged_gives_empty', () => {
    expect(diffFields({ ...base }, base, { keys, equal })).toEqual({})
  })
  it('cleared_nullable_is_null', () => {
    expect(diffFields({ ...base, hsn: '  ' }, base, { keys, nullable: ['hsn'] })).toEqual({ hsn: null })
  })
  it('cleared_non_nullable_sends_empty', () => {
    expect(diffFields({ ...base, name: '' }, base, { keys })).toEqual({ name: '' })
  })
  it('numeric_equal_is_no_change', () => {
    expect(diffFields({ ...base, gst: '18' }, base, { keys, equal })).toEqual({})
    expect(diffFields({ ...base, gst: '12' }, base, { keys, equal })).toEqual({ gst: '12' })
  })
  it('custom_normalise_applies_to_both_sides', () => {
    const normalise = (_k: string, v: string) => v.replace(/\s+/g, '').toUpperCase()
    expect(diffFields({ ...base, name: ' a ' }, base, { keys, normalise })).toEqual({})
  })
})

describe('loadErrorMessage', () => {
  it('maps_status', () => {
    expect(loadErrorMessage(new LoadError(404), 'vendor')).toBe('Vendor not found')
    expect(loadErrorMessage(new LoadError(403), 'product')).toBe("You don't have access to this product")
    expect(loadErrorMessage(new LoadError(500), 'vendor')).toBe('Could not load vendor. Refresh to try again.')
    expect(loadErrorMessage(new Error('x'), 'vendor')).toBe('Could not load vendor. Refresh to try again.')
  })
})
