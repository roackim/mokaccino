/** Pure sandbox build helpers shared by the core, tests and window. */
import type { SandboxEntry, SandboxType } from './config'

/** moka's image when a container sandbox names none (`sandbox.DEFAULT_IMAGE`). */
const DEFAULT_IMAGE = 'python:3.12-slim'
/** The build file's name per container runtime (`CONTAINERFILE_NAMES`). */
export const BUILD_FILE_NAMES: Record<'podman' | 'docker', string> = { podman: 'Containerfile', docker: 'Dockerfile' }

export function isContainer(type: SandboxType): type is 'podman' | 'docker' {
  return type === 'podman' || type === 'docker'
}

/** A command as one line for a shell (quoted where needed). */
export function shellLine(argv: string[]): string {
  return argv.map((arg) => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`)).join(' ')
}

/**
 * The command that builds a container sandbox's image (`build_command`),
 * labelled with the sandbox (its old images are found by it); none
 * without one.
 */
export function buildCommand(
  entry: Pick<SandboxEntry, 'name' | 'type' | 'image' | 'dockerfile'>,
  folder: string,
): string[] | undefined {
  if (!isContainer(entry.type) || !entry.image || !entry.dockerfile) return undefined
  const file = entry.dockerfile.startsWith('/') ? entry.dockerfile : `${folder}/${entry.dockerfile}`
  return [entry.type, 'build', '-t', entry.image, '--label', `moka.sandbox=${entry.name}`, '-f', file, file.slice(0, file.lastIndexOf('/')) || '/']
}

/**
 * A new container sandbox's build file (moka's `containerfile_starter`,
 * without its slash commands): moka's default base, which has python3.
 */
export function buildStarter(name: string): string {
  return `# The image of the sandbox ${name}. Saving it does not build the image:
# build it from the Sandboxes panel, or ask the agent.
FROM ${DEFAULT_IMAGE}
# Other bases lack python3, which moka runs its worker with: install it too.
# FROM debian:stable-slim
# RUN apt-get update && apt-get install -y --no-install-recommends python3 \\
#     && rm -rf /var/lib/apt/lists/*

# The project's tools, for example:
# RUN apt-get update && apt-get install -y --no-install-recommends git make
# RUN pip install --no-cache-dir uv

WORKDIR /workspace
`
}
