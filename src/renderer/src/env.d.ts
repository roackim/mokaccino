import type { MokaccinoApi } from '../../preload'

declare global {
  interface Window {
    mokaccino: MokaccinoApi
  }
}
