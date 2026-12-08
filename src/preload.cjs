const { contextBridge, ipcRenderer } = require("electron")

function call(channel, payload) {
  const sent = arguments.length > 1 ? ipcRenderer.invoke(channel, payload) : ipcRenderer.invoke(channel)
  return sent.then((result) => {
    if (!result || result.ok !== true) {
      throw new Error(result && result.error ? result.error : "That could not be saved.")
    }
    return result.value
  })
}

contextBridge.exposeInMainWorld("journalApi", {
  saveTrade: (input) => call("journal:saveTrade", input),
  updateTrade: (id, input) => call("journal:updateTrade", { id, input }),
  deleteTrade: (id) => call("journal:deleteTrade", id),
  listTrades: (day) => (day === undefined ? call("journal:listTrades") : call("journal:listTrades", day)),
  saveDiary: (input) => call("journal:saveDiary", input),
  updateDiary: (day, input) => call("journal:updateDiary", { day, input }),
  deleteDiary: (day) => call("journal:deleteDiary", day),
  getDiary: (day) => call("journal:getDiary", day),
  listDays: () => call("journal:listDays"),
  savedAt: () => call("journal:savedAt"),
})
