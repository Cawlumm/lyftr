// Who answers: the server, or the phone's own data (docs/guides/phone.md). The screens keep
// calling the same functions; `switchBackend` is the one place that decides where a call goes.
import type { LyftrClient, ServerInfo } from './client'
import type { User } from './types'

// Every call the phone has to answer. `api` and `authAPI` talk to a server by definition. A
// function added to the client is a type error here until the phone answers it too.
export type Backend = Omit<LyftrClient, 'api' | 'authAPI'>

/** The phone's own data, as the app is given it. Null on the web, which has none. */
export interface Phone {
  /** Opens the database. Null: no person here yet. */
  find(): Promise<{ user: User; inUse: boolean } | null>
  /** Makes the person, or takes up the one that is here. */
  start(): Promise<User>
  /** Keeps the data and marks it as not in use. */
  rest(): Promise<void>
  /** Removes everything. */
  erase(): Promise<void>
  backend(hooks: { onHistoryChanged: (workoutId?: number) => void }): Backend
  info: ServerInfo
}

type Groups = Record<string, Record<string, (...args: unknown[]) => unknown>>

// An object of the client's own shape. Each method asks `phone()` when it is called, not when it
// was taken, and the objects stay plain and writable: the app replaces the two `delete`s.
export function switchBackend(server: LyftrClient, phone: () => Backend | null): LyftrClient {
  const { api, authAPI, ...groups } = server
  const switched = Object.fromEntries(Object.entries(groups as unknown as Groups).map(([group, methods]) => [
    group,
    Object.fromEntries(Object.keys(methods).map((name) => [
      name,
      (...args: unknown[]) => ((phone() ?? server) as unknown as Groups)[group][name](...args),
    ])),
  ]))
  return { api, authAPI, ...switched } as unknown as LyftrClient
}

// A refusal by the phone, in the shape of the server's, so that apiErrorMessage, isNotFound and
// outboxVerdict read it unchanged. `code` is one of the server's; `phone` says whose words it needs.
export function phoneError(status: number, code: string, params?: Record<string, unknown>) {
  return Object.assign(new Error(code), { response: { status, data: { error: code, code, params }, phone: true } })
}
