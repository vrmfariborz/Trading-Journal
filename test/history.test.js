import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { historyNumbers, historyPage, historyTrades } from "../src/history.js"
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

test("history lists the newest saved trade first and leaves diaries out", async () => {
  await withJournal(async (journal) => {
    await journal.saveTrade(aTrade({ day: "2026-12-08", pair: "EURUSD" }))
    await journal.saveTrade(aTrade({ day: "2026-12-06", pair: "USDJPY", planSentence: "One later trade." }))
    await journal.saveDiary({
      day: "2026-12-08",
      feeling: "anxious",
      whatWentWrong: "Diary stays off history.",
    })

    const stored = await journal.listTrades()
    const history = historyTrades(stored, { search: "", plan: "all", feeling: "all" })

    assert.deepEqual(
      history.map((trade) => trade.pair),
      ["USDJPY", "EURUSD"],
    )
    assert.equal(
      history.some((trade) => trade.whatWentWrong === "Diary stays off history."),
      false,
    )
    assert.deepEqual(
      stored.map((trade) => trade.pair),
      ["EURUSD", "USDJPY"],
    )
  })
})

test("history search matches the pair", async () => {
  await withJournal(async (journal) => {
    await journal.saveTrade(aTrade({ pair: "EURUSD" }))
    await journal.saveTrade(aTrade({ pair: "USDJPY" }))
    const history = historyTrades(await journal.listTrades(), { search: "jpy" })
    assert.deepEqual(
      history.map((trade) => trade.pair),
      ["USDJPY"],
    )
  })
})

