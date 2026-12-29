// Sidebar geometry shared by the viewer and its tests.

// Below this width the sidebar cannot be docked next to the document and is
// shown only as an explicit full-width drawer.
export const NARROW_SIDEBAR_COLUMNS = 60

export const SIDEBAR_WIDTH_MIN = 20
export const SIDEBAR_WIDTH_MAX = 36

// The docked sidebar width is clamp(20, floor(cols * 0.28), 36) columns.
export function sidebarWidthFor(cols: number): number {
  return Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, Math.floor(cols * 0.28)))
}
