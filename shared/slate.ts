export const DEFAULT_BOARD = 'brand'
export const BOARD_CHANGED = 'slate:board-changed'
export const BOARD_NAME_PATTERN = '[a-z0-9][a-z0-9_\\-]{0,63}'
const boardName = new RegExp(`^${BOARD_NAME_PATTERN}$`)

export function isBoardName(name: string) {
  return boardName.test(name)
}
