import { randomUUID } from "node:crypto"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { DIRECTIONS, FEELINGS, PLANS, RESULTS } from "./words.js"

const FILE_NAME = "journal.json"
const FEELING_SET = new Set(FEELINGS)
const RESULT_SET = new Set(RESULTS)
const DIRECTION_SET = new Set(DIRECTIONS)
const PLAN_SET = new Set(PLANS)

export class JournalError extends Error {
  constructor(message) {
    super(message)
    this.name = "JournalError"
  }
}

function requireRecord(input) {
  if (!input || typeof input !== "object") {
    throw new JournalError("That could not be saved.")
  }
}

function requireText(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new JournalError(`Enter ${label}.`)
  }
  return value.trim()
}

function optionalText(value, label) {
  if (value === undefined || value === null) return ""
  if (typeof value !== "string") {
    throw new JournalError(`Enter ${label} as text.`)
  }
  return value.trim()
}

function requireDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new JournalError("Enter a day as a calendar date.")
  }
  const [year, month, day] = value.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new JournalError("Enter a real calendar date.")
  }
  return value
}

function requireChoice(value, allowed, label) {
  if (typeof value !== "string" || !allowed.has(value)) {
    throw new JournalError(`Choose ${label}.`)
  }
  return value
}

function requireRisk(value) {
  if (typeof value !== "string") {
    throw new JournalError("Type the risk percent.")
  }
  let text = value.trim()
  if (text.endsWith("%")) text = text.slice(0, -1).trim()
  if (!/^\d+(\.\d+)?$/.test(text) || Number(text) > 100) {
    throw new JournalError("Type a risk percent from 0 to 100.")
  }
  return text
}

function diaryFrom(input) {
  requireRecord(input)
  return {
    day: requireDay(input.day),
    feeling: requireChoice(input.feeling, FEELING_SET, "a feeling"),
    whatWentWrong: optionalText(input.whatWentWrong, "what went wrong"),
  }
}

function copyDiary(diary) {
  return diaryFrom(diary)
}

function tradeFrom(input, id) {
  requireRecord(input)
  return {
    id,
    day: requireDay(input.day),
    pair: requireText(input.pair, "the pair"),
    direction: requireChoice(input.direction, DIRECTION_SET, "long or short"),
    entry: requireText(input.entry, "the entry"),
    exit: requireText(input.exit, "the exit"),
    riskPercent: requireRisk(input.riskPercent),
    result: requireChoice(input.result, RESULT_SET, "win, loss, or break even"),
    feeling: requireChoice(input.feeling, FEELING_SET, "a feeling"),
    feelingNote: optionalText(input.feelingNote, "the feeling note"),
    whatWentWrong: optionalText(input.whatWentWrong, "what went wrong"),
    plan: requireChoice(input.plan, PLAN_SET, "followed or broke"),
    planSentence: requireText(input.planSentence, "a sentence for followed or broke"),
  }
}

function copyTrade(trade) {
  return tradeFrom(trade, trade.id)
}

function fileError(error) {
  if (error instanceof JournalError) {
    throw new JournalError("The journal file on this machine could not be read.")
  }
  throw error
}

function readStoredTrades(rows) {
  const trades = []
  const ids = new Set()
  for (const row of rows) {
    if (!row || typeof row !== "object" || typeof row.id !== "string" || row.id.trim() === "") {
      throw new JournalError("The journal file on this machine could not be read.")
    }
    let trade
    try {
      trade = tradeFrom(row, row.id)
    } catch (error) {
      fileError(error)
    }
    if (ids.has(trade.id)) {
      throw new JournalError("The journal file on this machine could not be read.")
    }
    ids.add(trade.id)
    trades.push(trade)
  }
  return trades
}

function readStoredDiaries(rows) {
  const diaries = []
  const days = new Set()
  for (const row of rows) {
    let diary
    try {
      diary = diaryFrom(row)
    } catch (error) {
      fileError(error)
    }
    if (days.has(diary.day)) {
      throw new JournalError("The journal file on this machine could not be read.")
    }
    days.add(diary.day)
    diaries.push(diary)
  }
  return diaries
}

