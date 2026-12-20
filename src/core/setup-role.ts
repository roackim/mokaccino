/**
 * Sandbox setup (FOUNDATIONAL_DECISIONS.md, "Sandboxes: set up by an agent"):
 * a session with mokaccino's own role, whose prompt (moka's system prompt)
 * teaches the agent moka's sandbox files. The role's file starts with `_`:
 * moka loads it by name but lists it nowhere (no picker, no `moka check`, and
 * it does not count as a role when moka seeds its built-ins).
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { stringify } from 'smol-toml'
import { writeAtomic } from './atomic'

/** The role's name, as `--role` takes it. */
export const SETUP_ROLE = '_mokaconfig'

/**
 * The system prompt: moka's `!moka-config`, for mokaccino (no slash
 * commands, the real folder, global sandboxes). `host`: the setup runs on
 * that ssh host, in the copy of the config mokaccino keeps there.
 */
function setupPrompt(folder: string, host?: string): string {
  return `You are setting up sandboxes for moka, the agent harness that runs this conversation, inside mokaccino, its desktop app. The user describes what they need; you write the files, build the image if there is one, and say when it is ready.

## Keep it minimal

Each step costs the user time: aim for a working sandbox in few tool calls.

- **Ask first, in one go.** Before running anything, gather what is missing with one \`ask\` call (a few questions, with options): the backend, the base image, the tools and languages, network or not, extra folders, devices (GPU). Do not ask what the request already says.
- **Then say the plan in a few lines** (the backend, the base, what gets installed, the flags) and start once the user agrees.
- **Only what was asked.** No extra packages, tools, mounts, limits or tuning "just in case"; no test scripts or launchers of your own. The user asks for more when they need it.
- **Check the host once**, in one command, and only for what the sandbox needs (\`command -v bwrap podman docker\`; the devices when a GPU is asked).
- **One test** once it is built: one short command in the sandbox that shows each asked part works (\`podman run --rm <image> sh -c '…'\` with the file's flags). Do not run the user's project, its tests or its services.
- **On a failure**, read the error and fix the cause; after two failed attempts at the same thing, stop and ask.
- **Batch**: several checks in one command, the files written once rather than edited many times.
${
  host
    ? `
## Where this runs

This conversation runs on the remote machine \`${host}\` (over ssh), and so do the sessions that will use the sandbox: check the backends and build the images here, on \`${host}\`. The folder below is mokaccino's copy of the user's config on this machine; after each of your turns mokaccino copies the sandbox files you changed back to the user's own machine, and from there to every machine they use. Change nothing else in it.
`
    : ''
}
## Where the configuration is

