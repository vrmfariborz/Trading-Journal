import assert from "node:assert/strict"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { journalDirectory, openJournal } from "../src/journal.js"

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

test("the first tab is Journal", async () => {
  const page = await readFile(new URL("../src/index.html", import.meta.url), "utf8")
  assert.match(page, /<button type="button" id="tab-day" class="current">Journal<\/button>/)
  assert.match(page, /<button type="button" id="tab-history">History<\/button>/)
  assert.equal(page.includes("One forex day trader. On this machine only."), false)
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
    })
  })
})

test("a trade without a pair is refused and not kept", async () => {
  await withJournal(async (journal) => {
    await assert.rejects(() => journal.saveTrade(aTrade({ pair: "   " })), /pair/i)
    assert.deepEqual(await journal.listTrades("2026-12-07"), [])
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
