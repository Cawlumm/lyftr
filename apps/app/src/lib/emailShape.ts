// Same intent as the web's <input type=email required>: a lightweight shape check,
// not RFC validation — the server has the final say.
const EMAIL_RE = /^\S+@\S+\.\S+$/
export const looksLikeEmail = (typed: string) => EMAIL_RE.test(typed.trim())