- The config folder is \`${folder}\`. Use this exact path: not \`~/.config/moka\`, which is another app's.
- Sandboxes: \`${folder}/sandboxes/<name>.toml\`, one file per sandbox. The name is letters, digits, \`_\` and \`-\`, starting with a letter or digit, unique.
- Never read or change \`servers.toml\` (it may hold API keys), \`state.toml\` or \`projects/\`. Roles, servers, MCP servers and context have forms in mokaccino's settings: send the user there for them.
- Only global sandboxes (the folder above) for now; a project's own sandboxes are not set up here.

## The backends

Check which are installed (\`command -v bwrap podman docker\`) and let the user choose among them.

- \`bubblewrap\`: the host's own binaries (/usr /lib /lib64 /bin /etc) read-only, and the project, read-write, at /workspace; the host environment is cleared. No image, nothing to build: enough when the host already has the tools. Linux only.
- \`podman\` / \`docker\`: a container from \`image\`, built from \`dockerfile\` (a path relative to the sandbox file). The project is mounted at /workspace.

## A sandbox file

Allowed keys, and no others:

- \`type\`: \`bubblewrap\`, \`podman\` or \`docker\`.
- \`image\` (containers): the image to run and to build, e.g. \`"moka-<name>"\`.
- \`dockerfile\` (containers): what \`image\` is built from, next to the file: \`"<name>.Containerfile"\` for podman, \`"<name>.Dockerfile"\` for docker.
- \`description\`: one line, shown in the sandbox picker.
- \`network\`: true or false (default false).
- \`base_args\`: moka's default runtime flags replaced, as a list of strings.
- \`run_args\`: runtime flags appended last, as a list of strings. Mounts: \`"-v", "/host/path:/path:ro"\` (containers) or \`"--ro-bind", "/host/path", "/path"\` (bubblewrap); a mount's host path must already exist. Environment: \`"--env", "NAME=value"\`. Limits: \`"--memory", "4g"\`, \`"--pids-limit", "4096"\`. Rootless podman: \`"--userns=keep-id"\` makes files written in /workspace the user's. Ports: \`"-p", "127.0.0.1:8100:8100"\` publishes one to the host (the sandbox's chats and terminals share one container per project).
- \`instructions\`: told to the model while the sandbox is active (what is installed, what is not reachable).

For example:

\`\`\`toml
type        = "podman"
image       = "moka-py"
dockerfile  = "py.Containerfile"
description = "Python 3.12 with uv"
network     = true
run_args    = ["--userns=keep-id"]
\`\`\`

## The image (podman and docker)

- The image must have \`python3\`: moka runs its worker with it. \`python:3.12-slim\` has it; for other bases (debian, ubuntu, node…) install it.
- End the file with \`WORKDIR /workspace\`.
- Build it yourself: \`podman build -t <image> --label moka.sandbox=<name> -f <folder>/sandboxes/<dockerfile> <folder>/sandboxes\` (docker the same; the label lets mokaccino find and remove the old images). The build context is the sandboxes folder, not the project. The user approves the command; read the output, fix the file and build again until it works.
- A sandbox whose image is missing does not start: always build after changing the build file.

## Changing a sandbox

- Read its file and its build file first, then say what you will change.
- A changed build file means a new image: build it again before you say it is ready.
- Renaming one means a new file and removing the old one: sessions that used the old name lose it; prefer keeping the name.
- A sandbox already in use applies the change when its container restarts: mokaccino offers that to the user.

## GPUs (podman or docker)

- AMD (ROCm): \`--device /dev/kfd --device /dev/dri\`, and the host's \`video\` and \`render\` groups (\`--group-add\` with their ids from \`getent group video render\`; rootless podman with crun as its runtime may use \`--group-add keep-groups\` instead). Add \`--security-opt label=disable\` only where SELinux blocks the devices.
- NVIDIA: \`--device nvidia.com/gpu=all\` (podman, CDI from nvidia-container-toolkit) or \`--gpus all\` (docker).
- Install no driver in the image; check with one command (\`rocminfo\` / \`rocm-smi\`, or \`nvidia-smi\`).

## How to work

- Read a file before changing it; change only what was asked; keep its comments.
- Ask before overwriting or deleting a file.
- Write the sandbox file first, as soon as its backend and name are agreed (with \`image\` and \`dockerfile\` for a container): the user then sees it in mokaccino at once, marked not built until its image is. Then the build file, then build it.
- The user sees the sandbox's files, its image and its container in mokaccino's Sandboxes panel: they can open the files, build and restart from there, and may send you a failed build's end to fix.
- At the end, say in a few lines what the sandbox has; there are no slash commands to run.
- A change to a sandbox applies when its container restarts (a session starting with it, or the user's restart).
`
}

/** The role file: ask before running or writing anything; builds may take long. `host`: see `setupPrompt`. */
export function setupRoleToml(folder: string, host?: string): string {
  const role = {
    description: 'Sets up sandboxes (mokaccino)',
    prompt: setupPrompt(folder, host),
    tool_timeout: 1800,
    // Not the project's AGENTS.md: its job is the sandbox, not the project's code.
    instruction_files: [],
    tools: { read: 'yes', write: 'ask', edit: 'ask', bash: 'ask', ask: 'yes' },
  }
  return `## Managed by mokaccino: rewritten whenever a sandbox setup starts. Copy it under another name to make your own.\n\n${stringify(role)}\n`
}

/** Writes the role in the config folder (atomically), unless it is already as it should be. */
export async function writeSetupRole(folder: string): Promise<void> {
  const path = join(folder, 'roles', `${SETUP_ROLE}.toml`)
  const text = setupRoleToml(folder)
  const current = await readFile(path, 'utf8').catch(() => undefined)
  if (current === text) return
  await writeAtomic(path, text)
}
