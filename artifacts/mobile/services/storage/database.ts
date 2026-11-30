// TypeScript's generic resolver uses this browser-safe implementation. Metro
// selects database.native.ts on phones and database.web.ts in the browser.
export * from './database.shared';
