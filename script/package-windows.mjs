import { execFileSync } from "node:child_process"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { listPackage } from "@electron/asar"

export const PORTABLE_FOLDER = "TradingJournal"
export const PORTABLE_EXE = "TradingJournal.exe"

// Matched against the path inside this project, with forward slashes and a leading slash.
export const packageIgnore = [
  /^\/\.github($|\/)/,
  /^\/\.scratch($|\/)/,
  /^\/release($|\/)/,
  /^\/script($|\/)/,
  /^\/test($|\/)/,
  /^\/start-journal\.bat$/,
]

const START_TEXT = [
  "Trading Journal",
  "",
  "Unzip this folder, then double-click TradingJournal.exe.",
  "Node.js is not required, and there is no setup wizard.",
  "",
  "The journal is saved on this machine in %APPDATA%\\TradingJournal. Each portfolio is its own folder there.",
  "",
].join("\r\n")

export function releaseZipName(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`The package version must look like 1.0.0, and it is ${version}.`)
  }
  return `TradingJournal-${version}-win-x64.zip`
}

export function requiredZipEntries() {
  return [
    `${PORTABLE_FOLDER}/${PORTABLE_EXE}`,
    `${PORTABLE_FOLDER}/resources/app.asar`,
    `${PORTABLE_FOLDER}/START.txt`,
  ]
}

export function windowsPackagerOptions(projectRoot) {
  return {
    dir: projectRoot,
    name: PORTABLE_FOLDER,
    executableName: "TradingJournal",
    platform: "win32",
    arch: "x64",
    out: path.join(projectRoot, "release", "unpacked"),
    overwrite: true,
    asar: true,
    prune: true,
    junk: true,
    ignore: packageIgnore,
    win32metadata: {
      CompanyName: "Trading Journal",
      ProductName: "Trading Journal",
      FileDescription: "A local journal for one forex day trader.",
      InternalName: "TradingJournal",
      OriginalFilename: PORTABLE_EXE,
    },
  }
}

function projectRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
}

function assertZipListing(listing) {
  const text = listing.replaceAll("\\", "/")
  for (const entry of requiredZipEntries()) {
    if (!text.includes(entry)) {
      throw new Error(`The portable zip is missing ${entry}`)
    }
  }
}

function assertPackagedApp(asarPath) {
  const files = listPackage(asarPath).map((file) => file.replaceAll("\\", "/"))
  for (const required of ["src/main.js", "src/journal.js", "src/history.js", "src/renderer.js", "src/preload.cjs"]) {
    if (!files.some((file) => file.endsWith(required))) {
      throw new Error(`The packaged app is missing ${required}`)
    }
  }
  const leaked = files.filter((file) =>
    file.includes("/test/") ||
    file.includes("/.scratch/") ||
    file.includes("/script/") ||
    file.endsWith("start-journal.bat") ||
    file.endsWith("journal.test.js"),
  )
  if (leaked.length > 0) {
    throw new Error(`The packaged app includes files that are not part of the journal: ${leaked.join(", ")}`)
  }
}

function zipFolder(stagingDir, zipPath) {
  if (process.platform === "win32") {
    execFileSync("tar", ["-a", "-c", "-f", zipPath, "-C", stagingDir, PORTABLE_FOLDER], { stdio: "inherit" })
    return
  }
  execFileSync("zip", ["-r", "-X", zipPath, PORTABLE_FOLDER], { cwd: stagingDir, stdio: "inherit" })
}

function listZip(zipPath) {
  if (process.platform === "win32") {
    return execFileSync("tar", ["-tf", zipPath], { encoding: "utf8" })
  }
  return execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" })
}

async function main() {
  const root = projectRoot()
  const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"))
  const releaseDir = path.join(root, "release")
  const unpackedDir = path.join(releaseDir, "unpacked")
  const stagingDir = path.join(releaseDir, "staging")
  const zipPath = path.join(releaseDir, releaseZipName(pkg.version))

  await rm(unpackedDir, { recursive: true, force: true })
  await rm(stagingDir, { recursive: true, force: true })
  await rm(zipPath, { force: true })
  await mkdir(releaseDir, { recursive: true })

  const { packager } = await import("@electron/packager")
  const appPaths = await packager(windowsPackagerOptions(root))
  if (!appPaths || appPaths.length !== 1) {
    throw new Error("The Windows build did not produce one folder.")
  }

  const staged = path.join(stagingDir, PORTABLE_FOLDER)
  await mkdir(stagingDir, { recursive: true })
  await rename(appPaths[0], staged)
  await writeFile(path.join(staged, "START.txt"), START_TEXT)

  assertPackagedApp(path.join(staged, "resources", "app.asar"))

  zipFolder(stagingDir, zipPath)
  assertZipListing(listZip(zipPath))

  await rm(unpackedDir, { recursive: true, force: true })
  await rm(stagingDir, { recursive: true, force: true })
  console.log(zipPath)
}

const entry = process.argv[1]
if (entry && path.resolve(entry) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
