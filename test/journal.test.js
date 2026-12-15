import assert from "node:assert/strict"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { historyNumbers, historyTrades } from "../src/history.js"
import { journalDirectory, openJournal } from "../src/journal.js"

async function withJournal(fn, options) {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  let journal
  try {
    journal = await openJournal(directory, options)
    await fn(journal, directory)
  } finally {
    if (journal) await journal.close()
    await rm(directory, { recursive: true, force: true })
  }
}

const addedAt = { now: () => new Date(2026, 11, 10, 16, 52, 30) }

function png(marker = "UNIQUE-PICTURE-BYTES") {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(marker),
  ])
}

function jpg() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x11])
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

async function storedMarks(directory) {
  const { DatabaseSync } = await import("node:sqlite")
  const db = new DatabaseSync(join(directory, "journal.sqlite"))
  try {
    return db.prepare(`
      SELECT pair, direction, result, plan,
        typeof(direction) AS directionType,
        typeof(result) AS resultType,
        typeof(plan) AS planType
      FROM trades
      ORDER BY rowid
    `).all()
  } finally {
    db.close()
  }
}

test("the first tab is Journal", async () => {
  const page = await readFile(new URL("../src/index.html", import.meta.url), "utf8")
  assert.match(page, /<button type="button" id="tab-day" class="current">Journal<\/button>/)
  assert.match(page, /<button type="button" id="tab-history">History<\/button>/)
  assert.equal(page.includes("One forex day trader. On this machine only."), false)
})

test("the feeling note and the sentence are written in their own direction", async () => {
  const screen = await readFile(new URL("../src/renderer.js", import.meta.url), "utf8")
  const control = screen.slice(screen.indexOf("function textControl"), screen.indexOf("function selectControl"))
  const card = screen.slice(screen.indexOf("function tradeCard"), screen.indexOf("function renderTrades"))
  const detail = screen.slice(screen.indexOf("function historyDetail"), screen.indexOf("function historyItem"))

  assert.match(control, /textarea/)
  assert.match(control, /dir = "auto"/)
  assert.match(card, /trade\.feelingNote/)
  assert.match(card, /trade\.planSentence/)
  assert.match(card, /dir = "auto"/)
  assert.match(detail, /trade\.feelingNote/)
  assert.match(detail, /trade\.planSentence/)
  assert.match(detail, /dir = "auto"/)
})

test("the screen uses the journal's words", async () => {
  const screen = await readFile(new URL("../src/renderer.js", import.meta.url), "utf8")
  assert.match(screen, /from "\.\/words\.js"/)
  assert.equal(screen.includes('["calm", "Calm"]'), false)
})

test("the journal screen does not ask for entry, exit, or what went wrong", async () => {
  const screen = await readFile(new URL("../src/renderer.js", import.meta.url), "utf8")
  const historyAt = screen.indexOf("function historyDetail")
  const dayScreen = screen.slice(0, historyAt)
  const historyScreen = screen.slice(historyAt, screen.indexOf("function historyItem"))

  assert.equal(dayScreen.includes('field("Entry"'), false)
  assert.equal(dayScreen.includes('field("Exit"'), false)
  assert.equal(dayScreen.includes("What went wrong"), false)
  assert.equal(dayScreen.includes("went-wrong"), false)
  assert.equal(dayScreen.includes("diary-wrong"), false)
  assert.equal(dayScreen.includes('read("entry")'), false)
  assert.equal(dayScreen.includes('read("exit")'), false)
  assert.equal(dayScreen.includes("trade.entry"), false)
  assert.equal(dayScreen.includes("trade.exit"), false)
  assert.equal(dayScreen.includes("trade.whatWentWrong"), false)
  assert.equal(dayScreen.includes("whatWentWrong"), false)
  assert.equal(/what went wrong/i.test(dayScreen), false)
  assert.match(dayScreen, /Feeling note/)
  assert.match(dayScreen, /feeling-note/)
  assert.match(historyScreen, /trade\.entry/)
  assert.match(historyScreen, /trade\.exit/)
  assert.match(historyScreen, /trade\.whatWentWrong/)
})

test("the journal file stays in this machine's folder", () => {
  assert.equal(
    journalDirectory({ JOURNAL_DIR: "D:\\notes" }, "win32", "C:\\Users\\Ada"),
    "D:\\notes",
  )
  assert.equal(
    journalDirectory({ APPDATA: "C:\\Users\\Ada\\AppData\\Roaming" }, "win32", "C:\\Users\\Ada"),
    "C:\\Users\\Ada\\AppData\\Roaming\\TradingJournal",
  )
  assert.equal(
    journalDirectory({}, "linux", "/home/ada"),
    "/home/ada/.local/share/trading-journal",
  )
})

test("no chosen folder keeps the default, and a chosen folder is used next time", async () => {
  const { journalFolder, rememberJournalFolder } = await import("../src/journal.js")
  const root = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const fallback = join(root, "default")
  const chosen = join(root, "chosen")
  const env = { JOURNAL_DIR: fallback }
  try {
    assert.equal(await journalFolder(env), fallback)

    await mkdir(fallback)
    await writeFile(join(fallback, "folder.txt"), " \n", "utf8")
    assert.equal(await journalFolder(env), fallback)

    assert.equal(await rememberJournalFolder(chosen, env), chosen)
    assert.equal(await journalFolder(env), chosen)
    assert.equal((await readFile(join(fallback, "folder.txt"), "utf8")).trim(), chosen)
    await assert.rejects(readFile(join(chosen, "journal.sqlite")), { code: "ENOENT" })

    await writeFile(join(fallback, "folder.txt"), `${chosen}\n`, "utf8")
    assert.equal(await journalFolder(env), chosen)

    assert.equal(await rememberJournalFolder(fallback, env), fallback)
    assert.equal(await journalFolder(env), fallback)
    await assert.rejects(readFile(join(fallback, "folder.txt")), { code: "ENOENT" })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a chosen folder opens the journal already there and leaves the default file", async () => {
  const { journalFolder, rememberJournalFolder } = await import("../src/journal.js")
  const root = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const fallback = join(root, "default")
  const chosen = join(root, "chosen")
  const env = { JOURNAL_DIR: fallback }
  let original
  let other
  let opened
  let still
  try {
    original = await openJournal(fallback)
    const kept = await original.saveTrade(aTrade({ pair: "EURUSD" }))
    await original.close()
    original = null

    other = await openJournal(chosen, addedAt)
    const there = await other.saveTrade(aTrade({ pair: "USDJPY" }))
    const pictured = await other.setTradePicture(there.id, png("chosen-folder"))
    await other.close()
    other = null

    await rememberJournalFolder(chosen, env)
    opened = await openJournal(await journalFolder(env))
    const trades = await opened.listTrades()
    assert.equal(trades.length, 1)
    assert.equal(trades[0].id, there.id)
    assert.equal(trades[0].pair, "USDJPY")
    assert.equal(trades[0].picture, pictured.picture)
    assert.equal(opened.picturePath(pictured.picture), join(chosen, "screenshots", pictured.picture))
    await opened.close()
    opened = null

    still = await openJournal(fallback)
    const left = await still.listTrades()
    assert.equal(left.length, 1)
    assert.equal(left[0].id, kept.id)
    assert.equal(left[0].pair, "EURUSD")
    await still.close()
    still = null
  } finally {
    if (original) await original.close()
    if (other) await other.close()
    if (opened) await opened.close()
    if (still) await still.close()
    await rm(root, { recursive: true, force: true })
  }
})

test("a closed journal can be closed again and its folder removed", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const journal = await openJournal(directory)
  await journal.saveTrade(aTrade())
  await journal.close()
  await journal.close()
  await rm(directory, { recursive: true, force: true })
})

