// Node 26.13.1 renamed the synchronous constructor. The pinned declarations
// expose only its earlier name. Both names refer to the same native class.
import 'node:sqlite';
declare module 'node:sqlite' {
  export const Database: typeof DatabaseSync;
}
