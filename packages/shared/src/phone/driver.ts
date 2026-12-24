import './marker'

// What the phone's store asks of SQLite, and no more. Two sides implement it: expo-sqlite in the app
// (apps/app/src/phone/expoDriver.ts) and Node's own SQLite for the tests (testing/nodeDriver.ts).

export type SqlValue = string | number | null

export interface Sql {
  run(sql: string, params?: SqlValue[]): Promise<void>
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>
  get<T>(sql: string, params?: SqlValue[]): Promise<T | null>
}

export interface SqlDriver extends Sql {
  /** Commits when `task` resolves, rolls back when it rejects. Only Store calls it, one at a time. */
  transaction<T>(task: () => Promise<T>): Promise<T>
  userVersion(): Promise<number>
  /** Copies the database as it stands, over any copy made before. */
  backup(): Promise<void>
  close(): Promise<void>
}

export interface SqlSource {
  open(): Promise<SqlDriver>
  /** Removes the database and its copy. The database must be closed. */
  remove(): Promise<void>
}
