// Where the figure stands inside the square mascotBuddy picture, as shares of the picture's side:
// the bounds of its opaque pixels, and the middle and width of its feet. Every screen that places
// the buddy reads these, so new art means a new file in assets/brand and new numbers here.
export const MASCOT_FIGURE = {
  left: 0.058,
  right: 0.867,
  top: 0.042,
  bottom: 0.944,
  feetCenter: 0.483,
  feetWidth: 0.451,
} as const

export const MASCOT_FIGURE_W = MASCOT_FIGURE.right - MASCOT_FIGURE.left
export const MASCOT_FIGURE_H = MASCOT_FIGURE.bottom - MASCOT_FIGURE.top

// The same for mascotBuddyLift, whose bounds are the raised barbell's ends and plates.
export const MASCOT_LIFT_FIGURE = {
  left: 0.07,
  right: 0.93,
  top: 0.104,
  bottom: 0.865,
  feetCenter: 0.484,
  feetWidth: 0.37,
} as const
