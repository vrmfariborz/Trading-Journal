import assert from "node:assert/strict"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { inflateRawSync } from "node:zlib"
import { test } from "node:test"
import { historyNumbers, historyTrades } from "../src/history.js"
import { openJournal, openPortfolios } from "../src/journal.js"

const addedAt = { now: () => new Date(2026, 11, 10, 16, 52, 30) }

function png(marker) {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(marker),
  ])
}

function aTrade(overrides = {}) {
  return {
    day: "2026-12-07",
    pair: "EURUSD",
    direction: "long",
    entry: "1.0850",
    exit: "1.0870",
    riskPercent: "0.50",
    result: "win",
    feeling: "calm",
    feelingNote: "Waited for the level.",
    whatWentWrong: "",
    plan: "followed",
    planSentence: "Entered only after the London level held.",
    ...overrides,
  }
}

function unzip(buffer) {
  const files = new Map()
  let offset = 0
  while (offset + 30 <= buffer.length) {
    const signature = buffer.readUInt32LE(offset)
    if (signature === 0x02014b50 || signature === 0x06054b50) break
    assert.equal(signature, 0x04034b50)
    const method = buffer.readUInt16LE(offset + 8)
    const compressedSize = buffer.readUInt32LE(offset + 18)
    const nameLength = buffer.readUInt16LE(offset + 26)
    const extraLength = buffer.readUInt16LE(offset + 28)
    const nameStart = offset + 30
    const name = buffer.subarray(nameStart, nameStart + nameLength).toString("utf8")
    const dataStart = nameStart + nameLength + extraLength
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize)
    const data = method === 0 ? compressed : inflateRawSync(compressed)
    files.set(name, data.toString("utf8"))
    offset = dataStart + compressedSize
  }
  return files
}

function sheetText(bytes) {
  const files = unzip(Buffer.from(bytes))
  return files.get("xl/worksheets/sheet1.xml") || ""
}

async function folders(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
}

