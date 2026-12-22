# The table screens are a React front end inside Codex, and Torchlit is retired

In-person play needs three new screens: `/tabletop` for the Tabletop Display, `/dm` for the Campaign Owner, and `/play` for Players' phones. One Player action, such as an attack, touches the character sheet, a Miniature's square, a monster's hidden AC, Hold, the dice and the Combat Feed at once. So these screens live in Codex, which already has Users, Campaigns, Sessions, sheets and a socket room per Campaign, rather than in Torchlit (stock dungeon-revealer, with two shared passwords, one global map and no campaigns) or bridged across two servers. Maps, fog and Miniatures move into Codex. We reuse Torchlit's design (its data shape, permission rules and the split between in-progress and live fog), not its code. Stock Torchlit keeps running unchanged until Codex can replace it, and is then retired.

The three screens are a separate React front end served by Codex, alongside the existing Svelte client, not more Svelte. They are mostly separate screens with little UI shared with the existing pages. They are a three.js scene (map, fog, Bases, dice and Spell Animations, and later drawn 3D Miniatures), where React Three Fiber is the most mature fit. The project owner works in React. And Svelte's equivalent, Threlte, would first need Codex upgraded from Svelte 3 to 5. The cost is two front-end toolchains in one repo, and any UI shared with the Svelte pages has to be written twice.

## Considered Options

- **Bridge Codex and Torchlit:** gives a working map editor on day one, but Torchlit would need Codex sign-in, campaign scoping, a link between Miniatures and characters, and a second real-time channel between two servers with different auth, plus a separate upgrade off React 17 / three 0.126. That makes it the most total work, and the cross-server cost lasts forever.
- **Port Codex into Torchlit:** moves the larger app (~21k lines of Svelte client, plus auth and Campaigns) into the smaller one.
- **A new table app that both feed:** three apps' worth of integration work.
- **New screens in Svelte:** keeps one framework, but needs the Svelte 5 upgrade first, and the owner doesn't know Svelte.
