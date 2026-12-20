/**
 * What each machine says about the sandboxes (FOUNDATIONAL_DECISIONS.md,
 * 2026-12-15, "Sandboxes, redesigned"): its backends, and each sandbox's
 * image there (built or not, its size, when it was built, whether its
 * build file changed since). Asked when a sandbox is first shown, then
 * again when something may have changed it (a build, moka's config).
 */
import { createStore, reconcile } from 'solid-js/store'
import { SANDBOX_TYPES, type OldImage, type SandboxEntry, type SandboxImage, type SandboxMachine, type SandboxType } from '../../shared'
import { buildCommand, shellLine } from '../../shared/sandbox-view'
import { api } from './api'
import { loaded } from './moka-config'
import { errorText } from './notices'
import { sizeText } from './views'

/** What each machine said, or is saying. */
type Asked = (SandboxMachine & { loading?: boolean }) | { loading: true }
const [machines, setMachines] = createStore<Record<string, Asked>>({})
const requests = new Map<string, number>()

/** Asks `host` which backends it has and which images are built; `quiet`: what it said stays shown meanwhile. */
export function askMachine(host: string, quiet = false): void {
  const request = (requests.get(host) ?? 0) + 1
  requests.set(host, request)
  if (!quiet || !machines[host]) setMachines(host, { loading: true })
  api
    .sandboxMachine(host)
    .then((machine) => {
      if (requests.get(host) === request) setMachines(host, reconcile(machine))
    })
    .catch((failure: Error) => {
      if (requests.get(host) !== request) return
      setMachines(
        host,
        reconcile({
          loading: false,
          backends: { bubblewrap: false, podman: false, docker: false },
          images: {},
          error: errorText(failure),
        }),
      )
    })
}

/** Asks `host` once (again if it failed): a view that shows its sandboxes calls it. */
export function knowMachine(host: string): void {
  const said = machines[host]
  if (!said || ('error' in said && said.error)) askMachine(host)
}

/** Asks again every machine already asked (an image may have been built: a build, the agent). */
export function askMachinesAgain(): void {
  for (const host of Object.keys(machines)) askMachine(host, true)
}

/** What `host` said, once it answered. */
const machineOf = (host: string): SandboxMachine | undefined => {
  const said = machines[host]
  return said && !said.loading && 'backends' in said && !said.error ? said : undefined
}

/** `name`'s image on `host`: as moka lists it; null: none to build (bubblewrap); undefined: not known (yet). */
export const imageOf = (host: string, name: string): SandboxImage | null | undefined => {
  const machine = machineOf(host)
  return machine && name in machine.images ? machine.images[name] : undefined
}

/** The backend a new sandbox starts with: the setting's, else the first installed here (podman, docker, then bubblewrap). */
export function firstBackend(chosen: '' | SandboxType = ''): SandboxType {
  if (chosen) return chosen
  const here = machineOf('local')
  return (here && (['podman', 'docker', 'bubblewrap'] as const).find((type) => here.backends[type])) || SANDBOX_TYPES[0]
}

/** The command that builds `sandbox`'s image on `host`, as a shell line; none: nothing to build, or the folder unknown. */
export function buildLine(sandbox: SandboxEntry, host: string): string | undefined {
  const folder = host === 'local' ? loaded()?.folder : machineOf(host)?.folder
  if (!folder) return undefined
  const relative = sandbox.scope === 'global' ? 'sandboxes' : `projects/${sandbox.project}/sandboxes`
  const argv = buildCommand(sandbox, `${folder}/${relative}`)
  return argv && shellLine(argv)
}

// -- the images rebuilds left behind ----------------------------------------

const [old, setOld] = createStore<Record<string, OldImage[]>>({})
const listing = new Map<string, Promise<void>>()
const attempted = new Set<string>()

/** Lists again the images `host`'s rebuilds left behind (`moka sandbox prune --dry-run`). */
export function listOldImages(host: string): Promise<void> {
  attempted.add(host)
  const now = listing.get(host)
  if (now) return now
  const next = api
    .pruneImages(host, null, true)
    .then(({ images }) => void setOld(host, reconcile(images)))
    .catch(() => undefined)
    .finally(() => listing.delete(host))
  listing.set(host, next)
  return next
}

/** The old images on `host` (of `sandbox`, else all); listed once, when first asked. */
export function oldImages(host: string, sandbox?: string): OldImage[] {
  if (!attempted.has(host) && !listing.has(host)) void listOldImages(host)
  const all = old[host] ?? []
  return sandbox === undefined ? all : all.filter((one) => one.sandbox === sandbox)
}

/** Removes the old images of `sandbox` (null: all) on `host`; how many went. */
export async function removeOldImages(host: string, sandbox: string | null): Promise<number> {
  const { removed } = await api.pruneImages(host, sandbox, false)
  await listOldImages(host)
  return removed.length
}

/** The size of these images together, as people read it. */
export const imagesSize = (images: OldImage[]): string => sizeText(images.reduce((sum, one) => sum + (one.size ?? 0), 0))