test("risk percent accepts 0 and 100 and refuses a number outside that", async () => {
  await withJournal(async (journal) => {
    assert.equal((await journal.saveTrade(aTrade({ riskPercent: "0" }))).riskPercent, "0")
    assert.equal((await journal.saveTrade(aTrade({ pair: "USDJPY", riskPercent: "100" }))).riskPercent, "100")
    await assert.rejects(() => journal.saveTrade(aTrade({ riskPercent: "100.1" })), /0 to 100/)
    await assert.rejects(() => journal.saveTrade(aTrade({ riskPercent: "-0.1" })), /0 to 100/)
    assert.equal((await journal.listTrades("2026-12-07")).length, 2)
  })
})

test("a saved trade can be read back", async () => {
  await withJournal(async (journal) => {
    const saved = await journal.saveTrade(aTrade())
    const trades = await journal.listTrades("2026-12-07")

    assert.equal(trades.length, 1)
    assert.deepEqual(trades[0], {
      id: saved.id,
      day: "2026-12-07",
      pair: "EURUSD",
      direction: "long",
      entry: "",
      exit: "",
      riskPercent: "0.50",
      result: "win",
      feeling: "calm",
      feelingNote: "Waited for the level.",
      whatWentWrong: "",
      plan: "followed",
      planSentence: "Entered only after the London level held.",
      picture: "",
      pictureMissing: false,
    })
  })
})

test("a trade without a pair is refused and not kept", async () => {
  await withJournal(async (journal) => {
    await assert.rejects(() => journal.saveTrade(aTrade({ pair: "   " })), /pair/i)
    assert.deepEqual(await journal.listTrades("2026-12-07"), [])
  })
})

test("a trade is saved when the feeling note and the sentence are empty", async () => {
  await withJournal(async (journal) => {
    const saved = await journal.saveTrade(aTrade({ feelingNote: "   ", planSentence: "" }))
    assert.equal(saved.feelingNote, "")
    assert.equal(saved.planSentence, "")
    const stored = (await journal.listTrades("2026-12-07"))[0]
    assert.equal(stored.feelingNote, "")
    assert.equal(stored.planSentence, "")
    const edited = await journal.updateTrade(saved.id, aTrade({ feelingNote: "", planSentence: "  " }))
    assert.equal(edited.feelingNote, "")
    assert.equal(edited.planSentence, "")
  })
})

test("risk percent is kept as typed and the result is not calculated", async () => {
  await withJournal(async (journal) => {
    const saved = await journal.saveTrade(
      aTrade({
        entry: "1.2000",
        exit: "1.1000",
        riskPercent: "0.50",
        result: "win",
        pips: "40",
        profit: "200",
      }),
    )
    assert.equal(saved.riskPercent, "0.50")
    assert.equal(saved.result, "win")
    assert.equal("pips" in saved, false)
    assert.equal("profit" in saved, false)

    const withSign = await journal.saveTrade(aTrade({ riskPercent: "1%" }))
    assert.equal(withSign.riskPercent, "1")
  })
})

test("a break-even trade can also be marked broke", async () => {
  await withJournal(async (journal) => {
    const saved = await journal.saveTrade(
      aTrade({
        result: "break even",
        plan: "broke",
        planSentence: "I added to the loser.",
        feeling: "FOMO",
      }),
    )
    assert.equal(saved.result, "break even")
    assert.equal(saved.plan, "broke")
    assert.equal(saved.planSentence, "I added to the loser.")
    assert.equal(saved.feeling, "FOMO")
  })
})

test("direction, result, and plan are stored as integers and read back as words", async () => {
  await withJournal(async (journal, directory) => {
    await journal.saveTrade(aTrade())
    await journal.saveTrade(aTrade({
      pair: "USDJPY",
      direction: "short",
      result: "loss",
      plan: "broke",
      planSentence: "I added.",
    }))
    const third = await journal.saveTrade(aTrade({
      pair: "GBPUSD",
      result: "break even",
      plan: "broke",
      planSentence: "I added.",
    }))
    await journal.updateTrade(third.id, aTrade({
      pair: "GBPUSD",
      direction: "short",
      result: "win",
      plan: "followed",
    }))

    const marks = await storedMarks(directory)
    assert.equal(marks[0].direction, 0)
    assert.equal(marks[0].result, 1)
    assert.equal(marks[0].plan, 1)
    assert.equal(marks[0].directionType, "integer")
    assert.equal(marks[0].resultType, "integer")
    assert.equal(marks[0].planType, "integer")
    assert.equal(marks[1].direction, 1)
    assert.equal(marks[1].result, 2)
    assert.equal(marks[1].plan, 0)
    assert.equal(marks[1].directionType, "integer")
    assert.equal(marks[1].resultType, "integer")
    assert.equal(marks[1].planType, "integer")
    assert.equal(marks[2].direction, 1)
    assert.equal(marks[2].result, 1)
    assert.equal(marks[2].plan, 1)
    assert.equal(marks[2].planType, "integer")

    const trades = await journal.listTrades()
    assert.equal(trades[0].direction, "long")
    assert.equal(trades[0].result, "win")
    assert.equal(trades[0].plan, "followed")
    assert.equal(trades[1].direction, "short")
    assert.equal(trades[1].result, "loss")
    assert.equal(trades[1].plan, "broke")
    assert.equal(trades[2].direction, "short")
    assert.equal(trades[2].result, "win")
    assert.equal(trades[2].plan, "followed")
    assert.deepEqual(historyNumbers(trades), {
      count: "3 trades",
      win: "Win rate 67% · Break even 0",
      plan: "Plan followed 67%",
    })
    assert.deepEqual(historyNumbers(historyTrades(trades, { plan: "broke" })), {
      count: "1 trade",
      win: "Win rate 0% · Break even 0",
      plan: "Plan followed 0%",
    })
    assert.deepEqual(
      historyTrades(trades, { plan: "followed" }).map((trade) => trade.pair),
      ["GBPUSD", "EURUSD"],
    )
  })
})

