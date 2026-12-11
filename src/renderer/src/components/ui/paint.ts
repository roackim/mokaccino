import { createRenderEffect } from 'solid-js'

/** Sets one style property from `value` while the element lives (the CSP allows no style attribute); none: unset. */
export function paint(element: HTMLElement, property: string, value: () => string | undefined): void {
  createRenderEffect(() => {
    const color = value()
    if (color) element.style.setProperty(property, color)
    else element.style.removeProperty(property)
  })
}
