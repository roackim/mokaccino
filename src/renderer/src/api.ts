/**
 * The preload's API (`window.mokaccino`), as the window calls it: each
 * argument unwrapped first. What the window sends is often a store's
 * proxy (a session's project, its settings), which the context bridge
 * cannot copy; unwrapped, it is the plain data under it. Every call to the
 * rest of the app goes through here.
 */
import { unwrap } from 'solid-js/store'
import type { MokaccinoApi } from '../../preload'

// A copy, not a Proxy: the bridged object is frozen, and a Proxy must give its own values back.
export const api = Object.fromEntries(
  Object.entries(window.mokaccino).map(([key, value]) => [
    key,
    typeof value === 'function' ? (...args: unknown[]) => (value as (...given: unknown[]) => unknown)(...args.map((arg) => unwrap(arg))) : value,
  ]),
) as MokaccinoApi
