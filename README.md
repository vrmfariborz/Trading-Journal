# Trading Journal

A local journal for one forex day trader. Trades and a diary stay on this machine. There is no account, no cloud, and no sharing.

## Open it on Windows

Install the long-term support version of Node.js from [nodejs.org](https://nodejs.org) if it is not already installed. Then double-click `start-journal.bat` in this folder.

The first time, that installs the window and opens the journal. After that, the same double-click opens it.

From a terminal in this folder, the same steps are:

```
npm install
npm start
```

## Where it is saved

On Windows the journal file is `%APPDATA%\TradingJournal\journal.json`. The app does not upload it.

## What you can record

A trade has a pair, long or short, entry, exit, the risk percent you type, a result (win, loss, or break even), a feeling (calm, anxious, revenge, FOMO, or distracted), a feeling note, what went wrong, and followed or broke plus a sentence. Entry and exit are whatever you type: a price, a time, or both. The result is the one you choose. The app does not calculate it, and it does not keep pips, money amounts, or a library of plan rules.

A diary is one per day you pick. It has the same five feelings and a note for what went wrong that day.

You can edit a trade or a diary after saving it. Delete removes that trade or that diary. There is no trash and no undo. Deleting a diary leaves that day's trades.