test("a saved trade can be edited and keeps its id", async () => {
  await withJournal(async (journal) => {
    const saved = await journal.saveTrade(aTrade())
    const edited = await journal.updateTrade(
      saved.id,
      aTrade({
        day: "2026-12-08",
        pair: "GBPJPY",
        direction: "short",
        result: "loss",
        feeling: "revenge",
        feelingNote: "I wanted it back.",
        whatWentWrong: "Chased the second entry.",
        plan: "broke",
        planSentence: "The plan was one trade.",
      }),
    )

    assert.equal(edited.id, saved.id)
    assert.deepEqual(await journal.listTrades("2026-12-07"), [])
    const trades = await journal.listTrades("2026-12-08")
    assert.equal(trades.length, 1)
    assert.equal(trades[0].pair, "GBPJPY")
    assert.equal(trades[0].direction, "short")
    assert.equal(trades[0].result, "loss")
    assert.equal(trades[0].feeling, "revenge")
    assert.equal(trades[0].feelingNote, "I wanted it back.")
    assert.equal(trades[0].entry, "")
    assert.equal(trades[0].exit, "")
    assert.equal(trades[0].whatWentWrong, "")
    assert.equal(trades[0].plan, "broke")
    assert.equal(trades[0].planSentence, "The plan was one trade.")
  })
})

test("deleting a trade removes it for good", async () => {
  await withJournal(async (journal, directory) => {
    const saved = await journal.saveTrade(aTrade())
    await journal.deleteTrade(saved.id)

    assert.deepEqual(await journal.listTrades(), [])
    const reopened = await openJournal(directory)
    try {
      assert.deepEqual(await reopened.listTrades(), [])
      await assert.rejects(() => reopened.deleteTrade(saved.id), /not in the journal/i)
    } finally {
      await reopened.close()
    }
  })
})

test("a day diary can be saved and read back without a feeling note", async () => {
  await withJournal(async (journal) => {
    const saved = await journal.saveDiary({
      day: "2026-12-07",
      feeling: "anxious",
      feelingNote: "This does not belong on a diary.",
      whatWentWrong: "I kept watching after the plan was done.",
    })

    assert.deepEqual(saved, {
      day: "2026-12-07",
      feeling: "anxious",
      whatWentWrong: "",
    })
    assert.equal("feelingNote" in saved, false)
    assert.deepEqual(await journal.getDiary("2026-12-07"), saved)
    assert.equal(await journal.getDiary("2026-12-08"), null)
  })
})

test("a day keeps only one diary", async () => {
  await withJournal(async (journal) => {
    await journal.saveDiary({ day: "2026-12-07", feeling: "calm", whatWentWrong: "" })
    await assert.rejects(
      () => journal.saveDiary({ day: "2026-12-07", feeling: "revenge", whatWentWrong: "Second." }),
      /already/i,
    )
    const diary = await journal.getDiary("2026-12-07")
    assert.equal(diary.feeling, "calm")
    assert.equal(diary.whatWentWrong, "")
  })
})

test("a saved diary can be edited", async () => {
  await withJournal(async (journal) => {
    await journal.saveDiary({ day: "2026-12-07", feeling: "calm", whatWentWrong: "" })
    await journal.saveDiary({ day: "2026-12-08", feeling: "distracted", whatWentWrong: "Phone." })

    const edited = await journal.updateDiary("2026-12-07", {
      day: "2026-12-09",
      feeling: "anxious",
      whatWentWrong: "Left the desk early.",
      feelingNote: "no",
    })

    assert.deepEqual(edited, {
      day: "2026-12-09",
      feeling: "anxious",
      whatWentWrong: "",
    })
    assert.equal("feelingNote" in edited, false)
    assert.equal(await journal.getDiary("2026-12-07"), null)
    assert.equal((await journal.getDiary("2026-12-08")).feeling, "distracted")

    await assert.rejects(
      () =>
        journal.updateDiary("2026-12-09", {
          day: "2026-12-08",
          feeling: "calm",
          whatWentWrong: "",
        }),
      /already/i,
    )
    assert.equal((await journal.getDiary("2026-12-09")).feeling, "anxious")
  })
})

test("deleting a diary removes only that diary", async () => {
  await withJournal(async (journal, directory) => {
    await journal.saveTrade(aTrade())
    await journal.saveTrade(aTrade({ pair: "USDJPY", direction: "short" }))
    await journal.saveDiary({
      day: "2026-12-07",
      feeling: "distracted",
      whatWentWrong: "Too many tabs.",
    })

    await journal.deleteDiary("2026-12-07")

    assert.equal(await journal.getDiary("2026-12-07"), null)
    assert.deepEqual(
      (await journal.listTrades("2026-12-07")).map((trade) => trade.pair),
      ["EURUSD", "USDJPY"],
    )

    const reopened = await openJournal(directory)
    try {
      assert.equal(await reopened.getDiary("2026-12-07"), null)
      assert.equal((await reopened.listTrades("2026-12-07")).length, 2)
      await assert.rejects(() => reopened.deleteDiary("2026-12-07"), /does not have a diary/i)
    } finally {
      await reopened.close()
    }
  })
})

test("a trade and a diary do not require each other", async () => {
  await withJournal(async (journal) => {
    await journal.saveTrade(aTrade({ day: "2026-12-05" }))
    assert.equal(await journal.getDiary("2026-12-05"), null)

    await journal.saveDiary({ day: "2026-12-04", feeling: "calm", whatWentWrong: "" })
    assert.deepEqual(await journal.listTrades("2026-12-04"), [])
  })
})

