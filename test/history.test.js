import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { historyNumbers, historyTrades } from "../src/history.js"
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

test("history numbers leave break even out of the win rate", () => {
  assert.deepEqual(
    historyNumbers([
      aTrade({ result: "break even", plan: "followed" }),
      aTrade({ result: "break even", plan: "broke", planSentence: "I added." }),
    ]),
    {
      count: "2 trades",
      win: "Win rate — · Break even 2",
      plan: "Plan followed 1 of 2",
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
      win: "Win rate 0 of 1 · Break even 0",
      plan: "Plan followed 0 of 1",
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
    win: "Win rate 1 of 2 · Break even 1",
    plan: "Plan followed 2 of 3",
  })
  assert.deepEqual(historyNumbers(historyTrades(stored, { plan: "followed" })), {
    count: "2 trades",
    win: "Win rate 1 of 1 · Break even 1",
    plan: "Plan followed 2 of 2",
  })
  assert.deepEqual(historyNumbers(historyTrades(stored, { feeling: "anxious" })), {
    count: "1 trade",
    win: "Win rate — · Break even 1",
    plan: "Plan followed 1 of 1",
  })
  assert.deepEqual(historyNumbers(historyTrades(stored, { search: "added" })), {
    count: "1 trade",
    win: "Win rate 0 of 1 · Break even 0",
    plan: "Plan followed 0 of 1",
  })
  assert.deepEqual(
    historyNumbers(historyTrades(stored, { search: "level", plan: "broke", feeling: "calm" })),
    {
      count: "1 trade",
      win: "Win rate 0 of 1 · Break even 0",
      plan: "Plan followed 0 of 1",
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
    win: "Win rate 2 of 3 · Break even 2",
    plan: "Plan followed 3 of 5",
  })
})
