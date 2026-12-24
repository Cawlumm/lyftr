import '@lyftr/shared/src/phone/marker'
import type { SqlSource, SqlValue } from '@lyftr/shared/src/phone/driver'

// The phone's database on expo-sqlite (shared/src/phone/driver.ts). The module is asked for when the
// database is first opened: with the phone switch off, nothing native of it is ever touched.
const sqlite = () => require('expo-sqlite') as typeof import('expo-sqlite')

const NAME = 'lyftr.db'
const COPY = 'lyftr-before-upgrade.db'
// A database nothing could open, kept in case someone can.
const ASIDE = 'lyftr-broken.db'

const open = (name: string) => sqlite().openDatabaseAsync(name, { useNewConnection: true })

// Removes a database, or what stands in its place.
const discard = async (name: string) => {
  // Opened first: deleting a file that is not there is an error, and a read finishes off the journal of
  // a save the app was killed in, which holds what is to be removed too. A damaged file may fail here.
  await open(name)
    .then(async (db) => {
      await db.getFirstAsync('PRAGMA user_version').catch(() => {})
      await db.closeAsync()
    })
    .catch(() => {})
  await sqlite().deleteDatabaseAsync(name)
}

export const expoSource: SqlSource = {
  open: async () => {
    const db = await open(NAME)
    // iOS alone flushes no further than the disk's own cache without it; SQLite elsewhere ignores it.
    await db.execAsync('PRAGMA fullfsync = ON')
    return {
      run: async (sql: string, params: SqlValue[] = []) => { await db.runAsync(sql, params) },
      all: <T>(sql: string, params: SqlValue[] = []) => db.getAllAsync<T>(sql, params),
      get: <T>(sql: string, params: SqlValue[] = []) => db.getFirstAsync<T>(sql, params),
      // Not expo's "exclusive" one, which opens a second connection: the store already does one job
      // at a time, so nothing can come between.
      transaction: async <T>(task: () => Promise<T>) => {
        let result!: T
        await db.withTransactionAsync(async () => { result = await task() })
        return result
      },
      userVersion: async () => (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))!.user_version,
      backup: async () => {
        // A damaged older copy would take no backup, and with that stop every upgrade from now on.
        await discard(COPY)
        const copy = await open(COPY)
        try {
          await sqlite().backupDatabaseAsync({ sourceDatabase: db, destDatabase: copy })
        } finally {
          await copy.closeAsync()
        }
      },
      close: () => db.closeAsync(),
    }
  },
  // Moved, not opened. What goes with the database goes along, or it would be read into the new one.
  setAside: async () => {
    const { File } = require('expo-file-system') as typeof import('expo-file-system')
    const dir = sqlite().defaultDatabaseDirectory as string
    const at = (name: string) => new File(dir.startsWith('file:') ? dir : `file://${dir}`, name)
    for (const suffix of ['', '-journal', '-wal', '-shm']) {
      const file = at(NAME + suffix)
      if (!file.exists) continue
      const aside = at(ASIDE + suffix)
      if (aside.exists) aside.delete()
      await file.move(aside)
    }
  },
  // The copy first: killed between the two, the person is still there, never a full copy beside nobody.
  remove: async () => {
    await discard(COPY)
    await discard(ASIDE)
    await discard(NAME)
  },
}
