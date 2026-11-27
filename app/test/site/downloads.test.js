import { describe, expect, it } from 'vitest'
import { BUILDS, detect, linkTo, pick } from '../../../docs/src/downloads.js'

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
})
