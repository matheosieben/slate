/** Board management (server/boardAdmin.ts): details, trash and the events open tabs react to. */

/** Every management request carries this header; with the origin check it keeps other sites out. */
export const BOARD_ADMIN_HEADER = 'x-slate-boards'
/** Open tabs of a renamed or deleted board leave it: `{ name, to? }`. */
export const BOARD_REMOVED = 'slate:board-removed'
/** The default board can be duplicated, never renamed or deleted. */
export const PROTECTED_BOARDS = ['brand']

export type BoardInfo = {
  name: string
  updatedAt: string
  /** Board file plus its images in `assets/<board>/`. */
  bytes: number
  images: number
  /** Pinterest boards that sync into it. */
  sources: number
  protected: boolean
}

export type BoardTrashEntry = { id: string; name: string; deletedAt: string; images: number; sources: number }

export type BoardAdminState = { boards: BoardInfo[]; trash: BoardTrashEntry[] }

export type BoardDeleted = { id: string; name: string; images: number; kept: string[]; sources: number }
