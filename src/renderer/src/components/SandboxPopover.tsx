/**
 * The shield after a project's name, opened (FOUNDATIONAL_DECISIONS.md,
 * 2026-12-15): what the project runs in (switched here), that sandbox's
 * three steps and what needs doing, and its tab a click away. Gone with a
 * click elsewhere, Escape, or the window losing focus.
 */
import { onCleanup, onMount } from 'solid-js'
import type { Project } from '../../../shared'
import type { SandboxApp } from '../sandbox-app'
import { RunsIn } from './SandboxPanel'

export function SandboxPopover(props: { app: SandboxApp; project: Project; x: number; y: number; onClose: () => void }) {
  let box!: HTMLDivElement
  onMount(() => {
    const { width, height } = box.getBoundingClientRect()
    box.style.left = `${Math.max(4, Math.min(props.x, window.innerWidth - width - 4))}px`
    box.style.top = `${Math.max(4, Math.min(props.y, window.innerHeight - height - 4))}px`
    const outside = (event: Event) => {
      // A menu or a dialog it opened (a select's list is the browser's): left alone.
      const target = event.target as Element | null
      if (!box.contains(target) && !target?.closest?.('[role="menu"], [role="dialog"], [role="alertdialog"]')) props.onClose()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      props.onClose()
    }
    const close = () => props.onClose()
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', key)
    window.addEventListener('blur', close)
    onCleanup(() => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', key)
      window.removeEventListener('blur', close)
    })
  })
  return (
    <div
      ref={box}
      role="dialog"
      aria-label="The project's sandbox"
      class="pop fixed z-40 max-h-[calc(100vh-16px)] w-[360px] overflow-y-auto rounded-box border border-edge bg-panel p-3 shadow-xl shadow-black"
    >
      <RunsIn app={props.app} project={props.project} onFile={() => props.onClose()} />
    </div>
  )
}
