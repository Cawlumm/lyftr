// Whether anything asked for something during this sitting, so that nothing else asks on top of it.
let asked = false

export const noteAsked = () => { asked = true }

/** Read once, when the sitting ends. */
export function takeAsked(): boolean {
  const was = asked
  asked = false
  return was
}

// The goal pop-up came in this opening of the app: the year review waits for the next one.
let popup = false

export const notePopup = () => { popup = true }
export const popupShown = () => popup

// A goal's own way to the Pro page was taken in this opening of the app: it does not come by itself too.
let goalPro = false

export const noteGoalPro = () => { goalPro = true }
export const goalProSeen = () => goalPro
