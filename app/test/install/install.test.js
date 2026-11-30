// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { execFile } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { createServer } from 'node:http'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { arch, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launcherEntry } from '../../electron/src/appImage.js'
import { UPDATE_KEYS } from '../../electron/src/updateKeys.js'
import { signUpdates } from '../../electron/scripts/sign-updates.js'

/** The script inksprite.io/install serves. */
const SCRIPT = fileURLToPath(new URL('../../../docs/public/install', import.meta.url))

/** This computer's names, as the script and the release give them. */
const IMAGE = arch() === 'arm64' ? 'arm64' : 'x86_64'
const UPDATE = arch() === 'arm64' ? 'latest-linux-arm64.yml' : 'latest-linux.yml'
const BUILD = `inksprite-0.2.0-linux-${IMAGE}.AppImage`

/** The entry electron-builder packs into the AppImage. */
const PACKED = `[Desktop Entry]
Name=inksprite
Exec=AppRun --no-sandbox %U
Terminal=false
Type=Application
Icon=inksprite
StartupWMClass=inksprite
Comment=A writing app with AI built in
Categories=Office;
`

/**
 * A stand-in AppImage: a script that answers --appimage-extract as the real
 * runtime does, into ./squashfs-root, with the packed entry and an icon.
 */
const APPIMAGE = `#!/bin/sh
[ "$1" = --appimage-extract ] || exit 0
mkdir -p squashfs-root/usr/share/icons/hicolor/512x512/apps
case "$2" in
  *.png) printf png > squashfs-root/usr/share/icons/hicolor/512x512/apps/inksprite.png ;;
  inksprite.desktop) cat > squashfs-root/inksprite.desktop <<'EOF'
${PACKED}EOF
  ;;
esac
`

/** A key pair, in PEM, as the release's is. */
const pair = () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  return {
    private: privateKey.export({ type: 'sec1', format: 'pem' }),
    public: publicKey.export({ type: 'spki', format: 'pem' }),
  }
}

/** The key the made-up release is signed with, a spare, and somebody else's. */
const ours = pair()
const spare = pair()
const stranger = pair()

/**
 * A build's signature as the release workflow writes it, by the script that
 * writes it there, so that what the install script reads is what is made.
 *
 * @param {string} name - The build's, in the release
 * @param {Buffer} bytes
 * @param {object} [as]
 * @param {string} [as.key] - The private key to sign with
 * @param {string} [as.version]
 * @returns {Promise<string>}
 */
async function signatureOf(name, bytes, { key = ours.private, version = '0.2.0' } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'install-sign-'))
  try {
    await writeFile(join(folder, name), bytes)
    const { publicKey } = { publicKey: [ours, spare, stranger].find(each => each.private === key) }
    await signUpdates(folder, { key, keys: [publicKey.public], version })
    return await readFile(join(folder, `${name}.sig`), 'utf8')
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** What the made-up release serves, by name. */
const files = new Map()
let server
let releases

/** The release's update file, listing `name` with `bytes`'s SHA-512. */
const updateFile = (name, bytes) =>
  `version: 0.2.0\nfiles:\n  - url: ${name}\n    sha512: ${createHash('sha512').update(bytes).digest('base64')}\n    size: ${bytes.length}\n`

beforeAll(async () => {
  server = createServer((request, response) => {
    const body = files.get(decodeURIComponent(request.url.slice(1)))
    response.writeHead(body === undefined ? 404 : 200)
    response.end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  releases = `http://127.0.0.1:${server.address().port}`
})

afterAll(() => new Promise(resolve => server.close(resolve)))

let root
let home

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'install-'))
  home = join(root, 'home')
  await mkdir(home)
  files.clear()
  files.set(BUILD, Buffer.from(APPIMAGE))
  files.set(UPDATE, updateFile(BUILD, Buffer.from(APPIMAGE)))
  files.set(`${BUILD}.sig`, await signatureOf(BUILD, Buffer.from(APPIMAGE)))
})

afterEach(() => rm(root, { recursive: true, force: true }))

/** Run the script with these options; resolves to its exit code and output. */
const install = (args = [], env = {}) =>
  new Promise(resolve =>
    execFile(
      'sh',
      [SCRIPT, ...args],
      {
        env: {
          PATH: process.env.PATH,
          HOME: home,
          INKSPRITE_RELEASES: releases,
          INKSPRITE_KEYS: `${ours.public}${spare.public}`,
          ...env,
        },
      },
      (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })
    )
  )

