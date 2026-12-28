// Only native builds carry the phone's data. Every module of the two phone folders imports this, so
// one that reaches the web export brings the string CI greps for (phoneBundle.guard.test.ts).
export const PHONE_ONLY = 'lyftr-phone-only'
