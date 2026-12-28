/** The code from a reset mail (ABCDE-12345) as it was typed or pasted: spaces, small letters and the
 *  dash do not matter. An older server's six digits come out as they are. */
export const resetCodeOf = (typed: string): string => {
  const code = typed.toUpperCase().replace(/[^0-9A-Z]/g, '')
  return code.length === 10 ? `${code.slice(0, 5)}-${code.slice(5)}` : code
}
