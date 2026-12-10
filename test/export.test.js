import assert from "node:assert/strict"
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { inflateRawSync } from "node:zlib"
import { test } from "node:test"
import { historyPage, historyTrades } from "../src/history.js"
import { openJournal } from "../src/journal.js"

async function withJournal(fn) {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  let journal
  try {
    journal = await openJournal(directory)
    await fn(journal, directory)
  } finally {
    if (journal) await journal.close()
    await rm(directory, { recursive: true, force: true })
  }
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

function isoDay(offset) {
  const date = new Date(Date.UTC(2026, 0, 1 + offset))
  return date.toISOString().slice(0, 10)
}

function decode(value) {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")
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

function sheetRows(bytes) {
  assert.equal(bytes[0], 0x50)
  assert.equal(bytes[1], 0x4b)
  const files = unzip(Buffer.from(bytes))
  const sheet = files.get("xl/worksheets/sheet1.xml")
  assert.equal(typeof sheet, "string")
  const rows = []
  const rowPattern = /<row\b[^>]*>([\s\S]*?)<\/row>/g
  let rowMatch
  while ((rowMatch = rowPattern.exec(sheet))) {
    const cells = []
    const cellPattern = /<c\b[^>]*>([\s\S]*?)<\/c>/g
    let cellMatch
    while ((cellMatch = cellPattern.exec(rowMatch[1]))) {
      const text = cellMatch[1].match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/)
      cells.push(text ? decode(text[1]) : "")
    }
    rows.push(cells)
  }
  return rows
}

async function xlsxNames(directory) {
  const names = await readdir(directory)
  return names.filter((name) => name.endsWith(".xlsx"))
}

test("an export range includes the first day and the last day", async () => {
  await withJournal(async (journal, directory) => {
    await journal.saveTrade(aTrade({ day: "2026-12-07", pair: "EARLY" }))
    await journal.saveTrade(aTrade({ day: "2026-12-08", pair: "FIRST", planSentence: "First on the day." }))
    await journal.saveTrade(aTrade({ day: "2026-12-10", pair: "LAST" }))
    await journal.saveTrade(aTrade({ day: "2026-12-08", pair: "SECOND", planSentence: "Second on the day." }))
    await journal.saveTrade(aTrade({ day: "2026-12-11", pair: "AFTER" }))
    await journal.saveDiary({
      day: "2026-12-09",
      feeling: "anxious",
      whatWentWrong: "Diary stays out of the file.",
    })

    const file = await journal.exportTrades("2026-12-08", "2026-12-10")
    assert.equal(file.name, "TradingJournal-2026-12-08-to-2026-12-10.xlsx")
    assert.deepEqual(
      sheetRows(file.bytes).slice(1).map((row) => row[1]),
      ["LAST", "SECOND", "FIRST"],
    )
    assert.equal(sheetRows(file.bytes).some((row) => row.join(" ").includes("Diary stays out of the file.")), false)
    assert.deepEqual(await xlsxNames(directory), [])
  })
})

test("a backwards export range writes nothing", async () => {
  await withJournal(async (journal, directory) => {
    await journal.saveTrade(aTrade({ day: "2026-12-08", pair: "EURUSD" }))
    const before = await journal.listTrades()
    await assert.rejects(journal.exportTrades("2026-12-10", "2026-12-08"), /From is after To/)
    assert.deepEqual(await journal.listTrades(), before)
    assert.deepEqual(await xlsxNames(directory), [])
  })
})

test("an empty export range writes nothing", async () => {
  await withJournal(async (journal, directory) => {
    await journal.saveTrade(aTrade({ day: "2026-12-01", pair: "EURUSD" }))
    await journal.saveDiary({
      day: "2026-12-20",
      feeling: "calm",
      whatWentWrong: "A diary is not a trade.",
    })
    await assert.rejects(journal.exportTrades("2026-12-20", "2026-12-20"), /No trades in that range/)
    assert.deepEqual(await xlsxNames(directory), [])
  })
})

test("the export columns use the words on screen and leave the old fields out", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  await writeFile(
    join(directory, "journal.json"),
    JSON.stringify({
      trades: [
        {
          id: "trade-short",
          day: "2026-12-09",
          pair: "USDJPY",
          direction: "short",
          entry: "150.10",
          exit: "150.40",
          riskPercent: "1",
          result: "loss",
          feeling: "FOMO",
          feelingNote: "Chased it.",
          whatWentWrong: "Moved the stop.",
          plan: "broke",
          planSentence: "I added.",
          picture: "2026-12-09-165230.png",
        },
        {
          id: "trade-long",
          day: "2026-12-10",
          pair: "EURUSD",
          direction: "long",
          entry: "1.0850",
          exit: "1.0870",
          riskPercent: "0.50",
          result: "win",
          feeling: "calm",
          feelingNote: "Waited for the level.",
          whatWentWrong: "Nothing to export.",
          plan: "followed",
          planSentence: "Entered only after the London level held.",
          picture: "2026-12-10-165230.png",
        },
        {
          id: "trade-even",
          day: "2026-12-08",
          pair: "GBPUSD",
          direction: "long",
          entry: "1.2700",
          exit: "1.2700",
          riskPercent: "0.25",
          result: "break even",
          feeling: "revenge",
          feelingNote: "",
          whatWentWrong: "",
          plan: "followed",
          planSentence: "Stopped at even.",
          picture: "",
        },
      ],
      diaries: [
        {
          day: "2026-12-10",
          feeling: "anxious",
          whatWentWrong: "Diary stays out of the file.",
        },
      ],
    }),
  )
  const journal = await openJournal(directory)
  try {
    const file = await journal.exportTrades("2026-12-08", "2026-12-10")
    const rows = sheetRows(file.bytes)
    assert.deepEqual(rows[0], [
      "Day",
      "Pair",
      "Direction",
      "Risk percent",
      "Result",
      "Feeling",
      "Feeling note",
      "Plan",
      "Plan sentence",
    ])
    assert.deepEqual(rows.slice(1), [
      ["2026-12-10", "EURUSD", "Long", "0.50", "Win", "Calm", "Waited for the level.", "Followed", "Entered only after the London level held."],
      ["2026-12-09", "USDJPY", "Short", "1", "Loss", "FOMO", "Chased it.", "Broke", "I added."],
      ["2026-12-08", "GBPUSD", "Long", "0.25", "Break even", "Revenge", "", "Followed", "Stopped at even."],
    ])
    const text = rows.flat().join("\n")
    for (const leftOut of ["1.0850", "1.0870", "150.10", "Moved the stop.", "Nothing to export.", "2026-12-10-165230.png", "Diary stays out of the file."]) {
      assert.equal(text.includes(leftOut), false)
    }
  } finally {
    await journal.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("search, plan, feeling, and the current page do not limit the export", async () => {
  await withJournal(async (journal) => {
    for (let offset = 0; offset < 16; offset += 1) {
      await journal.saveTrade(
        aTrade({
          day: isoDay(offset),
          pair: `P${offset}`,
          plan: offset === 15 ? "broke" : "followed",
          planSentence: offset === 15 ? "I added." : "Held the level.",
          feeling: offset === 15 ? "revenge" : "calm",
          feelingNote: offset === 15 ? "Hidden by the feeling filter." : "Steady.",
        }),
      )
    }
    const stored = await journal.listTrades()
    const shown = historyTrades(stored, {
      search: "Steady",
      plan: "followed",
      feeling: "calm",
    })
    const page = historyPage(shown, 0)
    const onPage = page.days.flatMap((group) => group.trades).map((trade) => trade.pair)
    assert.equal(page.days.length, 14)
    assert.equal(onPage.includes("P0"), false)
    assert.equal(onPage.includes("P14"), true)
    assert.equal(onPage.includes("P15"), false)

    const file = await journal.exportTrades(isoDay(0), isoDay(15))
    const pairs = sheetRows(file.bytes).slice(1).map((row) => row[1])
    assert.deepEqual(
      pairs,
      Array.from({ length: 16 }, (_, offset) => `P${15 - offset}`),
    )
  })
})