/** Where a program is on this system's PATH, or null. */
const which = tool =>
  new Promise(resolve =>
    execFile('sh', ['-c', `command -v ${tool}`], (error, stdout) =>
      resolve(error ? null : stdout.trim())
    )
  )

const exists = file =>
  stat(file).then(
    () => true,
    () => false
  )

describe.runIf(process.platform === 'linux')('the install script, on Linux', () => {
  it('installs the AppImage under its plain name, in the launcher with its icon', async () => {
    const { code, stdout } = await install(['--appimage'])
    expect(code).toBe(0)
    const file = join(home, 'Applications', `inksprite-linux-${IMAGE}.AppImage`)
    expect(await readFile(file, 'utf8')).toBe(APPIMAGE)
    expect((await stat(file)).mode & 0o111).not.toBe(0)
    expect(stdout).toContain(`Done. inksprite is now installed in ${join(home, 'Applications')}.`)
    expect(
      await readFile(join(home, '.local/share/icons/hicolor/512x512/apps/inksprite.png'), 'utf8')
    ).toBe('png')
    // The same entry the app writes on each start, so its first finds nothing to change.
    expect(await readFile(join(home, '.local/share/applications/inksprite.desktop'), 'utf8')).toBe(
      launcherEntry(PACKED, file)
    )
  })

  it('quotes a folder with a space, a quote and a dollar sign as the app does', async () => {
    const dir = join(root, 'My "Apps" $HOME')
    expect((await install(['--appimage'], { INKSPRITE_DIR: dir })).code).toBe(0)
    const file = join(dir, `inksprite-linux-${IMAGE}.AppImage`)
    expect(await readFile(join(home, '.local/share/applications/inksprite.desktop'), 'utf8')).toBe(
      launcherEntry(PACKED, file)
    )
  })

  it("installs nothing from a download that isn't the file the release lists", async () => {
    files.set(BUILD, Buffer.from(`${APPIMAGE}# changed\n`))
    const { code, stderr } = await install(['--appimage'])
    expect(code).toBe(1)
    expect(stderr).toContain("isn't the file the release lists, so nothing was installed.")
    expect(await exists(join(home, 'Applications'))).toBe(false)
  })

  it('says so when the release has no build for the computer', async () => {
    files.set(UPDATE, updateFile('inksprite-0.2.0-linux-other.AppImage', Buffer.from('x')))
    const { code, stderr } = await install(['--appimage'])
    expect(code).toBe(1)
    expect(stderr).toContain('The latest release has no AppImage for this computer.')
  })

  it('installs nothing when the release lists no SHA-512 for the build', async () => {
    files.set(UPDATE, `version: 0.2.0\nfiles:\n  - url: ${BUILD}\n    size: 1\n`)
    const { code, stderr } = await install(['--appimage'])
    expect(code).toBe(1)
    expect(stderr).toContain('The release lists no SHA-512 for')
    expect(await exists(join(home, 'Applications'))).toBe(false)
  })

  it('installs nothing on a system with no tool to check the download', async () => {
    // Everything the script runs, but sha512sum and shasum.
    const bin = join(root, 'bin')
    await mkdir(bin)
    const tools = ['sh', 'curl', 'awk', 'sed', 'mktemp', 'rm', 'mkdir', 'chmod', 'mv', 'cp', 'cat']
    tools.push('od', 'tr', 'base64', 'uname', 'basename', 'dirname', 'id', 'env', 'openssl')
    for (const tool of tools) {
      const found = await which(tool)
      if (found) await symlink(found, join(bin, tool))
    }
    const { code, stderr } = await install(['--appimage'], { PATH: bin })
    expect(code).toBe(1)
    expect(stderr).toContain('needs sha512sum or shasum')
    expect(await exists(join(home, 'Applications'))).toBe(false)
  })

  it('downloads nothing on a system with no openssl to check whose the build is', async () => {
    const bin = join(root, 'bin')
    await mkdir(bin)
    const tools = ['sh', 'curl', 'awk', 'sed', 'mktemp', 'rm', 'mkdir', 'chmod', 'mv', 'cp', 'cat']
    tools.push('od', 'tr', 'base64', 'uname', 'basename', 'dirname', 'id', 'env', 'sha512sum')
    for (const tool of tools) {
      const found = await which(tool)
      if (found) await symlink(found, join(bin, tool))
    }
    const { code, stdout, stderr } = await install(['--appimage'], { PATH: bin })
    expect(code).toBe(1)
    expect(stderr).toContain('needs openssl')
    expect(stdout).not.toContain('Downloading')
    expect(await exists(join(home, 'Applications'))).toBe(false)
  })

  describe('checking the build is ours', () => {
    /** Nothing was installed, and the script said this. */
    const refused = async said => {
      const { code, stderr } = await install(['--appimage'])
      expect(stderr).toContain(said)
      expect(code).toBe(1)
      expect(await exists(join(home, 'Applications'))).toBe(false)
    }

    it('installs nothing whose signature it can’t get', async () => {
      files.delete(`${BUILD}.sig`)
      await refused(`The signature for ${BUILD} couldn't be downloaded, so nothing was installed.`)
    })

    it('installs nothing signed with a key that isn’t ours', async () => {
      const bytes = Buffer.from(APPIMAGE)
      files.set(`${BUILD}.sig`, await signatureOf(BUILD, bytes, { key: stranger.private }))
      await refused(`${BUILD} isn't signed as ours, so nothing was installed.`)
    })

    it('installs a build signed with the spare key', async () => {
      const bytes = Buffer.from(APPIMAGE)
      files.set(`${BUILD}.sig`, await signatureOf(BUILD, bytes, { key: spare.private }))
      expect((await install(['--appimage'])).code).toBe(0)
    })

    // Whoever can put a file in a release can put its SHA-512 in the
    // release's list too. The signature is what they can't make.
    it('installs nothing from a build changed along with the release’s list of it', async () => {
      const changed = Buffer.from(`${APPIMAGE}# changed\n`)
      files.set(BUILD, changed)
      files.set(UPDATE, updateFile(BUILD, changed))
      await refused(`${BUILD} doesn't match its signature, so nothing was installed.`)
    })

    it('installs nothing from an old build of ours served as the new one', async () => {
      const old = Buffer.from(`${APPIMAGE}# an old version\n`)
      files.set(BUILD, old)
      files.set(UPDATE, updateFile(BUILD, old))
      files.set(`${BUILD}.sig`, await signatureOf(BUILD, old, { version: '0.1.0' }))
      await refused(`${BUILD}'s signature is for another build, so nothing was installed.`)
    })

    it('installs nothing from another computer’s build served under this one’s name', async () => {
      const other = 'inksprite-0.2.0-linux-other.AppImage'
      const bytes = Buffer.from(APPIMAGE)
      files.set(`${BUILD}.sig`, await signatureOf(other, bytes))
      await refused(`${BUILD}'s signature is for another build, so nothing was installed.`)
    })

    it('installs nothing once what a signature says is changed', async () => {
      const signature = JSON.parse(files.get(`${BUILD}.sig`))
      const changed = Buffer.from(`${APPIMAGE}# changed\n`)
      files.set(BUILD, changed)
      files.set(UPDATE, updateFile(BUILD, changed))
      // The changed build's hash written into the signature, which no longer signs it.
      signature.sha512 = createHash('sha512').update(changed).digest('base64')
      files.set(`${BUILD}.sig`, `${JSON.stringify(signature, null, 2)}\n`)
      await refused(`${BUILD} isn't signed as ours, so nothing was installed.`)
    })

    it('installs nothing from a signature that is no signature', async () => {
      for (const written of ['', '<html>Not Found</html>', '{"version": "0.2.0"}', 'null']) {
        files.set(`${BUILD}.sig`, written)
        await refused(`${BUILD} isn't signed as ours, so nothing was installed.`)
      }
    })

    it('goes by its own keys unless it is given others, and they refuse a test’s', async () => {
      // The keys in the script are the app's, and a test's key isn't one.
      const { code, stderr } = await install(['--appimage'], { INKSPRITE_KEYS: '' })
      expect(code).toBe(1)
      expect(stderr).toContain("isn't signed as ours")
    })
  })

  describe('a build’s name, which is the release’s word', () => {
    const ENDING = `-linux-${IMAGE}.AppImage`

    it('is refused before anything is downloaded, where no build of ours is named so', async () => {
      const planted = join(tmpdir(), `planted-${process.pid}${ENDING}`)
      for (const name of [
        // Out of the folder the script works in.
        `../planted-${process.pid}${ENDING}`,
        `/tmp/planted-${process.pid}${ENDING}`,
        // Two addresses to curl, and a different one for the signature.
        `inksprite-{a,b}${ENDING}`,
        `inksprite#${ENDING}`,
        `inksprite?x=${ENDING}`,
        // Written to the terminal as it stands.
        `inksprite\u001b[2J${ENDING}`,
        `inksprite$(id)${ENDING}`,
        `.hidden${ENDING}`,
      ]) {
        const bytes = Buffer.from(APPIMAGE)
        files.clear()
        files.set(UPDATE, updateFile(name, bytes))
        files.set(name, bytes)
        files.set(name.replace('../', ''), bytes)
        const { code, stdout, stderr } = await install(['--appimage'])

        expect(code, name).toBe(1)
        expect(stderr, name).toContain(
          "The release lists a build under a name that isn't one of ours, so nothing was installed."
        )
        // Not the name itself, which could say anything to a terminal.
        expect(stdout + stderr, name).not.toContain('planted')
        expect(stdout, name).not.toContain('Downloading')
        expect(await exists(planted), name).toBe(false)
        expect(await exists(join(home, 'Applications')), name).toBe(false)
      }
    })

    it('is taken as every build of ours is named', async () => {
      const { code, stdout } = await install(['--appimage'])
      expect(code).toBe(0)
      expect(stdout).toContain(`Downloading ${BUILD}...`)
    })
  })

  it("says so when the release can't be reached", async () => {
    files.clear()
    const { code, stderr } = await install(['--appimage'])
    expect(code).toBe(1)
    expect(stderr).toContain("The latest release couldn't be found.")
  })

  it('removes the AppImage, its entry and its icon, and leaves the projects', async () => {
    await install(['--appimage'])
    const projects = join(home, '.config/inksprite/Projects')
    await mkdir(projects, { recursive: true })
    const { code, stdout } = await install(['--uninstall'])
    expect(code).toBe(0)
    expect(stdout).toContain('Your projects and settings are left where they are.')
    expect(await exists(join(home, 'Applications', `inksprite-linux-${IMAGE}.AppImage`))).toBe(
      false
    )
    expect(await exists(join(home, '.local/share/applications/inksprite.desktop'))).toBe(false)
    expect(await exists(join(home, '.local/share/icons/hicolor/512x512/apps/inksprite.png'))).toBe(
      false
    )
    expect(await exists(projects)).toBe(true)
  })

  it("refuses an option it doesn't have", async () => {
    const { code, stderr } = await install(['--everything'])
    expect(code).toBe(1)
    expect(stderr).toContain("--everything isn't one of this script's options")
  })
})

