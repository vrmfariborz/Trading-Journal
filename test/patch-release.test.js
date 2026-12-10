import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import { releaseZipName } from "../script/package-windows.mjs"
import {
  assertMergePush,
  mergePatchRelease,
  outputLines,
  pushedTagRelease,
  releasePlan,
  tagAction,
  withPackageVersion,
} from "../script/patch-release.mjs"

test("a merge after v1.0.0 publishes patch 1.0.1 and marks it Latest", () => {
  const plan = mergePatchRelease({ tags: ["v1.0.0"], headTags: [] })
  assert.deepEqual(plan, {
    publish: true,
    createTag: true,
    makeLatest: true,
    version: "1.0.1",
  })
})

test("the next merge publishes 1.0.2", () => {
  const plan = mergePatchRelease({ tags: ["v1.0.0", "v1.0.1"], headTags: [] })
  assert.equal(plan.version, "1.0.2")
  assert.equal(plan.createTag, true)
  assert.equal(plan.makeLatest, true)
})

test("a merge bumps only the patch", () => {
  assert.equal(mergePatchRelease({ tags: ["v1.0.0", "v1.0.9"], headTags: [] }).version, "1.0.10")
  assert.equal(mergePatchRelease({ tags: ["v1.0.2", "v1.4.0"], headTags: [] }).version, "1.4.1")
  assert.notEqual(mergePatchRelease({ tags: ["v1.0.0"], headTags: [] }).version, "1.1.0")
})

test("tags that are not a version are ignored", () => {
  const plan = mergePatchRelease({ tags: ["latest", "v1", "v1.0.0"], headTags: [] })
  assert.equal(plan.version, "1.0.1")
})

test("a merge with no version tag does not invent a release", () => {
  assert.throws(() => mergePatchRelease({ tags: [], headTags: [] }), /version tag/)
})

test("a merge of the v1.0.0 commit does not publish or retag it", () => {
  const plan = mergePatchRelease({ tags: ["v1.0.0"], headTags: ["v1.0.0"] })
  assert.equal(plan.publish, false)
  assert.equal(plan.createTag, false)
  assert.equal(plan.makeLatest, false)
  assert.equal(plan.version, "1.0.0")
})

test("a rerun publishes the patch tag already on that commit", () => {
  const plan = mergePatchRelease({
    tags: ["v1.0.0", "v1.0.1"],
    headTags: ["v1.0.1"],
  })
  assert.equal(plan.version, "1.0.1")
  assert.equal(plan.publish, true)
  assert.equal(plan.createTag, false)
  assert.equal(plan.makeLatest, true)
})

test("a rerun of an older patch does not take Latest", () => {
  const plan = mergePatchRelease({
    tags: ["v1.0.0", "v1.0.1", "v1.0.2"],
    headTags: ["v1.0.1"],
  })
  assert.equal(plan.version, "1.0.1")
  assert.equal(plan.createTag, false)
  assert.equal(plan.makeLatest, false)
})

test("a pushed v1.0.0 tag does not publish again", () => {
  const plan = pushedTagRelease("v1.0.0", ["v1.0.0"])
  assert.equal(plan.publish, false)
  assert.equal(plan.createTag, false)
  assert.equal(plan.version, "1.0.0")
})

test("a pushed minor tag publishes that version and does not create another tag", () => {
  const plan = pushedTagRelease("v1.1.0", ["v1.0.0", "v1.1.0"])
  assert.deepEqual(plan, {
    publish: true,
    createTag: false,
    makeLatest: true,
    version: "1.1.0",
  })
})

test("an older pushed tag does not take Latest", () => {
  const plan = pushedTagRelease("v1.0.1", ["v1.0.0", "v1.0.1", "v1.0.2"])
  assert.equal(plan.publish, true)
  assert.equal(plan.makeLatest, false)
  assert.equal(plan.createTag, false)
})

test("a tag that is not a patch version fails before a release", () => {
  assert.throws(() => pushedTagRelease("v1", ["v1.0.0"]), /v1/)
})

test("only a push to main publishes the next patch", () => {
  const published = releasePlan({
    eventName: "push",
    ref: "refs/heads/main",
    tags: ["v1.0.0"],
    headTags: [],
  })
  assert.equal(published.version, "1.0.1")
  assert.equal(published.publish, true)

  const pull = releasePlan({
    eventName: "pull_request",
    ref: "refs/pull/8/merge",
    tags: ["v1.0.0"],
    headTags: [],
  })
  assert.equal(pull.publish, false)
  assert.equal(pull.createTag, false)

  const branch = releasePlan({
    eventName: "push",
    ref: "refs/heads/cursor/merge-patch-release-33d1",
    tags: ["v1.0.0"],
    headTags: [],
  })
  assert.equal(branch.publish, false)
  assert.equal(branch.createTag, false)

  const minor = releasePlan({
    eventName: "push",
    ref: "refs/tags/v1.1.0",
    tags: ["v1.0.0", "v1.1.0"],
    headTags: ["v1.1.0"],
  })
  assert.equal(minor.version, "1.1.0")
  assert.equal(minor.createTag, false)
})

test("the patch tag is created only when it is absent, and v1.0.0 is never moved", () => {
  assert.equal(tagAction("1.0.1", "", "abc"), "create")
  assert.equal(tagAction("1.0.1", "abc", "abc"), "keep")
  assert.throws(() => tagAction("1.0.1", "old", "abc"), /Refusing to move v1\.0\.1/)
  assert.throws(() => tagAction("1.0.0", "", "abc"), /v1\.0\.0/)
  assert.throws(() => assertMergePush({ eventName: "pull_request", ref: "refs/heads/main" }), /merge to main/)
  assert.throws(
    () => assertMergePush({ eventName: "push", ref: "refs/heads/cursor/merge-patch-release-33d1" }),
    /merge to main/,
  )
  assert.doesNotThrow(() => assertMergePush({ eventName: "push", ref: "refs/heads/main" }))
})

test("the built zip uses the patch version without changing the object it was given", () => {
  const pkg = { name: "trading-journal", version: "1.0.0" }
  const built = withPackageVersion(pkg, "1.0.1")
  assert.equal(pkg.version, "1.0.0")
  assert.equal(built.name, "trading-journal")
  assert.equal(built.version, "1.0.1")
  assert.equal(releaseZipName(built.version), "TradingJournal-1.0.1-win-x64.zip")
  assert.throws(() => withPackageVersion(pkg, "../secrets"), /1\.0\.0/)
})

test("the workflow outputs use the names the release steps read", () => {
  assert.deepEqual(
    outputLines({ publish: true, createTag: true, makeLatest: true, version: "1.0.1" }),
    ["publish=true", "create_tag=true", "make_latest=true", "version=1.0.1"],
  )
  assert.deepEqual(
    outputLines({ publish: false, createTag: false, makeLatest: false, version: "1.0.0" }),
    ["publish=false", "create_tag=false", "make_latest=false", "version=1.0.0"],
  )
})

test("the patch script does not move or delete a tag", async () => {
  const source = await readFile(new URL("../script/patch-release.mjs", import.meta.url), "utf8")
  assert.match(source, /\["push", "origin"/)
  assert.doesNotMatch(source, /--force/)
  assert.doesNotMatch(source, /tag", "-d"|tag --delete|push", "origin", ":"/)
})
