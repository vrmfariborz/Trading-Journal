import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import {
  packageIgnore,
  releaseZipName,
  requiredZipEntries,
  windowsPackagerOptions,
} from "../script/package-windows.mjs"

function ignored(file) {
  return packageIgnore.some((pattern) => pattern.test(file))
}

test("the portable download is one Windows x64 zip", () => {
  const options = windowsPackagerOptions("/journal")
  assert.equal(options.platform, "win32")
  assert.equal(options.arch, "x64")
  assert.equal(options.executableName, "TradingJournal")
  assert.equal(options.asar, true)
  assert.equal(options.win32metadata.ProductName, "Trading Journal")
  assert.equal(options.win32metadata.OriginalFilename, "TradingJournal.exe")
  assert.equal(releaseZipName("1.0.0"), "TradingJournal-1.0.0-win-x64.zip")
  assert.throws(() => releaseZipName("../secrets"), /1\.0\.0/)
  assert.deepEqual(requiredZipEntries(), [
    "TradingJournal/TradingJournal.exe",
    "TradingJournal/resources/app.asar",
    "TradingJournal/START.txt",
  ])
  assert.equal(ignored("/src/main.js"), false)
  assert.equal(ignored("/src/history.js"), false)
  assert.equal(ignored("/src/journal.js"), false)
  assert.equal(ignored("/src/renderer.js"), false)
  assert.equal(ignored("/test/journal.test.js"), true)
  assert.equal(ignored("/test/history.test.js"), true)
  assert.equal(ignored("/.scratch/one-machine-windows-journal/map.md"), true)
  assert.equal(ignored("/script/package-windows.mjs"), true)
  assert.equal(ignored("/.github/workflows/windows-portable.yml"), true)
  assert.equal(ignored("/start-journal.bat"), true)
  assert.equal(ignored("/package.json"), false)
})

test("a merge to main publishes the next patch, and a version tag still attaches the zip", async () => {
  const workflow = (await readFile(new URL("../.github/workflows/windows-portable.yml", import.meta.url), "utf8")).replaceAll("\r\n", "\n")
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"))
  assert.match(workflow, /windows-latest/)
  assert.match(workflow, /pull_request:/)
  assert.match(workflow, /branches:\n\s+- main/)
  assert.match(workflow, /refs\/tags\/v/)
  assert.match(workflow, /npm run dist:win/)
  assert.match(workflow, /contents: write/)
  assert.match(workflow, /node script\/patch-release\.mjs/)
  assert.match(workflow, /make_latest/)
  assert.match(workflow, /create_tag/)
  assert.match(workflow, /version != '1\.0\.0'/)
  assert.match(workflow, /actions\/upload-artifact@v4/)
  assert.match(workflow, /softprops\/action-gh-release@v2/)
  assert.doesNotMatch(workflow, /nsis|squirrel|macos|darwin/)
  assert.match(workflow, /overwrite_files:\s*false/)
  assert.doesNotMatch(workflow, /push[^\n]*--force/)
  assert.equal(pkg.version, "1.0.0")
  assert.equal(pkg.scripts["dist:win"], "node script/package-windows.mjs")
  assert.equal(pkg.dependencies, undefined)
  assert.equal(pkg.devDependencies.electron, "45.6.1")
})
