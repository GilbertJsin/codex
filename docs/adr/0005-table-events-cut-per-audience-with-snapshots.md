# Table events are cut per audience on the server, and clients catch up from snapshots

The table screens (`/dm`, `/tabletop`, `/play`) share one Campaign's state over Socket.IO, but they may not all see the same things. A Hidden Miniature, a Secret Roll's number, and a monster's AC and HP are the Campaign Owner's alone. So every client message is a request that the server checks, applies, and sends out as a fact. The server builds a separate copy of each fact for each of three audiences: Campaign Owner, Players and Tabletop Display (which gets the Players' copy). Nothing goes from one client to another, unlike today's `change-character`, and nothing is hidden only by the screen that draws it, since anyone who opens devtools would see it.

Each audience numbers its own facts. If one sequence were shared, a Player would see holes wherever the Campaign Owner moved a Hidden Miniature. Each hole would trigger a needless refetch and give away that something hidden had happened. A client gets a snapshot of the current state when it joins, and again whenever it sees a gap. Nothing is replayed fact by fact. The server handles one Campaign's requests one at a time, and that order is the order. Only what the next snapshot needs, plus the Combat Feed and the latest action's undo data, is saved. Drags, dice throws, Spell Animations and pings are never saved.

## Considered Options

- **Send everyone everything and filter on the screen:** simpler to build, but it leaks AC, HP, Hidden Miniatures and Secret Rolls to any Player with devtools.
- **Event sourcing (rebuilding state by replaying every fact):** gives exact replay and history, but it's a lot more machinery than a LAN table that only needs to catch up after a dropped phone. Reverse only ever undoes the latest action, so it needs no history beyond that.
- **One sequence for the whole Campaign:** simpler numbering, but once facts are cut per audience it leaves holes that cost snapshots and reveal hidden activity.