test("an existing journal opens as Main and keeps its trades", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  let journal
  let book
  try {
    journal = await openJournal(directory, addedAt)
    const trade = await journal.saveTrade(aTrade())
    const pictured = await journal.setTradePicture(trade.id, png("kept-main"))
    await journal.saveDiary({ day: "2026-12-07", feeling: "calm" })
    await journal.close()
    journal = null
    await writeFile(join(directory, "dark.txt"), "on\n", "utf8")
    await writeFile(join(directory, "folder.txt"), `${join(directory, "other")}\n`, "utf8")

    book = await openPortfolios(directory)
    assert.deepEqual(book.currentPortfolio(), { id: "main", name: "Main" })
    const trades = await book.listTrades()
    assert.equal(trades.length, 1)
    assert.equal(trades[0].id, trade.id)
    assert.equal(trades[0].pair, "EURUSD")
    assert.equal(trades[0].picture, pictured.picture)
    assert.equal(book.picturePath(pictured.picture), join(directory, "main", "screenshots", pictured.picture))
    assert.equal((await book.getDiary("2026-12-07")).feeling, "calm")
    await assert.rejects(readFile(join(directory, "journal.sqlite")), { code: "ENOENT" })
    assert.equal((await folders(directory)).includes("screenshots"), false)
    assert.equal((await readFile(join(directory, "main", "name.txt"), "utf8")).trim(), "Main")
    assert.equal((await readFile(join(directory, "dark.txt"), "utf8")).trim(), "on")
    assert.equal((await readFile(join(directory, "folder.txt"), "utf8")).trim(), join(directory, "other"))
  } finally {
    if (journal) await journal.close()
    if (book) await book.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("a new portfolio starts empty and a duplicate name is refused", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  let book
  try {
    book = await openPortfolios(directory)
    await book.saveTrade(aTrade({ pair: "EURUSD" }))
    await book.saveDiary({ day: "2026-12-07", feeling: "anxious" })
    const before = await folders(directory)

    await book.addPortfolio("Swing")
    assert.equal(book.currentPortfolio().name, "Swing")
    assert.notEqual(book.currentPortfolio().id, "main")
    assert.equal((await book.listTrades()).length, 0)
    assert.equal(await book.getDiary("2026-12-07"), null)
    assert.equal((await book.listDays()).length, 0)

    const created = await folders(directory)
    assert.equal(created.length, before.length + 1)
    await assert.rejects(() => book.addPortfolio("Swing"), { message: "That portfolio name is already used." })
    await assert.rejects(() => book.addPortfolio(" Swing "), { message: "That portfolio name is already used." })
    await assert.rejects(() => book.addPortfolio("  "), { message: "Enter a portfolio name." })
    assert.deepEqual(await folders(directory), created)
    assert.equal(book.currentPortfolio().name, "Swing")
    assert.equal((await book.listTrades()).length, 0)

    await book.usePortfolio("main")
    assert.equal(book.currentPortfolio().name, "Main")
    assert.equal((await book.listTrades())[0].pair, "EURUSD")
    assert.equal((await book.getDiary("2026-12-07")).feeling, "anxious")
  } finally {
    if (book) await book.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("the only portfolio cannot be deleted", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  let book
  try {
    book = await openPortfolios(directory)
    await book.saveTrade(aTrade({ pair: "EURUSD" }))
    await book.saveDiary({ day: "2026-12-07", feeling: "calm" })
    await assert.rejects(() => book.removePortfolio(), { message: "The only portfolio stays." })
    assert.deepEqual(book.currentPortfolio(), { id: "main", name: "Main" })
    assert.equal((await book.listTrades())[0].pair, "EURUSD")
    assert.equal((await book.getDiary("2026-12-07")).feeling, "calm")
    assert.deepEqual(await folders(directory), ["main"])
  } finally {
    if (book) await book.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("deleting a portfolio removes that journal and leaves the other", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  let book
  try {
    book = await openPortfolios(directory, addedAt)
    const kept = await book.saveTrade(aTrade({ pair: "EURUSD" }))
    const keptPicture = await book.setTradePicture(kept.id, png("stays"))
    await book.addPortfolio("Swing")
    const swingId = book.currentPortfolio().id
    const gone = await book.saveTrade(aTrade({ pair: "USDJPY", day: "2026-12-08" }))
    await book.setTradePicture(gone.id, png("goes"))
    await book.saveDiary({ day: "2026-12-08", feeling: "revenge" })

    await book.removePortfolio()
    assert.equal(book.currentPortfolio().name, "Main")
    assert.equal((await book.listTrades())[0].pair, "EURUSD")
    assert.equal(book.picturePath(keptPicture.picture), join(directory, "main", "screenshots", keptPicture.picture))
    await assert.rejects(readFile(join(directory, swingId, "journal.sqlite")), { code: "ENOENT" })
    assert.equal((await folders(directory)).includes(swingId), false)

    await assert.rejects(() => book.removePortfolio(), { message: "The only portfolio stays." })
    assert.equal((await book.listTrades()).length, 1)
  } finally {
    if (book) await book.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("history and export stay inside the open portfolio", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  let book
  try {
    book = await openPortfolios(directory)
    await book.saveTrade(aTrade({ pair: "EURUSD", day: "2026-12-07" }))
    await book.addPortfolio("Swing")
    await book.saveTrade(aTrade({
      pair: "USDJPY",
      day: "2026-12-08",
      result: "loss",
      plan: "broke",
      planSentence: "Took a second trade.",
    }))

    const swing = await book.listTrades()
    assert.deepEqual(swing.map((trade) => trade.pair), ["USDJPY"])
    assert.equal(historyTrades(swing, { search: "EURUSD" }).length, 0)
    const swingNumbers = historyNumbers(historyTrades(swing, {}))
    assert.equal(swingNumbers.count, "1 trade")
    assert.equal(swingNumbers.win, "Win rate 0% · Break even 0")
    assert.equal(swingNumbers.plan, "Plan followed 0%")
    const swingFile = await book.exportTrades("2026-12-01", "2026-12-31")
    assert.match(sheetText(swingFile.bytes), /USDJPY/)
    assert.doesNotMatch(sheetText(swingFile.bytes), /EURUSD/)

    await book.usePortfolio("main")
    const mainTrades = await book.listTrades()
    assert.deepEqual(mainTrades.map((trade) => trade.pair), ["EURUSD"])
    const numbers = historyNumbers(historyTrades(mainTrades, {}))
    assert.equal(numbers.count, "1 trade")
    assert.equal(numbers.win, "Win rate 100% · Break even 0")
    assert.equal(numbers.plan, "Plan followed 100%")
    const file = await book.exportTrades("2026-12-01", "2026-12-31")
    assert.equal(file.name, "TradingJournal-2026-12-01-to-2026-12-31.xlsx")
    assert.match(sheetText(file.bytes), /EURUSD/)
    assert.doesNotMatch(sheetText(file.bytes), /USDJPY/)
  } finally {
    if (book) await book.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("the last portfolio opens again and a rename keeps its folder", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  let book
  let again
  try {
    book = await openPortfolios(directory)
    await book.addPortfolio("Swing")
    const id = book.currentPortfolio().id
    const folder = join(directory, id)
    await book.saveTrade(aTrade({ pair: "USDJPY" }))
    await book.renamePortfolio("Day book")
    assert.deepEqual(book.currentPortfolio(), { id, name: "Day book" })
    assert.equal((await readFile(join(folder, "name.txt"), "utf8")).trim(), "Day book")
    assert.equal((await book.listTrades())[0].pair, "USDJPY")
    await assert.rejects(() => book.renamePortfolio("Main"), { message: "That portfolio name is already used." })
    assert.equal(book.currentPortfolio().name, "Day book")
    assert.equal((await readFile(join(folder, "name.txt"), "utf8")).trim(), "Day book")
    await book.close()
    book = null

    again = await openPortfolios(directory)
    assert.deepEqual(again.currentPortfolio(), { id, name: "Day book" })
    assert.equal((await again.listTrades())[0].pair, "USDJPY")
    assert.equal((await again.usePortfolio("main"), again.currentPortfolio().name), "Main")
    await again.close()
    again = null
    const reopened = await openPortfolios(directory)
    again = reopened
    assert.equal(again.currentPortfolio().name, "Main")
  } finally {
    if (book) await book.close()
    if (again) await again.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("another save folder keeps its own portfolios", async () => {
  const root = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const first = join(root, "first")
  const second = join(root, "second")
  let left
  let right
  let back
  try {
    left = await openPortfolios(first)
    await left.saveTrade(aTrade({ pair: "EURUSD" }))
    await left.close()
    left = null

    right = await openPortfolios(second)
    assert.equal(right.currentPortfolio().name, "Main")
    assert.equal((await right.listTrades()).length, 0)
    await right.close()
    right = null

    back = await openPortfolios(first)
    assert.equal((await back.listTrades())[0].pair, "EURUSD")
    assert.equal((await folders(second)).includes("main"), true)
    await assert.rejects(readFile(join(first, "journal.sqlite")), { code: "ENOENT" })
    await assert.rejects(readFile(join(second, "journal.sqlite")), { code: "ENOENT" })
  } finally {
    if (left) await left.close()
    if (right) await right.close()
    if (back) await back.close()
    await rm(root, { recursive: true, force: true })
  }
})

test("the header shows the open portfolio and delete asks once", async () => {
  const page = await readFile(new URL("../src/index.html", import.meta.url), "utf8")
  const screen = await readFile(new URL("../src/renderer.js", import.meta.url), "utf8")
  const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8")
  const bridge = await readFile(new URL("../src/preload.cjs", import.meta.url), "utf8")
  const header = page.slice(page.indexOf("<header>"), page.indexOf("</header>"))

  assert.match(header, /id="portfolio-current"/)
  assert.match(header, /id="portfolio-menu"/)
  assert.match(header, /id="portfolio-new"/)
  assert.match(header, />New portfolio</)
  assert.match(header, /<button type="button" id="settings">Settings<\/button>/)
  assert.equal(header.includes("settings-modal"), false)
  assert.equal((page.match(/Delete this portfolio\?/g) || []).length, 1)
  assert.match(page, /Its trades, diary, and pictures are removed\. There is no undo\./)
  assert.match(page, /id="portfolio-delete-confirm"/)
  assert.match(screen, /addPortfolio/)
  assert.match(screen, /renamePortfolio/)
  assert.match(screen, /removePortfolio/)
  assert.match(screen, /usePortfolio/)
  assert.equal(screen.includes("The only portfolio stays."), false)
  assert.equal(screen.includes("That portfolio name is already used."), false)
  assert.match(bridge, /addPortfolio/)
  assert.match(bridge, /removePortfolio/)
  assert.match(main, /openPortfolios\(/)
})