test("a trade can be saved without entry, exit, or what went wrong", async () => {
  await withJournal(async (journal) => {
    const input = aTrade()
    delete input.entry
    delete input.exit
    delete input.whatWentWrong
    const saved = await journal.saveTrade(input)
    assert.equal(saved.entry, "")
    assert.equal(saved.exit, "")
    assert.equal(saved.whatWentWrong, "")
    assert.equal(saved.feelingNote, "Waited for the level.")
    const stored = (await journal.listTrades("2026-12-07"))[0]
    assert.equal(stored.entry, "")
    assert.equal(stored.exit, "")
    assert.equal(stored.whatWentWrong, "")
    assert.equal(stored.feelingNote, "Waited for the level.")
  })
})

test("editing a stored trade keeps its entry, exit, and what went wrong", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const file = join(directory, "journal.json")
  await writeFile(
    file,
    JSON.stringify({
      trades: [
        {
          id: "trade-1",
          day: "2026-12-07",
          pair: "EURUSD",
          direction: "long",
          entry: "London open",
          exit: "a bit after 11",
          riskPercent: "0.50",
          result: "win",
          feeling: "calm",
          feelingNote: "Steady.",
          whatWentWrong: "Moved the stop.",
          plan: "followed",
          planSentence: "One trade.",
        },
      ],
      diaries: [],
    }),
  )
  const journal = await openJournal(directory)
  try {
    const edited = await journal.updateTrade(
      "trade-1",
      aTrade({
        pair: "GBPJPY",
        entry: "1.2000",
        exit: "1.1000",
        whatWentWrong: "Chased it.",
        feelingNote: "I wanted it back.",
      }),
    )
    assert.equal(edited.pair, "GBPJPY")
    assert.equal(edited.feelingNote, "I wanted it back.")
    assert.equal(edited.entry, "London open")
    assert.equal(edited.exit, "a bit after 11")
    assert.equal(edited.whatWentWrong, "Moved the stop.")
    const stored = (await journal.listTrades())[0]
    assert.equal(stored.entry, "London open")
    assert.equal(stored.exit, "a bit after 11")
    assert.equal(stored.whatWentWrong, "Moved the stop.")
  } finally {
    await journal.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("editing a stored diary keeps what went wrong", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const file = join(directory, "journal.json")
  await writeFile(
    file,
    JSON.stringify({
      trades: [],
      diaries: [{ day: "2026-12-07", feeling: "anxious", whatWentWrong: "Rushed the last one." }],
    }),
  )
  const journal = await openJournal(directory)
  try {
    const edited = await journal.updateDiary("2026-12-07", {
      day: "2026-12-07",
      feeling: "calm",
      whatWentWrong: "Left the desk early.",
    })
    assert.equal(edited.feeling, "calm")
    assert.equal(edited.whatWentWrong, "Rushed the last one.")
    assert.equal("feelingNote" in edited, false)
    assert.equal((await journal.getDiary("2026-12-07")).whatWentWrong, "Rushed the last one.")
  } finally {
    await journal.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("a rejected edit leaves the saved trade as it was", async () => {
  await withJournal(async (journal) => {
    const saved = await journal.saveTrade(aTrade())
    await assert.rejects(() => journal.updateTrade(saved.id, aTrade({ feeling: "happy" })))
    assert.equal((await journal.listTrades())[0].feeling, "calm")
    assert.equal((await journal.listTrades())[0].pair, "EURUSD")
  })
})

test("the journal is still there after it is opened again", async () => {
  await withJournal(async (journal, directory) => {
    await journal.saveTrade(aTrade({ feelingNote: "Steady." }))
    await journal.saveDiary({ day: "2026-12-07", feeling: "calm", whatWentWrong: "Nothing." })

    const again = await openJournal(directory)
    try {
      assert.equal((await again.listTrades("2026-12-07"))[0].feelingNote, "Steady.")
      assert.equal((await again.listTrades("2026-12-07"))[0].entry, "")
      assert.equal((await again.getDiary("2026-12-07")).feeling, "calm")
      assert.equal((await again.getDiary("2026-12-07")).whatWentWrong, "")
    } finally {
      await again.close()
    }
  })
})

test("days with a trade or a diary are listed newest first", async () => {
  await withJournal(async (journal) => {
    assert.deepEqual(await journal.listDays(), [])
    await journal.saveTrade(aTrade({ day: "2026-12-06" }))
    await journal.saveDiary({ day: "2026-12-08", feeling: "calm", whatWentWrong: "" })
    await journal.saveTrade(aTrade({ day: "2026-12-08", pair: "USDJPY" }))
    assert.deepEqual(await journal.listDays(), ["2026-12-08", "2026-12-06"])

    const only = await journal.listTrades("2026-12-06")
    await journal.deleteTrade(only[0].id)
    assert.deepEqual(await journal.listDays(), ["2026-12-08"])
  })
})

test("saves that overlap are all kept", async () => {
  await withJournal(async (journal) => {
    await Promise.all([
      journal.saveTrade(aTrade({ pair: "EURUSD" })),
      journal.saveTrade(aTrade({ pair: "USDJPY" })),
      journal.saveTrade(aTrade({ pair: "GBPUSD" })),
      journal.saveDiary({ day: "2026-12-07", feeling: "calm", whatWentWrong: "Rushed the last one." }),
    ])
    assert.deepEqual(
      (await journal.listTrades("2026-12-07")).map((trade) => trade.pair).sort(),
      ["EURUSD", "GBPUSD", "USDJPY"],
    )
    assert.equal((await journal.getDiary("2026-12-07")).feeling, "calm")
    assert.equal((await journal.getDiary("2026-12-07")).whatWentWrong, "")
  })
})

test("a save that cannot be written does not stick", async () => {
  await withJournal(async (journal, directory) => {
    const saved = await journal.saveTrade(aTrade())
    // SQLite needs to create this rollback file beside the database. A directory
    // in its place makes the save fail on Windows and on Linux.
    const blocked = join(directory, "journal.sqlite-journal")
    await mkdir(blocked)
    try {
      await assert.rejects(() => journal.saveTrade(aTrade({ pair: "USDJPY" })), /could not be saved/i)
      await assert.rejects(
        () => journal.updateTrade(saved.id, aTrade({ pair: "GBPUSD" })),
        /could not be saved/i,
      )
      await assert.rejects(() => journal.deleteTrade(saved.id), /could not be saved/i)
      await assert.rejects(
        () => journal.saveDiary({ day: "2026-12-07", feeling: "calm", whatWentWrong: "Rushed." }),
        /could not be saved/i,
      )
    } finally {
      await rm(blocked, { recursive: true, force: true })
    }

    const trades = await journal.listTrades("2026-12-07")
    assert.deepEqual(
      trades.map((trade) => trade.pair),
      ["EURUSD"],
    )
    assert.equal(await journal.getDiary("2026-12-07"), null)

    await journal.saveTrade(aTrade({ pair: "USDJPY" }))
    assert.deepEqual(
      (await journal.listTrades("2026-12-07")).map((trade) => trade.pair),
      ["EURUSD", "USDJPY"],
    )
  })
})

test("a new journal is stored in sqlite and does not write journal.json", async () => {
  await withJournal(async (journal, directory) => {
    await journal.saveTrade(aTrade())
    await journal.saveDiary({ day: "2026-12-07", feeling: "calm", whatWentWrong: "Nothing." })
    await assert.rejects(readFile(join(directory, "journal.json"), "utf8"), { code: "ENOENT" })
    const database = await readFile(join(directory, "journal.sqlite"))
    assert.ok(database.length > 0)
  })
})

test("an old journal.json is copied into sqlite once and then left unchanged", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const file = join(directory, "journal.json")
  const body = JSON.stringify({
    trades: [
      {
        id: "trade-1",
        day: "2026-12-07",
        pair: "EURUSD",
        direction: "long",
        entry: "1.0850",
        exit: "1.0870",
        riskPercent: "0.50",
        result: "win",
        feeling: "calm",
        feelingNote: "Steady.",
        whatWentWrong: "",
        plan: "followed",
        planSentence: "One trade.",
      },
    ],
    diaries: [{ day: "2026-12-07", feeling: "anxious", whatWentWrong: "Rushed the last one." }],
  })
  let journal
  let again
  try {
    await writeFile(file, body)
    journal = await openJournal(directory)
    const trades = await journal.listTrades("2026-12-07")
    assert.equal(trades.length, 1)
    assert.equal(trades[0].id, "trade-1")
    assert.equal(trades[0].entry, "1.0850")
    assert.equal(trades[0].exit, "1.0870")
    assert.equal(trades[0].feelingNote, "Steady.")
    assert.equal(trades[0].direction, "long")
    assert.equal(trades[0].result, "win")
    assert.equal(trades[0].plan, "followed")
    const imported = await storedMarks(directory)
    assert.equal(imported[0].direction, 0)
    assert.equal(imported[0].result, 1)
    assert.equal(imported[0].plan, 1)
    assert.equal(imported[0].directionType, "integer")
    assert.equal(imported[0].resultType, "integer")
    assert.equal(imported[0].planType, "integer")
    assert.equal((await journal.getDiary("2026-12-07")).feeling, "anxious")
    assert.equal((await journal.getDiary("2026-12-07")).whatWentWrong, "Rushed the last one.")

    await journal.saveTrade(aTrade({ day: "2026-12-08", pair: "USDJPY" }))
    await journal.deleteTrade("trade-1")
    assert.equal(await readFile(file, "utf8"), body)

    again = await openJournal(directory)
    assert.deepEqual(
      (await again.listTrades()).map((item) => item.pair),
      ["USDJPY"],
    )
    assert.equal((await again.getDiary("2026-12-07")).whatWentWrong, "Rushed the last one.")
  } finally {
    if (again) await again.close()
    if (journal) await journal.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("a journal file with a bad feeling is left as it is", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const file = join(directory, "journal.json")
  const body = JSON.stringify({
    trades: [
      {
        id: "trade-1",
        day: "2026-12-07",
        pair: "EURUSD",
        direction: "long",
        entry: "1",
        exit: "2",
        riskPercent: "1",
        result: "win",
        feeling: "happy",
        feelingNote: "",
        whatWentWrong: "",
        plan: "followed",
        planSentence: "One trade.",
      },
    ],
    diaries: [],
  })
  try {
    await writeFile(file, body)
    await assert.rejects(() => openJournal(directory), /could not be read/i)
    assert.equal(await readFile(file, "utf8"), body)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("opening converts stored direction, result, and plan words into integers", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const { DatabaseSync } = await import("node:sqlite")
  const db = new DatabaseSync(join(directory, "journal.sqlite"))
  db.exec(`
    CREATE TABLE trades (
      id TEXT PRIMARY KEY,
      day TEXT NOT NULL,
      pair TEXT NOT NULL,
      direction TEXT NOT NULL,
      entry TEXT NOT NULL,
      exit TEXT NOT NULL,
      riskPercent TEXT NOT NULL,
      result TEXT NOT NULL,
      feeling TEXT NOT NULL,
      feelingNote TEXT NOT NULL,
      whatWentWrong TEXT NOT NULL,
      plan TEXT NOT NULL,
      planSentence TEXT NOT NULL
    );
    CREATE TABLE diaries (
      day TEXT PRIMARY KEY,
      feeling TEXT NOT NULL,
      whatWentWrong TEXT NOT NULL
    );
    CREATE TABLE meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  const insert = db.prepare(`
    INSERT INTO trades (
      id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  insert.run("trade-1", "2026-12-07", "EURUSD", "long", "1.0850", "1.0870", "0.50", "win", "calm", "Steady.", "", "followed", "One trade.")
  insert.run("trade-2", "2026-12-07", "USDJPY", "short", "", "", "1", "loss", "revenge", "", "Chased.", "broke", "I added.")
  insert.run("trade-3", "2026-12-08", "GBPUSD", "long", "", "", "0.25", "break even", "anxious", "", "", "followed", "One trade.")
  db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").run("json_imported", "1")
  db.close()

  const journal = await openJournal(directory)
  try {
    const trades = await journal.listTrades()
    assert.equal(trades[0].direction, "long")
    assert.equal(trades[0].result, "win")
    assert.equal(trades[0].plan, "followed")
    assert.equal(trades[0].entry, "1.0850")
    assert.equal(trades[1].direction, "short")
    assert.equal(trades[1].result, "loss")
    assert.equal(trades[1].plan, "broke")
    assert.equal(trades[1].whatWentWrong, "Chased.")
    assert.equal(trades[2].direction, "long")
    assert.equal(trades[2].result, "break even")
    assert.equal(trades[2].plan, "followed")
    assert.deepEqual(historyNumbers(historyTrades(trades, { plan: "followed" })), {
      count: "2 trades",
      win: "Win rate 50% · Break even 1",
      plan: "Plan followed 100%",
    })
    assert.deepEqual(historyNumbers(trades), {
      count: "3 trades",
      win: "Win rate 33% · Break even 1",
      plan: "Plan followed 67%",
    })
  } finally {
    await journal.close()
  }

  const marks = await storedMarks(directory)
  assert.deepEqual(marks.map((row) => [row.pair, row.direction, row.result, row.plan]), [
    ["EURUSD", 0, 1, 1],
    ["USDJPY", 1, 2, 0],
    ["GBPUSD", 0, 0, 1],
  ])
  for (const row of marks) {
    assert.equal(row.directionType, "integer")
    assert.equal(row.resultType, "integer")
    assert.equal(row.planType, "integer")
  }

  const again = await openJournal(directory)
  try {
    const trades = await again.listTrades()
    assert.equal(trades[0].direction, "long")
    assert.equal(trades[1].plan, "broke")
    assert.equal(trades[2].result, "break even")
  } finally {
    await again.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("a stored direction that is not long or short is left unchanged", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const { DatabaseSync } = await import("node:sqlite")
  const db = new DatabaseSync(join(directory, "journal.sqlite"))
  db.exec(`
    CREATE TABLE trades (
      id TEXT PRIMARY KEY,
      day TEXT NOT NULL,
      pair TEXT NOT NULL,
      direction TEXT NOT NULL,
      entry TEXT NOT NULL,
      exit TEXT NOT NULL,
      riskPercent TEXT NOT NULL,
      result TEXT NOT NULL,
      feeling TEXT NOT NULL,
      feelingNote TEXT NOT NULL,
      whatWentWrong TEXT NOT NULL,
      plan TEXT NOT NULL,
      planSentence TEXT NOT NULL
    );
    CREATE TABLE meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  db.prepare(`
    INSERT INTO trades (
      id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run("trade-1", "2026-12-07", "EURUSD", "sideways", "", "", "0.50", "win", "calm", "", "", "followed", "One trade.")
  db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").run("json_imported", "1")
  db.close()

  try {
    await assert.rejects(() => openJournal(directory), /could not be read/i)
    const marks = await storedMarks(directory)
    assert.equal(marks[0].direction, "sideways")
    assert.equal(marks[0].result, "win")
    assert.equal(marks[0].plan, "followed")
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("a damaged journal file is left as it is", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const file = join(directory, "journal.json")
  try {
    await writeFile(file, "{not json")
    await assert.rejects(() => openJournal(directory), /could not be read/i)
    assert.equal(await readFile(file, "utf8"), "{not json")
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("a new trade keeps one png named for when it was added", async () => {
  await withJournal(async (journal, directory) => {
    const held = await journal.keepPicture(png())
    const saved = await journal.saveTrade(aTrade({ picture: held.picture, chart: "chart.png" }))
    assert.equal(held.picture, "2026-12-10-165230.png")
    assert.equal(saved.picture, "2026-12-10-165230.png")
    assert.equal(saved.pictureMissing, false)
    assert.equal("chart" in saved, false)
    const copied = await readFile(join(directory, "screenshots", saved.picture))
    assert.equal(copied.includes("UNIQUE-PICTURE-BYTES"), true)
    const database = await readFile(join(directory, "journal.sqlite"))
    assert.equal(database.includes("UNIQUE-PICTURE-BYTES"), false)
    assert.equal(journal.picturePath(saved.picture), join(directory, "screenshots", saved.picture))
  }, addedAt)
})

test("a jpg picture is stored as jpg", async () => {
  await withJournal(async (journal) => {
    const held = await journal.keepPicture(jpg())
    assert.equal(held.picture, "2026-12-10-165230.jpg")
  }, addedAt)
})

test("a second picture added in the same second gets its own name", async () => {
  await withJournal(async (journal, directory) => {
    const first = await journal.keepPicture(png("one"))
    const second = await journal.keepPicture(png("two"))
    assert.equal(first.picture, "2026-12-10-165230.png")
    assert.equal(second.picture, "2026-12-10-165230-2.png")
    assert.deepEqual((await readdir(join(directory, "screenshots"))).sort(), [
      "2026-12-10-165230-2.png",
      "2026-12-10-165230.png",
    ])
  }, addedAt)
})

test("a file that is not a png or jpg is refused", async () => {
  await withJournal(async (journal, directory) => {
    const saved = await journal.saveTrade(aTrade())
    await assert.rejects(() => journal.keepPicture(Buffer.from("GIF89a")), /png or jpg/)
    await assert.rejects(() => journal.setTradePicture(saved.id, Buffer.from("not a picture")), /png or jpg/)
    assert.equal((await journal.listTrades())[0].picture, "")
    await assert.rejects(readdir(join(directory, "screenshots")), { code: "ENOENT" })
  }, addedAt)
})

test("choosing a new picture replaces the old file", async () => {
  await withJournal(async (journal, directory) => {
    const saved = await journal.saveTrade(aTrade())
    const first = await journal.setTradePicture(saved.id, png("first-picture"))
    const second = await journal.setTradePicture(saved.id, jpg())
    assert.equal(second.picture, "2026-12-10-165230.jpg")
    assert.equal((await journal.listTrades())[0].picture, second.picture)
    await assert.rejects(readFile(join(directory, "screenshots", first.picture)), { code: "ENOENT" })
    const files = await readdir(join(directory, "screenshots"))
    assert.deepEqual(files, [second.picture])
    const held = await journal.keepPicture(png("held-one"))
    const replaced = await journal.keepPicture(png("held-two"), held.picture)
    await assert.rejects(readFile(join(directory, "screenshots", held.picture)), { code: "ENOENT" })
    assert.equal((await readFile(join(directory, "screenshots", replaced.picture))).includes("held-two"), true)
  }, addedAt)
})

test("removing the picture deletes the file and keeps the trade", async () => {
  await withJournal(async (journal, directory) => {
    const saved = await journal.saveTrade(aTrade())
    const pictured = await journal.setTradePicture(saved.id, png())
    const kept = await journal.removePicture(saved.id)
    assert.equal(kept.id, saved.id)
    assert.equal(kept.pair, "EURUSD")
    assert.equal(kept.picture, "")
    assert.equal(kept.pictureMissing, false)
    await assert.rejects(readFile(join(directory, "screenshots", pictured.picture)), { code: "ENOENT" })
    assert.equal((await journal.listTrades()).length, 1)
  }, addedAt)
})

test("deleting a trade deletes its picture file", async () => {
  await withJournal(async (journal, directory) => {
    const saved = await journal.saveTrade(aTrade())
    const pictured = await journal.setTradePicture(saved.id, png())
    await journal.deleteTrade(saved.id)
    assert.deepEqual(await journal.listTrades(), [])
    await assert.rejects(readFile(join(directory, "screenshots", pictured.picture)), { code: "ENOENT" })
  }, addedAt)
})

test("editing a trade keeps its picture", async () => {
  await withJournal(async (journal, directory) => {
    const saved = await journal.saveTrade(aTrade())
    const pictured = await journal.setTradePicture(saved.id, png())
    const edited = await journal.updateTrade(saved.id, aTrade({ pair: "USDJPY", picture: "" }))
    assert.equal(edited.pair, "USDJPY")
    assert.equal(edited.picture, pictured.picture)
    assert.equal(edited.pictureMissing, false)
    assert.equal((await readFile(join(directory, "screenshots", pictured.picture))).includes("UNIQUE-PICTURE-BYTES"), true)
  }, addedAt)
})

test("a missing picture is reported and the trade stays", async () => {
  await withJournal(async (journal, directory) => {
    const saved = await journal.saveTrade(aTrade())
    const pictured = await journal.setTradePicture(saved.id, png())
    await rm(join(directory, "screenshots", pictured.picture))
    const trade = (await journal.listTrades())[0]
    assert.equal(trade.picture, pictured.picture)
    assert.equal(trade.pictureMissing, true)
    assert.throws(() => journal.picturePath(trade.picture), /The picture is missing/)
    assert.throws(() => journal.picturePath("../journal.sqlite"), /The picture is missing/)
    await assert.rejects(
      () => journal.saveTrade(aTrade({ pair: "USDJPY", picture: "2026-12-10-165230.png" })),
      /The picture is missing/,
    )
    assert.deepEqual(
      (await journal.listTrades()).map((item) => item.pair),
      ["EURUSD"],
    )
  }, addedAt)
})

test("discarding a picture that is on a trade leaves that file", async () => {
  await withJournal(async (journal, directory) => {
    const held = await journal.keepPicture(png())
    await journal.saveTrade(aTrade({ picture: held.picture }))
    await assert.rejects(() => journal.discardPicture(held.picture), /on a trade/)
    assert.equal((await readFile(join(directory, "screenshots", held.picture))).length > 0, true)
    await journal.discardPicture("2026-12-10-165231.png")
    await assert.rejects(() => journal.discardPicture("../journal.sqlite"), /png or jpg/)
  }, addedAt)
})

test("a diary has no picture", async () => {
  await withJournal(async (journal, directory) => {
    const saved = await journal.saveDiary({
      day: "2026-12-07",
      feeling: "calm",
      picture: png(),
    })
    assert.equal("picture" in saved, false)
    assert.equal("picture" in (await journal.getDiary("2026-12-07")), false)
    await assert.rejects(readdir(join(directory, "screenshots")), { code: "ENOENT" })
  }, addedAt)
})

test("an existing journal can store a picture name", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const { DatabaseSync } = await import("node:sqlite")
  const db = new DatabaseSync(join(directory, "journal.sqlite"))
  db.exec(`
    CREATE TABLE trades (
      id TEXT PRIMARY KEY,
      day TEXT NOT NULL,
      pair TEXT NOT NULL,
      direction TEXT NOT NULL,
      entry TEXT NOT NULL,
      exit TEXT NOT NULL,
      riskPercent TEXT NOT NULL,
      result TEXT NOT NULL,
      feeling TEXT NOT NULL,
      feelingNote TEXT NOT NULL,
      whatWentWrong TEXT NOT NULL,
      plan TEXT NOT NULL,
      planSentence TEXT NOT NULL
    );
    CREATE TABLE diaries (
      day TEXT PRIMARY KEY,
      feeling TEXT NOT NULL,
      whatWentWrong TEXT NOT NULL
    );
    CREATE TABLE meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").run("json_imported", "1")
  db.prepare(
    `INSERT INTO trades (
      id, day, pair, direction, entry, exit, riskPercent, result, feeling, feelingNote, whatWentWrong, plan, planSentence
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    "trade-1",
    "2026-12-07",
    "EURUSD",
    "long",
    "London open",
    "a bit after 11",
    "0.50",
    "win",
    "calm",
    "Steady.",
    "Moved the stop.",
    "followed",
    "One trade.",
  )
  db.close()
  const journal = await openJournal(directory, addedAt)
  try {
    const pictured = await journal.setTradePicture("trade-1", png())
    assert.equal(pictured.picture, "2026-12-10-165230.png")
    assert.equal(pictured.entry, "London open")
    assert.equal(pictured.whatWentWrong, "Moved the stop.")
    const stored = (await journal.listTrades())[0]
    assert.equal(stored.picture, "2026-12-10-165230.png")
    assert.equal(stored.pictureMissing, false)
    assert.equal(stored.entry, "London open")
  } finally {
    await journal.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("a failed picture save leaves the stored picture", async () => {
  await withJournal(async (journal, directory) => {
    const saved = await journal.saveTrade(aTrade())
    const first = await journal.setTradePicture(saved.id, png("first-picture"))
    const blocked = join(directory, "journal.sqlite-journal")
    await mkdir(blocked)
    try {
      await assert.rejects(() => journal.setTradePicture(saved.id, png("second-picture")), /could not be saved/i)
    } finally {
      await rm(blocked, { recursive: true, force: true })
    }
    assert.equal((await journal.listTrades())[0].picture, first.picture)
    assert.deepEqual(await readdir(join(directory, "screenshots")), [first.picture])
    assert.equal((await readFile(join(directory, "screenshots", first.picture))).includes("second-picture"), false)
  }, addedAt)
})

test("the trade form can add, open, and remove one picture without drawing it", async () => {
  const screen = await readFile(new URL("../src/renderer.js", import.meta.url), "utf8")
  const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8")
  const bridge = await readFile(new URL("../src/preload.cjs", import.meta.url), "utf8")
  const page = await readFile(new URL("../src/index.html", import.meta.url), "utf8")
  const diaryAt = screen.indexOf("function diaryForm")
  const tradeAt = screen.indexOf("function tradeForm")
  const diarySource = screen.slice(diaryAt, tradeAt)
  const detailAt = screen.indexOf("function historyDetail")
  const detailSource = screen.slice(detailAt, screen.indexOf("function historyItem"))

  assert.equal(diarySource.includes("Open picture"), false)
  assert.equal(diarySource.includes("Choose picture"), false)
  assert.equal(diarySource.includes("Paste picture"), false)
  assert.match(screen, /Choose picture/)
  assert.match(screen, /Paste picture/)
  assert.match(screen, /Open picture/)
  assert.match(screen, /Remove picture/)
  assert.match(screen, /The picture is missing\./)
  assert.match(screen, /clipboardData/)
  assert.equal(screen.includes('createElement("img")'), false)
  assert.equal(screen.includes("file.name"), false)
  assert.equal(detailSource.includes("Open picture"), false)
  assert.equal(detailSource.includes('createElement("img")'), false)
  const itemAt = screen.indexOf("function historyItem")
  const itemSource = screen.slice(itemAt, screen.indexOf("function showHistoryNumbers"))
  assert.match(itemSource, /Open picture/)
  assert.match(itemSource, /if \(trade\.picture\)/)
  assert.match(itemSource, /openPicture/)
  assert.match(itemSource, /The picture is missing\./)
  assert.equal(itemSource.includes('createElement("img")'), false)
  assert.match(main, /shell\.openPath/)
  assert.match(main, /readImage/)
  assert.match(bridge, /openPicture/)
  assert.match(bridge, /keepPicture/)
  assert.match(bridge, /pastePicture/)
  assert.equal(page.includes("<img"), false)
  assert.match(page, /<button type="button" id="tab-day" class="current">Journal<\/button>/)
})

test("settings opens a window that shows the folder and can choose another", async () => {
  const page = await readFile(new URL("../src/index.html", import.meta.url), "utf8")
  const screen = await readFile(new URL("../src/renderer.js", import.meta.url), "utf8")
  const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8")
  const bridge = await readFile(new URL("../src/preload.cjs", import.meta.url), "utf8")
  const header = page.slice(page.indexOf("<header>"), page.indexOf("</header>"))
  const modalStart = page.indexOf('<dialog id="settings-modal"')
  const modal = page.slice(modalStart, page.indexOf("</dialog>", modalStart))

  assert.match(header, /<button type="button" id="settings">Settings<\/button>/)
  assert.equal(header.includes("settings-modal"), false)
  assert.match(modal, /id="settings-folder"/)
  assert.match(modal, /<button type="button" id="choose-folder">Choose folder<\/button>/)
  assert.match(modal, /<button type="button" id="close-settings">Close<\/button>/)
  assert.match(screen, /getElementById\("settings"\)\.addEventListener\("click", openSettings\)/)
  assert.match(screen, /getElementById\("choose-folder"\)\.addEventListener\("click", chooseJournalFolder\)/)
  assert.match(screen, /showModal\(\)/)
  assert.match(screen, /settings-folder/)
  assert.match(screen, /chooseFolder/)
  assert.match(bridge, /chooseFolder/)
  assert.match(main, /showOpenDialog/)
  assert.match(main, /openDirectory/)
  assert.match(main, /journalFolder\(/)
  assert.match(main, /rememberJournalFolder\(/)
  assert.equal(main.includes("copyFile"), false)
  assert.equal(main.includes("rename("), false)
})

test("dark mode is remembered and the next launch reads it", async () => {
  const { darkMode, rememberDarkMode } = await import("../src/journal.js")
  const root = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const folder = join(root, "default")
  const env = { JOURNAL_DIR: folder }
  try {
    assert.equal(await darkMode(env), false)

    assert.equal(await rememberDarkMode(true, env), true)
    assert.equal(await darkMode(env), true)
    assert.equal((await readFile(join(folder, "dark.txt"), "utf8")).trim(), "on")
    await assert.rejects(readFile(join(folder, "journal.sqlite")), { code: "ENOENT" })

    await writeFile(join(folder, "dark.txt"), "on\n", "utf8")
    assert.equal(await darkMode(env), true)

    await writeFile(join(folder, "dark.txt"), " \n", "utf8")
    assert.equal(await darkMode(env), false)

    assert.equal(await rememberDarkMode(false, env), false)
    assert.equal(await darkMode(env), false)
    await assert.rejects(readFile(join(folder, "dark.txt")), { code: "ENOENT" })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the settings window can switch on a dark page for the next launch", async () => {
  const page = await readFile(new URL("../src/index.html", import.meta.url), "utf8")
  const screen = await readFile(new URL("../src/renderer.js", import.meta.url), "utf8")
  const theme = await readFile(new URL("../src/theme.js", import.meta.url), "utf8")
  const css = await readFile(new URL("../src/styles.css", import.meta.url), "utf8")
  const main = await readFile(new URL("../src/main.js", import.meta.url), "utf8")
  const bridge = await readFile(new URL("../src/preload.cjs", import.meta.url), "utf8")
  const head = page.slice(page.indexOf("<head>"), page.indexOf("</head>"))
  const modalStart = page.indexOf('<dialog id="settings-modal"')
  const modal = page.slice(modalStart, page.indexOf("</dialog>", modalStart))
  const dark = css.slice(css.indexOf("html.dark"))

  assert.match(head, /<script src="theme.js"><\/script>\s*<link rel="stylesheet" href="styles.css" \/>/)
  assert.match(modal, /<input id="dark-mode" type="checkbox" role="switch" \/>/)
  assert.match(modal, /Dark mode/)
  assert.match(theme, /URLSearchParams/)
  assert.match(theme, /get\("dark"\) === "on"/)
  assert.match(theme, /classList\.add\("dark"\)/)
  assert.match(screen, /classList\.toggle\("dark", on\)/)
  assert.match(screen, /getElementById\("dark-mode"\)/)
  assert.match(screen, /setDark/)
  assert.match(bridge, /setDark/)
  assert.match(main, /darkMode\(/)
  assert.match(main, /rememberDarkMode\(/)
  assert.match(main, /query: \{ dark: dark \? "on" : "off" \}/)
  assert.match(css.slice(0, css.indexOf("html.dark")), /--paper:\s*#f6f3ee/)
  assert.match(css, /background:\s*var\(--field\)/)
  assert.match(css, /background:\s*var\(--paper\)/)
  assert.match(dark, /color-scheme:\s*dark/)
  assert.match(dark, /--paper:\s*#1c1915/)
  assert.match(dark, /--field:/)
})