test("history search matches what went wrong", async () => {
  const directory = await mkdtemp(join(tmpdir(), "trading-journal-"))
  const journalFile = join(directory, "journal.json")
  await writeFile(
    journalFile,
    JSON.stringify({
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
          feelingNote: "Waited for the level.",
          whatWentWrong: "Moved the stop.",
          plan: "followed",
          planSentence: "One trade.",
        },
        {
          id: "trade-2",
          day: "2026-12-07",
          pair: "USDJPY",
          direction: "short",
          entry: "150.10",
          exit: "150.40",
          riskPercent: "0.50",
          result: "loss",
          feeling: "calm",
          feelingNote: "",
          whatWentWrong: "",
          plan: "broke",
          planSentence: "I added.",
        },
      ],
      diaries: [],
    }),
  )
  const journal = await openJournal(directory)
  try {
    const history = historyTrades(await journal.listTrades(), { search: "stop" })
    assert.deepEqual(
      history.map((trade) => trade.pair),
      ["EURUSD"],
    )
  } finally {
    await journal.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test("history search matches the feeling note", async () => {
  await withJournal(async (journal) => {
    await journal.saveTrade(aTrade({ pair: "EURUSD", feelingNote: "Waited for the level." }))
    await journal.saveTrade(aTrade({ pair: "USDJPY", feelingNote: "" }))
    const history = historyTrades(await journal.listTrades(), { search: "WAITED" })
    assert.deepEqual(
      history.map((trade) => trade.pair),
      ["EURUSD"],
    )
  })
})

test("history search matches the followed-or-broke sentence", async () => {
  await withJournal(async (journal) => {
    await journal.saveTrade(aTrade({ pair: "EURUSD", planSentence: "Entered only after the London level held." }))
    await journal.saveTrade(aTrade({ pair: "USDJPY", planSentence: "One trade, then done." }))
    const history = historyTrades(await journal.listTrades(), { search: "london" })
    assert.deepEqual(
      history.map((trade) => trade.pair),
      ["EURUSD"],
    )
  })
})

test("history search ignores direction, result, prices, feeling, and the plan word", async () => {
  await withJournal(async (journal) => {
    await journal.saveTrade(
      aTrade({
        pair: "EURUSD",
        direction: "long",
        entry: "1.0850",
        exit: "1.0870",
        result: "win",
        feeling: "calm",
        feelingNote: "Steady.",
        whatWentWrong: "",
        plan: "followed",
        planSentence: "One trade.",
      }),
    )
    const trades = await journal.listTrades()
    for (const search of ["long", "win", "1.0850", "calm", "followed"]) {
      assert.deepEqual(historyTrades(trades, { search }), [])
    }
    assert.equal(historyTrades(trades, { search: "   " }).length, 1)
  })
})

test("history plan filter keeps followed or broke, and all does not filter", async () => {
  await withJournal(async (journal) => {
    await journal.saveTrade(aTrade({ pair: "EURUSD", plan: "followed" }))
    await journal.saveTrade(aTrade({ pair: "USDJPY", plan: "broke", planSentence: "I added." }))
    const trades = await journal.listTrades()
    assert.deepEqual(
      historyTrades(trades, { plan: "followed" }).map((trade) => trade.pair),
      ["EURUSD"],
    )
    assert.deepEqual(
      historyTrades(trades, { plan: "broke" }).map((trade) => trade.pair),
      ["USDJPY"],
    )
    assert.deepEqual(
      historyTrades(trades, { plan: "all" }).map((trade) => trade.pair),
      ["USDJPY", "EURUSD"],
    )
  })
})

test("history feeling filter keeps one feeling, and all does not filter", async () => {
  await withJournal(async (journal) => {
    const pairs = {
      calm: "EURUSD",
      anxious: "USDJPY",
      revenge: "GBPUSD",
      FOMO: "AUDUSD",
      distracted: "NZDUSD",
    }
    for (const feeling of Object.keys(pairs)) {
      await journal.saveTrade(aTrade({ pair: pairs[feeling], feeling }))
    }
    const trades = await journal.listTrades()
    for (const feeling of Object.keys(pairs)) {
      assert.deepEqual(
        historyTrades(trades, { feeling }).map((trade) => trade.pair),
        [pairs[feeling]],
      )
    }
    assert.deepEqual(
      historyTrades(trades, { feeling: "all" }).map((trade) => trade.pair),
      ["NZDUSD", "AUDUSD", "GBPUSD", "USDJPY", "EURUSD"],
    )
  })
})

test("history search and filters apply together", async () => {
  await withJournal(async (journal) => {
    await journal.saveTrade(
      aTrade({ pair: "EURUSD", plan: "followed", feeling: "calm", feelingNote: "Waited for the level." }),
    )
    await journal.saveTrade(
      aTrade({ pair: "USDJPY", plan: "broke", feeling: "calm", feelingNote: "Waited for the level.", planSentence: "I added." }),
    )
    await journal.saveTrade(
      aTrade({ pair: "GBPUSD", plan: "followed", feeling: "anxious", feelingNote: "Waited for the level." }),
    )
    await journal.saveTrade(
      aTrade({ pair: "AUDUSD", plan: "followed", feeling: "calm", feelingNote: "Not FOMO.", planSentence: "One trade." }),
    )
    const trades = await journal.listTrades()
    assert.deepEqual(
      historyTrades(trades, { search: "level", plan: "followed", feeling: "calm" }).map((trade) => trade.pair),
      ["EURUSD"],
    )
    assert.deepEqual(
      historyTrades(trades, { search: "FOMO", plan: "all", feeling: "FOMO" }).map((trade) => trade.pair),
      [],
    )
    assert.deepEqual(
      historyTrades(trades, { search: "FOMO", plan: "all", feeling: "calm" }).map((trade) => trade.pair),
      ["AUDUSD"],
    )
  })
})

test("history numbers show the win rate and plan followed as percents of the list", () => {
  assert.deepEqual(
    historyNumbers([
      aTrade({ result: "break even", plan: "followed" }),
      aTrade({ result: "break even", plan: "broke", planSentence: "I added." }),
    ]),
    {
      count: "2 trades",
      win: "Win rate 0% · Break even 2",
      plan: "Plan followed 50%",
    },
  )
})

test("history numbers on an empty list do not invent a rate", () => {
  assert.deepEqual(historyNumbers([]), {
    count: "0 trades",
    win: "Win rate — · Break even 0",
    plan: "Plan followed —",
  })
})

test("history numbers name a single listed trade", () => {
  assert.deepEqual(
    historyNumbers([aTrade({ result: "loss", plan: "broke", planSentence: "I added." })]),
    {
      count: "1 trade",
      win: "Win rate 0% · Break even 0",
      plan: "Plan followed 0%",
    },
  )
})

test("history numbers follow the search and the plan and feeling filters", () => {
  const stored = [
    aTrade({ pair: "EURUSD", result: "win", plan: "followed", feeling: "calm", feelingNote: "Waited for the level." }),
    aTrade({ pair: "USDJPY", result: "loss", plan: "broke", feeling: "calm", feelingNote: "Waited for the level.", planSentence: "I added." }),
    aTrade({ pair: "GBPUSD", result: "break even", plan: "followed", feeling: "anxious", feelingNote: "Waited for the level." }),
  ]
  assert.deepEqual(historyNumbers(historyTrades(stored, { search: "", plan: "all", feeling: "all" })), {
    count: "3 trades",
    win: "Win rate 33% · Break even 1",
    plan: "Plan followed 67%",
  })
  assert.deepEqual(historyNumbers(historyTrades(stored, { plan: "followed" })), {
    count: "2 trades",
    win: "Win rate 50% · Break even 1",
    plan: "Plan followed 100%",
  })
  assert.deepEqual(historyNumbers(historyTrades(stored, { feeling: "anxious" })), {
    count: "1 trade",
    win: "Win rate 0% · Break even 1",
    plan: "Plan followed 100%",
  })
  assert.deepEqual(historyNumbers(historyTrades(stored, { search: "added" })), {
    count: "1 trade",
    win: "Win rate 0% · Break even 0",
    plan: "Plan followed 0%",
  })
  assert.deepEqual(
    historyNumbers(historyTrades(stored, { search: "level", plan: "broke", feeling: "calm" })),
    {
      count: "1 trade",
      win: "Win rate 0% · Break even 0",
      plan: "Plan followed 0%",
    },
  )
  assert.deepEqual(
    historyNumbers(historyTrades(stored, { search: "added", plan: "followed", feeling: "anxious" })),
    {
      count: "0 trades",
      win: "Win rate — · Break even 0",
      plan: "Plan followed —",
    },
  )
})

function isoDay(offset) {
  const date = new Date(Date.UTC(2026, 0, 1 + offset))
  return date.toISOString().slice(0, 10)
}

test("history puts a heading on each day in the list and skips a day with nothing", () => {
  const stored = [
    aTrade({ day: "2026-12-08", pair: "GBPUSD", planSentence: "First." }),
    aTrade({ day: "2026-12-10", pair: "EURUSD", planSentence: "Second." }),
    aTrade({ day: "2026-12-10", pair: "USDJPY", planSentence: "Third." }),
  ]
  const page = historyPage(historyTrades(stored, { search: "", plan: "all", feeling: "all" }), 0)
  assert.deepEqual(
    page.days.map((group) => group.day),
    ["2026-12-10", "2026-12-08"],
  )
  assert.deepEqual(
    page.days[0].trades.map((trade) => trade.pair),
    ["USDJPY", "EURUSD"],
  )
  assert.deepEqual(
    page.days[1].trades.map((trade) => trade.pair),
    ["GBPUSD"],
  )
})

test("a history page holds 14 days", () => {
  const stored = []
  for (let offset = 0; offset < 15; offset += 1) {
    stored.push(aTrade({ day: isoDay(offset), pair: `P${offset}` }))
  }
  const shown = historyTrades(stored, {})
  const first = historyPage(shown, 0)
  const second = historyPage(shown, 1)
  assert.equal(first.days.length, 14)
  assert.equal(second.days.length, 1)
  assert.equal(first.page, 0)
  assert.equal(second.page, 1)
  assert.equal(first.days[0].day, isoDay(14))
  assert.equal(first.days[13].day, isoDay(1))
  assert.equal(second.days[0].day, isoDay(0))
  assert.equal(historyPage(shown, 5).page, 1)
})

test("a history page does not split a day", () => {
  const stored = []
  for (let offset = 0; offset < 15; offset += 1) {
    stored.push(aTrade({ day: isoDay(offset), pair: `P${offset}a` }))
    if (offset === 1) {
      stored.push(aTrade({ day: isoDay(offset), pair: "P1b" }))
      stored.push(aTrade({ day: isoDay(offset), pair: "P1c" }))
    }
  }
  const shown = historyTrades(stored, {})
  const first = historyPage(shown, 0)
  const second = historyPage(shown, 1)
  const boundary = first.days.find((group) => group.day === isoDay(1))
  assert.deepEqual(
    boundary.trades.map((trade) => trade.pair),
    ["P1c", "P1b", "P1a"],
  )
  assert.equal(
    second.days.some((group) => group.day === isoDay(1)),
    false,
  )
  assert.deepEqual(
    second.days.map((group) => group.day),
    [isoDay(0)],
  )
  const scattered = historyPage(
    historyTrades(
      [
        aTrade({ day: "2026-12-01", pair: "EARLY" }),
        aTrade({ day: "2026-12-03", pair: "MID" }),
        aTrade({ day: "2026-12-01", pair: "LATE" }),
      ],
      {},
    ),
    0,
  )
  assert.deepEqual(
    scattered.days.map((group) => group.day),
    ["2026-12-01", "2026-12-03"],
  )
  assert.deepEqual(
    scattered.days[0].trades.map((trade) => trade.pair),
    ["LATE", "EARLY"],
  )
})

test("history hides previous and next on one page and on an empty list", () => {
  assert.equal(historyPage([], 0).controls, false)
  assert.deepEqual(historyPage([], 3).days, [])
  assert.equal(historyPage([aTrade({ day: "2026-12-07" })], 0).controls, false)
  const stored = []
  for (let offset = 0; offset < 14; offset += 1) {
    stored.push(aTrade({ day: isoDay(offset), pair: `P${offset}` }))
  }
  assert.equal(historyPage(historyTrades(stored, { plan: "all" }), 0).controls, false)
  stored.push(aTrade({ day: isoDay(14), pair: "EXTRA" }))
  const many = historyPage(historyTrades(stored, {}), 0)
  assert.equal(many.controls, true)
  assert.equal(many.days.length, 14)
})

test("history numbers follow the full filtered list when a page changes", () => {
  const stored = []
  for (let offset = 0; offset < 15; offset += 1) {
    const kept = offset !== 0
    stored.push(
      aTrade({
        day: isoDay(offset),
        pair: offset % 2 === 0 ? "EURUSD" : "USDJPY",
        result: kept ? "win" : "loss",
        plan: kept ? "followed" : "broke",
        planSentence: kept ? "Held the level." : "I added.",
        feeling: offset === 14 ? "anxious" : "calm",
        feelingNote: offset === 7 ? "Waited for the level." : "Steady.",
      }),
    )
  }
  const shown = historyTrades(stored, { search: "", plan: "all", feeling: "all" })
  const full = {
    count: "15 trades",
    win: "Win rate 93% · Break even 0",
    plan: "Plan followed 93%",
  }
  assert.deepEqual(historyNumbers(shown), full)
  const first = historyPage(shown, 0)
  const second = historyPage(shown, 1)
  assert.equal(first.days.length, 14)
  assert.equal(second.days.length, 1)
  assert.notDeepEqual(
    historyNumbers(first.days.flatMap((group) => group.trades)),
    full,
  )
  assert.notDeepEqual(
    historyNumbers(second.days.flatMap((group) => group.trades)),
    full,
  )
  const filtered = historyTrades(stored, { search: "level", plan: "followed", feeling: "calm" })
  const filteredPage = historyPage(filtered, 0)
  assert.equal(filteredPage.controls, false)
  assert.deepEqual(
    filteredPage.days.map((group) => group.day),
    [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((offset) => isoDay(offset)),
  )
  assert.deepEqual(historyNumbers(filtered), {
    count: "13 trades",
    win: "Win rate 100% · Break even 0",
    plan: "Plan followed 100%",
  })
})

test("history numbers count the listed trades, the win rate, and the plan share", () => {
  const listed = [
    aTrade({ result: "win", plan: "followed" }),
    aTrade({ result: "win", plan: "broke", planSentence: "I added." }),
    aTrade({ result: "loss", plan: "followed" }),
    aTrade({ result: "break even", plan: "broke", planSentence: "I added." }),
    aTrade({ result: "break even", plan: "followed" }),
  ]
  assert.deepEqual(historyNumbers(listed), {
    count: "5 trades",
    win: "Win rate 40% · Break even 2",
    plan: "Plan followed 60%",
  })
})
