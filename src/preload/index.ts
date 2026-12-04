/**
 * The window's only door to the rest of the app. It stays narrow: each entry
 * is one intent or one subscription, checked again by the core.
 */
import { contextBridge } from 'electron'

const api = {}

export type MokaccinoApi = typeof api

contextBridge.exposeInMainWorld('mokaccino', api)
