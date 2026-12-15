/**
 * Space kept between bottom actions and the system navigation bar, on top of
 * useSafeAreaInsets().bottom. Android draws edge to edge, so without the inset the
 * 3-button bar or gesture handle covers anything placed at the bottom of a stack screen.
 * Screens inside the tabs need no inset: the tab bar already accounts for it.
 */
export const BOTTOM_CLEARANCE = 12;
