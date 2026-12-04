import { parseSerials } from './parseSerials'

describe('parseSerials', () => {
  it('parses_scanner_input', () => {
    const text = '  abc 123 \n\n\r\nSN-2, 123456789012345\nSN-3\t 987654321098765 \n   \nSN-4,\n'
    expect(parseSerials(text)).toEqual([
      { serial: 'abc 123' },
      { serial: 'SN-2', imei: '123456789012345' },
      { serial: 'SN-3', imei: '987654321098765' },
      { serial: 'SN-4' },
    ])
  })
  it('empty_input_gives_nothing', () => {
    expect(parseSerials(' \n\n')).toEqual([])
  })
})
