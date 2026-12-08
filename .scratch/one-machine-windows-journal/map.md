# Spec for a one-machine Windows trading journal

## Destination

A written spec for a Windows desktop trading journal on one machine, ready to hand off and iterate on. The journal is for one person's forex day trades.

## Notes

Domain: a personal forex day-trade journal. Every session consults grilling and domain-modeling.

Standing shape, already fixed, not open on a ticket. A trade records: pair, direction, entry, exit, risk percent (typed by the trader, never calculated), result (win, loss, or break even), one feeling (calm, anxious, revenge, FOMO, or distracted), a feeling note, what went wrong, and followed or broke plus a sentence. A diary is one per trading day and records the same feeling list and a note for what went wrong that day. A saved trade or a saved diary can be edited. Delete removes that trade or that diary for good. The journal runs as a Windows desktop app on one machine.

## Decisions so far

<!-- the index: one line per closed ticket, enough to judge relevance, then zoom the link for the detail the ticket holds -->

## Not yet specified

- Which fields, other than risk percent and the followed-or-broke sentence, must be filled before a trade can be saved, and which must be filled before a diary can be saved. Entry and exit may still become a price, a time, or both, so that set is not stable yet.
- What edit may change on a saved trade or diary, and whether edit uses the same form as create.
- How trades are ordered inside a day. This waits on how many trades a day can hold, and on whether entry and exit are times.
- Where on the one machine the journal is stored, and in what form.
- What the trader sees when nothing has been saved yet, and how they move among a diary, its trades, and older days. This waits on what the first screen shows.
- Whether the spec names a Windows UI technology, or only the behavior.

## Out of scope

- Sharing the journal with other people. This effort is one person on one machine.
- A stored library of plan rules. A trade can say followed or broke, plus a sentence. The rules themselves are not kept.
- Pips, as a unit or a field.
- Money amounts: no profit or loss in currency, no balance, no position size in cash. Risk percent stays, and it is typed.
- Cloud: no sync, no backup service, no remote copy.
- Accounts: no broker connection, no login, no second user.
