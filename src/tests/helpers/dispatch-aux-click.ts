const MIDDLE_MOUSE_BUTTON = 1
const SECONDARY_MOUSE_BUTTON = 2

/** Middle-button auxclick for React `onAuxClick` — `fireEvent.auxClick` is not available in our RTL version. */
export function dispatchAuxClick(element: Element) {
  dispatchAuxClickWithButton(element, MIDDLE_MOUSE_BUTTON)
}

export function dispatchSecondaryButtonAuxClick(element: Element) {
  dispatchAuxClickWithButton(element, SECONDARY_MOUSE_BUTTON)
}

function dispatchAuxClickWithButton(element: Element, button: number) {
  element.dispatchEvent(
    new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: button })
  )
}
