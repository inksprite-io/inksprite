import { describe, expect, it } from 'vitest'
import {
  BUILDS,
  CARDS,
  INSTALL,
  SIGNING_KEY,
  detect,
  linkTo,
  offered,
  pick,
  verifying,
} from '../../../docs/src/downloads.js'

const SAFARI_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
const CHROME_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const EDGE_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0'
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'
const FIREFOX_PI = 'Mozilla/5.0 (X11; Linux aarch64; rv:140.0) Gecko/20100101 Firefox/140.0'
const CHROMEBOOK =
  'Mozilla/5.0 (X11; CrOS x86_64 16002.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const ANDROID =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

const fileFor = browser => pick(detect(browser))?.file ?? null
const build = file => BUILDS.find(each => each.file === file)

describe('the download page', () => {
  it("gives a Mac Apple silicon's build when the browser can't tell", () => {
    expect(fileFor({ userAgent: SAFARI_MAC })).toBe('inksprite-mac-arm64.dmg')
  })

  it("gives an Intel Mac Intel's build when Chrome says so", () => {
    const hints = { platform: 'macOS', architecture: 'x86' }
    expect(fileFor({ userAgent: CHROME_MAC, hints })).toBe('inksprite-mac-x64.dmg')
    expect(
      fileFor({ userAgent: CHROME_MAC, hints: { platform: 'macOS', architecture: 'arm' } })
    ).toBe('inksprite-mac-arm64.dmg')
  })

  it("gives Windows x64's installer, and ARM's where Edge says ARM", () => {
    expect(fileFor({ userAgent: EDGE_WINDOWS })).toBe('inksprite-win-x64.exe')
    expect(
      fileFor({ userAgent: EDGE_WINDOWS, hints: { platform: 'Windows', architecture: 'arm' } })
    ).toBe('inksprite-win-arm64.exe')
  })

  it('gives Linux the .deb for its processor, a Chromebook among them', () => {
    expect(fileFor({ userAgent: FIREFOX_LINUX })).toBe('inksprite-linux-amd64.deb')
    expect(fileFor({ userAgent: FIREFOX_PI })).toBe('inksprite-linux-arm64.deb')
    expect(fileFor({ userAgent: CHROMEBOOK })).toBe('inksprite-linux-amd64.deb')
  })

  it('gives a phone or an iPad nothing to download', () => {
    expect(fileFor({ userAgent: ANDROID })).toBeNull()
    expect(
      fileFor({ userAgent: ANDROID, hints: { platform: 'Android', architecture: 'arm' } })
    ).toBeNull()
    expect(fileFor({ userAgent: IPHONE })).toBeNull()
    // An iPad's Safari says it's a Mac; its touch screen says otherwise.
    expect(fileFor({ userAgent: SAFARI_MAC, maxTouchPoints: 5 })).toBeNull()
  })

  it("links each build to the latest release's copy without a version", () => {
    for (const build of BUILDS) {
      expect(linkTo(build)).toBe(
        `https://github.com/inksprite-io/inksprite/releases/latest/download/${build.file}`
      )
      expect(build.file).not.toMatch(/\d+\.\d+\.\d+/)
    }
  })

  it('asks under the button about the other build of the same system', () => {
    const top = browser => {
      const { buttons, question } = offered(detect(browser))
      return [
        buttons.map(each => [each.label, each.build.file]),
        question?.label,
        question?.build.file,
      ]
    }
    expect(top({ userAgent: SAFARI_MAC })).toEqual([
      [['Download for macOS', 'inksprite-mac-arm64.dmg']],
      'Intel Mac?',
      'inksprite-mac-x64.dmg',
    ])
    expect(
      top({ userAgent: CHROME_MAC, hints: { platform: 'macOS', architecture: 'x86' } })
    ).toEqual([
      [['Download for macOS', 'inksprite-mac-x64.dmg']],
      'Apple silicon?',
      'inksprite-mac-arm64.dmg',
    ])
    expect(top({ userAgent: EDGE_WINDOWS })).toEqual([
      [['Download for Windows', 'inksprite-win-x64.exe']],
      'ARM PC?',
      'inksprite-win-arm64.exe',
    ])
    expect(
      top({ userAgent: EDGE_WINDOWS, hints: { platform: 'Windows', architecture: 'arm' } })
    ).toEqual([
      [['Download for Windows', 'inksprite-win-arm64.exe']],
      'Intel or AMD PC?',
      'inksprite-win-x64.exe',
    ])
  })

  it('gives Linux a button for each kind of build, since no browser says which Linux', () => {
    const buttons = browser =>
      offered(detect(browser)).buttons.map(each => [each.label, each.build.file])
    expect(buttons({ userAgent: FIREFOX_LINUX })).toEqual([
      ['Download for Debian/Ubuntu (.deb)', 'inksprite-linux-amd64.deb'],
      ['Download for other distros (AppImage)', 'inksprite-linux-x86_64.AppImage'],
    ])
    expect(buttons({ userAgent: FIREFOX_PI })).toEqual([
      ['Download for Debian/Ubuntu (.deb)', 'inksprite-linux-arm64.deb'],
      ['Download for other distros (AppImage)', 'inksprite-linux-arm64.AppImage'],
    ])
    expect(offered(detect({ userAgent: FIREFOX_LINUX })).question).toBeUndefined()
  })

  it('offers a phone nothing at the top', () => {
    expect(offered(detect({ userAgent: IPHONE }))).toBeNull()
  })

  it('has a card for each system, and every build on one of them once', () => {
    expect(CARDS.map(card => card.system)).toEqual(['windows', 'mac', 'linux'])
    const offered = CARDS.flatMap(({ system, primary, rows }) => {
      const offers = [primary, ...rows.flatMap(row => row.offers)]
      for (const offer of offers) expect(offer.build.system).toBe(system)
      return offers.map(offer => offer.build.file)
    })
    expect([...offered].sort()).toEqual(BUILDS.map(each => each.file).sort())
  })

  it("gives each card's button the build most people on its system want", () => {
    expect(CARDS.map(card => [card.primary.label, card.primary.build.file])).toEqual([
      ['x64 installer', 'inksprite-win-x64.exe'],
      ['Apple silicon', 'inksprite-mac-arm64.dmg'],
      ['AppImage', 'inksprite-linux-x86_64.AppImage'],
    ])
  })

  it('checks a build against the signature beside it in the release, with our key', () => {
    expect(verifying(build('inksprite-linux-arm64.deb'))).toEqual([
      'curl -fsSLO "https://github.com/inksprite-io/inksprite/releases/latest/download/inksprite-linux-arm64.deb{,.signature}"',
      'curl -fsSLO https://inksprite.io/signing-key.pem',
      'openssl dgst -sha256 -verify signing-key.pem -signature inksprite-linux-arm64.deb.signature inksprite-linux-arm64.deb',
    ])
    // The key's file is named by its address, as curl saves it.
    expect(SIGNING_KEY.split('/').pop()).toBe('signing-key.pem')
  })

  it('installs from the script the site serves', () => {
    expect(INSTALL).toBe('curl -fsSL https://inksprite.io/install | sh')
  })
})
