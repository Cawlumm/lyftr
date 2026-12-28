import { resetCodeOf } from './resetCode'

it.each([
  ['ABCDE-12345', 'ABCDE-12345'], ['abcde-12345', 'ABCDE-12345'], ['abcde12345', 'ABCDE-12345'], [' ab cde – 123 45\n', 'ABCDE-12345'],
  ['123 456', '123456'], ['ABCD', 'ABCD'], ['', ''],
])('reads %j as %j', (typed, code) => expect(resetCodeOf(typed)).toBe(code))
