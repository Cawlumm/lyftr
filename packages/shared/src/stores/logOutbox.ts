import type { StoreApi, UseBoundStore } from 'zustand'
import * as types from '../types'
import { StorageAdapter } from '../storage'
import { idempotentLogs } from '../hooks/useServerInfo'
import { createOutbox, type OutboxDeps, type OutboxKind, type OutboxStore } from './outbox'

// Weigh-ins and food logs waiting for the server. A queue of its own, not the workout one: a
// build that only knows `workout.create` drops every other kind when it reads its key, so a
// tab still on an older bundle would delete these.
export const LOG_OUTBOX_KEY = 'lyftr_log_outbox'

export type LogOutboxDeps = OutboxDeps<types.LogOutboxEntry>
export type LogOutboxStore = OutboxStore<types.LogOutboxEntry>

// The payload's client_id is what the server dedups on; an entry whose own id differs would
// remove or replay the wrong row, so it is unreadable.
const text = (v: unknown) => typeof v === 'string' && v !== ''

// The instant the person logged it; the day it is filed under is `payload.logged_on`.
const loggedAt = (e: types.LogOutboxEntry) => Date.parse(String(e.payload.logged_at ?? e.queued_at))

const weightKind: OutboxKind<types.LogOutboxEntry> = {
  kind: 'weight.log',
  extra: (val, p) =>
    typeof p.weight === 'number' && text(p.logged_on) && text(p.logged_at) && p.client_id === val.client_id ? {} : null,
  at: loggedAt,
  // POST /weight is one row per day already: a resend rewrites the same row.
  idempotent: () => true,
  // One weigh-in per day: a newer pending save for the same day replaces the older one.
  supersedes: (next, prior) => next.payload.logged_on === prior.payload.logged_on,
}

const foodKind: OutboxKind<types.LogOutboxEntry> = {
  kind: 'food.log',
  extra: (val, p) => (text(p.name) && text(p.logged_on) && text(p.logged_at) && p.client_id === val.client_id ? {} : null),
  at: loggedAt,
  idempotent: idempotentLogs,
}

export function createLogOutbox(storage: StorageAdapter, deps: LogOutboxDeps) {
  return createOutbox<types.LogOutboxEntry>(storage, deps, {
    key: LOG_OUTBOX_KEY,
    kinds: [weightKind, foodKind],
  }) as UseBoundStore<StoreApi<LogOutboxStore>>
}