export function journalDirectory(env = process.env, platform = process.platform, home = os.homedir()) {
  const paths = platform === "win32" ? path.win32 : path
  if (env.JOURNAL_DIR) return env.JOURNAL_DIR
  if (platform === "win32") {
    const base = env.APPDATA || paths.join(home, "AppData", "Roaming")
    return paths.join(base, "TradingJournal")
  }
  return paths.join(home, ".local", "share", "trading-journal")
}

export async function openJournal(directory) {
  await mkdir(directory, { recursive: true })
  const file = path.join(directory, FILE_NAME)
  const state = { trades: [], diaries: [] }

  try {
    const text = await readFile(file, "utf8")
    const parsed = JSON.parse(text)
    if (!parsed || !Array.isArray(parsed.trades) || !Array.isArray(parsed.diaries)) {
      throw new JournalError("The journal file on this machine could not be read.")
    }
    state.trades = readStoredTrades(parsed.trades)
    state.diaries = readStoredDiaries(parsed.diaries)
  } catch (error) {
    if (error instanceof JournalError) throw error
    if (error && error.code === "ENOENT") {
      // A new journal starts empty.
    } else if (error instanceof SyntaxError) {
      throw new JournalError("The journal file on this machine could not be read.")
    } else {
      throw error
    }
  }

  let pending = Promise.resolve()

  function commit(change) {
    const run = pending.then(async () => {
      const snapshot = {
        trades: state.trades.slice(),
        diaries: state.diaries.slice(),
      }
      try {
        change()
        const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
        const body = JSON.stringify({ trades: state.trades, diaries: state.diaries }, null, 2)
        await writeFile(temporary, body)
        await rename(temporary, file)
      } catch (error) {
        state.trades = snapshot.trades
        state.diaries = snapshot.diaries
        if (error instanceof JournalError) throw error
        console.error(error)
        throw new JournalError("The journal could not be saved on this machine.")
      }
    })
    pending = run.then(
      () => {},
      () => {},
    )
    return run
  }

  return {
    async saveTrade(input) {
      const trade = tradeFrom(input, randomUUID())
      await commit(() => {
        state.trades.push(trade)
      })
      return copyTrade(trade)
    },

    async updateTrade(id, input) {
      const trade = tradeFrom(input, id)
      await commit(() => {
        const index = state.trades.findIndex((item) => item.id === id)
        if (index === -1) {
          throw new JournalError("That trade is not in the journal.")
        }
        state.trades[index] = trade
      })
      return copyTrade(trade)
    },

    async deleteTrade(id) {
      await commit(() => {
        const index = state.trades.findIndex((item) => item.id === id)
        if (index === -1) {
          throw new JournalError("That trade is not in the journal.")
        }
        state.trades.splice(index, 1)
      })
    },

    async saveDiary(input) {
      const diary = diaryFrom(input)
      await commit(() => {
        if (state.diaries.some((item) => item.day === diary.day)) {
          throw new JournalError("This day already has a diary.")
        }
        state.diaries.push(diary)
      })
      return copyDiary(diary)
    },

    async updateDiary(day, input) {
      requireDay(day)
      const diary = diaryFrom(input)
      await commit(() => {
        const index = state.diaries.findIndex((item) => item.day === day)
        if (index === -1) {
          throw new JournalError("That day does not have a diary.")
        }
        const taken = state.diaries.some((item, itemIndex) => item.day === diary.day && itemIndex !== index)
        if (taken) {
          throw new JournalError("This day already has a diary.")
        }
        state.diaries[index] = diary
      })
      return copyDiary(diary)
    },

    async deleteDiary(day) {
      requireDay(day)
      await commit(() => {
        const index = state.diaries.findIndex((item) => item.day === day)
        if (index === -1) {
          throw new JournalError("That day does not have a diary.")
        }
        state.diaries.splice(index, 1)
      })
    },

    async getDiary(day) {
      requireDay(day)
      const diary = state.diaries.find((item) => item.day === day)
      return diary ? copyDiary(diary) : null
    },

    async listDays() {
      const days = new Set([
        ...state.trades.map((trade) => trade.day),
        ...state.diaries.map((diary) => diary.day),
      ])
      return [...days].sort().reverse()
    },

    async listTrades(day) {
      const trades = day === undefined ? state.trades : state.trades.filter((trade) => trade.day === day)
      return trades.map(copyTrade)
    },
  }
}
