import { execFileSync } from "node:child_process"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

function parseVersionTag(name) {
  const match = /^v(\d+)\.(\d+)\.(\d+)$/.exec(name)
  if (!match) return null
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  return { major, minor, patch, version: `${major}.${minor}.${patch}` }
}

function compareVersions(left, right) {
  if (left.major !== right.major) return left.major - right.major
  if (left.minor !== right.minor) return left.minor - right.minor
  return left.patch - right.patch
}

function highestVersionTag(names) {
  let best = null
  for (const name of names) {
    const parsed = parseVersionTag(name)
    if (!parsed) continue
    if (!best || compareVersions(parsed, best) > 0) best = parsed
  }
  return best
}

function isNewest(version, tags) {
  const highest = highestVersionTag(tags)
  if (!highest) return true
  const parsed = parseVersionTag(`v${version}`)
  return compareVersions(parsed, highest) >= 0
}

function nextPatchVersion(names) {
  const highest = highestVersionTag(names)
  if (!highest) throw new Error("There is no version tag to bump.")
  return `${highest.major}.${highest.minor}.${highest.patch + 1}`
}

function skipped(version) {
  return { publish: false, createTag: false, makeLatest: false, version }
}

export function mergePatchRelease({ tags, headTags }) {
  const onHead = headTags.map(parseVersionTag).filter(Boolean)
  if (onHead.some((item) => item.version === "1.0.0")) return skipped("1.0.0")
  const current = highestVersionTag(headTags)
  if (current) {
    return {
      publish: true,
      createTag: false,
      makeLatest: isNewest(current.version, tags),
      version: current.version,
    }
  }
  const version = nextPatchVersion(tags)
  return { publish: true, createTag: true, makeLatest: true, version }
}

export function pushedTagRelease(tagName, tags) {
  const parsed = parseVersionTag(tagName)
  if (!parsed) throw new Error(`The tag must look like v1.0.1, and it is ${tagName}.`)
  if (parsed.version === "1.0.0") return skipped("1.0.0")
  return {
    publish: true,
    createTag: false,
    makeLatest: isNewest(parsed.version, tags),
    version: parsed.version,
  }
}

export function releasePlan({ eventName, ref, tags, headTags }) {
  if (eventName === "push" && ref === "refs/heads/main") return mergePatchRelease({ tags, headTags })
  if (eventName === "push" && ref.startsWith("refs/tags/")) {
    return pushedTagRelease(ref.slice("refs/tags/".length), tags)
  }
  return skipped("")
}

export function tagAction(version, existingSha, headSha) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`The package version must look like 1.0.0, and it is ${version}.`)
  }
  if (version === "1.0.0") throw new Error("Refusing to retag v1.0.0.")
  if (!existingSha) return "create"
  if (existingSha === headSha) return "keep"
  throw new Error(`Refusing to move v${version}.`)
}

export function assertMergePush({ eventName, ref }) {
  if (eventName !== "push" || ref !== "refs/heads/main") {
    throw new Error("The patch tag is created only on a merge to main.")
  }
}

export function withPackageVersion(pkg, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`The package version must look like 1.0.0, and it is ${version}.`)
  }
  return { ...pkg, version }
}

export function outputLines(plan) {
  return [
    `publish=${plan.publish ? "true" : "false"}`,
    `create_tag=${plan.createTag ? "true" : "false"}`,
    `make_latest=${plan.makeLatest ? "true" : "false"}`,
    `version=${plan.version}`,
  ]
}

function gitLines(args) {
  return execFileSync("git", args, { encoding: "utf8" })
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function tagCommit(tag) {
  try {
    return execFileSync("git", ["rev-parse", "-q", "--verify", `refs/tags/${tag}^{}`], {
      encoding: "utf8",
    }).trim()
  } catch {
    return ""
  }
}

function writePlan(plan) {
  const lines = outputLines(plan)
  for (const line of lines) console.log(line)
  if (!process.env.GITHUB_OUTPUT) return
  appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`)
}

function decide() {
  execFileSync("git", ["fetch", "origin", "--tags"], { stdio: "inherit" })
  writePlan(releasePlan({
    eventName: process.env.GITHUB_EVENT_NAME ?? "",
    ref: process.env.GITHUB_REF ?? "",
    tags: gitLines(["tag", "--list", "v*"]),
    headTags: gitLines(["tag", "--list", "--points-at", "HEAD", "v*"]),
  }))
}

function writeVersion(version) {
  const pkgPath = path.resolve("package.json")
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"))
  writeFileSync(pkgPath, `${JSON.stringify(withPackageVersion(pkg, version), null, 2)}\n`)
}

function createTag(version) {
  assertMergePush({
    eventName: process.env.GITHUB_EVENT_NAME ?? "",
    ref: process.env.GITHUB_REF ?? "",
  })
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
  const tag = `v${version}`
  if (tagAction(version, tagCommit(tag), head) === "keep") return
  execFileSync("git", [
    "-c", "user.name=github-actions[bot]",
    "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "tag", "-a", tag, "-m", tag,
  ], { stdio: "inherit" })
  execFileSync("git", ["push", "origin", `refs/tags/${tag}`], { stdio: "inherit" })
}

function requiredArg(command) {
  const value = process.argv[3]
  if (!value) throw new Error(`The ${command} command needs a version.`)
  return value
}

function main() {
  const command = process.argv[2] ?? "decide"
  if (command === "decide") {
    decide()
    return
  }
  if (command === "write-version") {
    writeVersion(requiredArg(command))
    return
  }
  if (command === "tag") {
    createTag(requiredArg(command))
    return
  }
  throw new Error(`Unknown command ${command}.`)
}

const entry = process.argv[1]
if (entry && path.resolve(entry) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(error)
    process.exit(1)
  }
}
