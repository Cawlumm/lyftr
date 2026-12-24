// The Live Activity's JavaScript half, apart from the reducer the session store itself uses
// (utils/remoteActions.ts). Kept out of index.ts so that the web export does not carry it.
export * from './utils/activitySnapshot'
export * from './utils/activitySync'
