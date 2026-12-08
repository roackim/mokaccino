/**
 * Tries a remote host by hand, before the app has remote projects (PLAN.md,
 * phase 11): mokaccino's own moka installed there, your moka config sent
 * (mokaccino's folder, `~/.config/mokaccino/moka`), your keys from your
 * login shell, as the app does.
 *
 *     npm run moka                                  # the bundle sent to the host
 *     scripts/try-remote.sh <host> [folder] [message]
 *
 * 1. reaches the host, installs moka if needed, sends the config;
 * 2. lists the folders in `folder` (default: the host's home);
 * 3. lists the models moka sees from `folder` there (your servers, your keys);
 * 4. with a message: one turn with moka's default model in `folder` (it costs
 *    tokens). Tool calls that ask are denied, questions dismissed.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { RemoteMoka } from '../src/core/remote'
import { mokaConfigDir } from '../src/core/moka-config'
import { loginShellEnv, withShellEnv } from '../src/core/shell-env'
import { Session } from '../src/core/session'

const [host, folder = '~', message] = process.argv.slice(2)
if (!host) {
  console.error('usage: scripts/try-remote.sh <host> [folder] [message]')
  process.exit(2)
}

const config = mokaConfigDir(process.env['XDG_CONFIG_HOME'] || join(homedir(), '.config'))
const env = { ...withShellEnv(process.env, await loginShellEnv()), MOKA_CONFIG_DIR: config }
// MOKACCINO_SSH: another ssh (`test/fake-ssh`, with FAKE_SSH_HOME) to try this script itself.
const ssh = process.env['MOKACCINO_SSH']?.split(' ')
const moka = new RemoteMoka({ host, bundle: join(process.cwd(), 'build', 'moka'), env, ssh })
const step = (text: string) => console.log(`\n== ${text}`)

try {
  step(`reaching ${host} (moka installed if needed, config sent from ${config})`)
  let time = Date.now()
  await moka.ready()
  console.log(`ok in ${Date.now() - time} ms, home: ${moka.home}`)

  step(`folders in ${folder}`)
  time = Date.now()
  const { path, folders } = await moka.folders(folder)
  console.log(`${path} (${Date.now() - time} ms)`)
  for (const name of folders) console.log(`  ${name}/`)

  step(`models moka sees from ${path}`)
  const { items, error } = await moka.list(['models'], path)
  for (const item of items as { server: string; name: string; default?: boolean }[]) {
    console.log(`  ${item.server} / ${item.name}${item.default ? '   (default)' : ''}`)
  }
  if (error) console.log(`  moka says: ${error}`)

  if (message) {
    step(`one turn in ${path}: ${message}`)
    const session = new Session({ moka, cwd: path })
    session.on('event', ({ event }) => {
      if (event.type === 'Ready') console.log(`[${event.server} / ${event.model}, role ${event.role}, sandbox ${event.sandbox}]`)
      else if (event.type === 'Token') process.stdout.write(event.text)
      else if (event.type === 'ToolStarted') console.log(`\n[tool ${event.name}]`)
      else if (event.type === 'PermissionRequest' && !event.auto) void session.deny(event.id, 'only trying the host')
      else if (event.type === 'Questions') void session.answer(null)
      else if (event.type === 'Failure') console.log(`\n[failure] ${event.message}`)
    })
    await session.start()
    const ended = new Promise<string>((resolve) =>
      session.on('event', ({ event }) => event.type === 'TurnEnded' && resolve(event.outcome)),
    )
    await session.prompt(message)
    console.log(`\n[turn ${await ended}]`)
    await session.close()
  }
} catch (error) {
  console.error(`\nfailed: ${(error as Error).message}`)
  process.exitCode = 1
} finally {
  moka.close()
}