/**
 * A folder of stand-ins for a Mac's own tools, ahead of this system's: uname
 * says it's a Mac, ditto unpacks an app, and codesign answers as told,
 * leaving what it was asked in `asked`.
 *
 * @param {string} folder
 * @param {number} codesign - codesign's exit status
 * @param {string} [unpacked] - What ditto does with the folder it unpacks
 *   into (`$4`): an app, unless a test says otherwise
 */
async function macTools(
  folder,
  codesign,
  unpacked = 'mkdir -p "$4/inksprite.app" && echo new > "$4/inksprite.app/version"'
) {
  const tools = {
    uname: 'case "$1" in -s) echo Darwin ;; -m) echo arm64 ;; esac',
    sysctl: 'echo 0',
    pgrep: 'exit 1',
    ditto: unpacked,
    codesign: `printf '%s\\n' "$@" > "${folder}/asked"; exit ${codesign}`,
  }
  await mkdir(folder, { recursive: true })
  for (const [name, body] of Object.entries(tools)) {
    await writeFile(join(folder, name), `#!/bin/sh\n${body}\n`)
    await chmod(join(folder, name), 0o755)
  }
}

describe.runIf(process.platform === 'linux')('the install script, on a Mac', () => {
  const ZIP = 'inksprite-0.2.0-mac-arm64.zip'
  const onAMac = () => ({ PATH: `${join(root, 'mac')}:${process.env.PATH}` })

  beforeEach(() => {
    files.set(ZIP, Buffer.from('a zip'))
    files.set('latest-mac.yml', updateFile(ZIP, Buffer.from('a zip')))
  })

  it('installs the app once codesign says it is whole and our team’s', async () => {
    await macTools(join(root, 'mac'), 0)
    const { code, stdout } = await install([], onAMac())
    expect(code).toBe(0)
    expect(stdout).toContain(`Done. inksprite is now installed in ${join(home, 'Applications')}.`)
    expect(await readFile(join(home, 'Applications/inksprite.app/version'), 'utf8')).toBe('new\n')

    const asked = (await readFile(join(root, 'mac/asked'), 'utf8')).trim().split('\n')
    const team = (await readFile(SCRIPT, 'utf8')).match(/^TEAM=(\w{10})$/m)[1]
    expect(asked.slice(0, 3)).toEqual(['--verify', '--deep', '--strict'])
    // The requirement as codesign takes one written out: after an equals sign.
    expect(asked[3]).toBe(`-R=anchor apple generic and certificate leaf[subject.OU] = "${team}"`)
    expect(asked[4]).toMatch(/\/app\/inksprite\.app$/)
  })

  it('installs nothing codesign refuses, and leaves the app that is there', async () => {
    const installed = join(home, 'Applications/inksprite.app')
    await mkdir(installed, { recursive: true })
    await writeFile(join(installed, 'version'), 'old\n')
    // 1 for a signature that isn't whole, 3 for one that isn't our team's.
    for (const status of [1, 3]) {
      await macTools(join(root, 'mac'), status)
      const { code, stderr } = await install([], onAMac())
      expect(code).toBe(1)
      expect(stderr).toContain(`${ZIP} isn't signed as ours, so nothing was installed.`)
      expect(await readFile(join(installed, 'version'), 'utf8')).toBe('old\n')
    }
  })
})

