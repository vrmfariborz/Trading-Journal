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
  keepPicture: (bytes, previous) => call("journal:keepPicture", { bytes, previous }),
  setTradePicture: (id, bytes) => call("journal:setTradePicture", { id, bytes }),
  discardPicture: (name) => call("journal:discardPicture", name),
  removePicture: (id) => call("journal:removePicture", id),
  pastePicture: (payload) => call("journal:pastePicture", payload),
  openPicture: (name) => call("journal:openPicture", name),
  listTrades: (day) => (day === undefined ? call("journal:listTrades") : call("journal:listTrades", day)),
  saveDiary: (input) => call("journal:saveDiary", input),
  updateDiary: (day, input) => call("journal:updateDiary", { day, input }),
  deleteDiary: (day) => call("journal:deleteDiary", day),
  getDiary: (day) => call("journal:getDiary", day),
  listDays: () => call("journal:listDays"),
  exportTrades: (from, to) => call("journal:exportTrades", { from, to }),
  savedAt: () => call("journal:savedAt"),
  chooseFolder: () => call("journal:chooseFolder"),
  useFolder: (directory) => call("journal:useFolder", directory),
  setDark: (on) => call("journal:setDark", on),
  portfolios: () => call("journal:portfolios"),
  usePortfolio: (id) => call("journal:usePortfolio", id),
  addPortfolio: (name) => call("journal:addPortfolio", name),
  renamePortfolio: (name) => call("journal:renamePortfolio", name),
  removePortfolio: () => call("journal:removePortfolio"),
})