describe.runIf(process.platform === 'linux')('the install script, on a Mac, and a link', () => {
  const ZIP = 'inksprite-0.2.0-mac-arm64.zip'

  it('takes no link for the app, though what it leads to is ours', async () => {
    files.set(ZIP, Buffer.from('a zip'))
    files.set('latest-mac.yml', updateFile(ZIP, Buffer.from('a zip')))
    // The app that is installed, which is ours, and codesign would say so.
    const installed = join(home, 'Applications/inksprite.app')
    await mkdir(installed, { recursive: true })
    await writeFile(join(installed, 'version'), 'old\n')
    // A zip that unpacks to a link to it where the app should be.
    await macTools(join(root, 'mac'), 0, `mkdir -p "$4" && ln -s "${installed}" "$4/inksprite.app"`)

    const { code, stderr } = await install([], {
      PATH: `${join(root, 'mac')}:${process.env.PATH}`,
    })

    expect(code).toBe(1)
    expect(stderr).toContain(`${ZIP} isn't signed as ours, so nothing was installed.`)
    // codesign was never asked about it, and the app that was there still is.
    expect(await exists(join(root, 'mac/asked'))).toBe(false)
    expect(await readFile(join(installed, 'version'), 'utf8')).toBe('old\n')
  })

  it('takes no link for the app’s contents either', async () => {
    files.set(ZIP, Buffer.from('a zip'))
    files.set('latest-mac.yml', updateFile(ZIP, Buffer.from('a zip')))
    const installed = join(home, 'Applications/inksprite.app')
    await mkdir(join(installed, 'Contents'), { recursive: true })
    await writeFile(join(installed, 'Contents/version'), 'old\n')
    // A zip that unpacks to an app that is a folder, whose contents are the
    // installed app's own.
    await macTools(
      join(root, 'mac'),
      0,
      `mkdir -p "$4/inksprite.app" && ln -s "${installed}/Contents" "$4/inksprite.app/Contents"`
    )

    const { code, stderr } = await install([], {
      PATH: `${join(root, 'mac')}:${process.env.PATH}`,
    })

    expect(code).toBe(1)
    expect(stderr).toContain(`${ZIP} isn't signed as ours, so nothing was installed.`)
    expect(await exists(join(root, 'mac/asked'))).toBe(false)
    expect(await readFile(join(installed, 'Contents/version'), 'utf8')).toBe('old\n')
  })
})

describe('what the install script is built with', () => {
  it('has the keys the app checks its updates against, in the same order', async () => {
    const script = await readFile(SCRIPT, 'utf8')
    const keys = script.match(/^KEYS='([^']+)'$/m)[1]
    expect(keys).toBe(UPDATE_KEYS.map(key => key.trim()).join('\n'))
  })
})
