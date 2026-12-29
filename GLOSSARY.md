# morii VTT

A self-hosted virtual tabletop for running tabletop RPG campaigns with a small, trusted group of people.

## People and roles

**User**:
A person with an account on this instance.
_Avoid_: Family member, account

**Admin**:
A **User** with instance-wide management rights over other **Users**.
_Avoid_: Owner, superuser

**Campaign Owner**:
The **User** who created a **Campaign** and controls it.
_Avoid_: Owner (on its own), GM

**Player**:
A **User** who has joined a **Campaign** through its invite. A **Campaign Owner** is never a **Player** in their own **Campaign**.
_Avoid_: Member, participant

**Sign-up**:
A person creating their own **User**.
_Avoid_: Registration, account creation

**Account Creation**:
An **Admin** creating a **User** for someone else, with a **Temporary Password**.
_Avoid_: Sign-up, invite

## Campaigns

**Campaign**:
An ongoing tabletop game, run by one **Campaign Owner** and joined by **Players**.
_Avoid_: Game, room

**Tabletop Display**:
A screen lying flat on the table that shows the battlemap to everyone seated around it, so physical **Miniatures** can stand on their **Bases**. It is a second screen of the **Campaign Owner**'s own computer, opened from their **Session**, but it only ever shows what **Players** may see.
_Avoid_: TV view, tabletop (on its own), player screen

**Send**:
The **Campaign Owner** putting what they have prepared, either the fog or the part of the battlemap in view, onto the **Tabletop Display**. Until then nobody else sees any of it. Fog and view are sent separately.
_Avoid_: Publish, push, go live

**Miniature**:
A character's or monster's figure on one battlemap. The same creature on another battlemap is another **Miniature**. On the **Tabletop Display** it is a physical figure standing on its **Base**; on the **Campaign Owner**'s and **Players**' screens it is shown as its portrait. Only the **Campaign Owner** places or removes one, except a **Player** placing their own **Summon**.
_Avoid_: Token, pog, standee

**Hidden**:
A **Miniature** the **Campaign Owner** has kept off the **Tabletop Display** and the **Players**' screens, even where the fog is cleared. Separate from fog, which hides whatever stands under it.
_Avoid_: Invisible, secret

**Controller**:
Whoever may move a **Miniature** and act for its creature: always the **Campaign Owner**, plus at most one **Player**. A **Player** controls their own character's **Miniatures**, and any **Companion**, **Summon** or other creature the **Campaign Owner** hands them.
_Avoid_: Owner, driver

**Companion**:
A lasting creature that belongs to a **Player**'s character, such as a familiar or a steed, keeping its own rules numbers from battlemap to battlemap and session to session. That **Player** is its **Controller**.
_Avoid_: Pet, summon, minion

**Summon**:
A temporary creature brought by a **Player**'s spell, placed by that **Player** within the spell's range, and gone when the spell ends or it drops to 0 hit points. The caster's **Player** is its **Controller**.
_Avoid_: Companion, conjuration, minion

**Base**:
The disc drawn on the **Tabletop Display** under a **Miniature**, marking the square the game holds it on. Spells, attacks and **Spell Animations** go by the **Base**, never by where the physical figure actually stands. Moving a **Miniature** moves its **Base** on a screen, and the physical figure is then moved onto it by hand.
_Avoid_: Token, marker, footprint

## Access

**Session**:
One signed-in device for a **User**, covering both Codex and **Torchlit** on that device. A **User** can hold several at once. Signing out of either app ends it, and so signs the **User** out of both apps on that device.
_Avoid_: Login, device

**Password Change**:
A **User** replacing their own password.
_Avoid_: Password reset

**Password Reset**:
An **Admin** setting another **User**'s password to a **Temporary Password** and ending all of that **User**'s **Sessions**. Someone on the host can do the same for any **User** with `yarn reset-password`, for when no other **Admin** can.
_Avoid_: Password change

**Temporary Password**:
A password set in a **Password Reset** or by an **Admin** in an **Account Creation**, which its **User** must replace through a **Password Change** before doing anything else.
_Avoid_: One-time password, reset code

## Neighbouring apps

**Torchlit**:
The map and fog-of-war app used alongside Codex at the table. It trusts Codex to say who a **User** is, but can never sign anyone in by itself.
_Avoid_: Map app, VTT

**Torchlit Sign-in**:
A **User** signing in to **Torchlit** by being sent to Codex and back. It joins the device's existing **Session**, or the **User** signs in to Codex first if there is none. Passwords are only ever typed into Codex.
_Avoid_: SSO, OAuth login

## Combat

**Combat Feed**:
The running record of what happened in combat: who acted on whom, the roll total, the outcome and the damage dealt. Everyone at the table sees it, but it never reveals what the **Campaign Owner** keeps hidden, such as a monster's AC or HP.
_Avoid_: Combat log, chat

**Hold**:
The **Campaign Owner**'s switch that keeps each combat result hidden until they confirm or override it. The dice are seen at once; the outcome waits. On by default.
_Avoid_: Pause, fudge mode

**Reverse**:
The **Campaign Owner** undoing the most recent confirmed action, putting back everything it changed. Only the latest action can be reversed, never an older one.
_Avoid_: Undo, rollback

**Modifier**:
Something attached to a creature that changes its rules numbers for a while, such as Bless, Rage, cover or a condition. It has a source, a target, what it changes and when it ends.
_Avoid_: Effect, buff, status

**Library**:
The spells, monsters, weapons, armor and **Modifiers** that combat can draw on: the free D&D rules content that comes with the app, plus whatever a **Campaign Owner** has added. Only a **Campaign Owner** adds to it, and what they add can be used in all their **Campaigns**.
_Avoid_: Compendium, database, SRD (for the whole of it)

**Rules Version**:
Which edition of the D&D 5e rules, 2014 or 2024, a **Library** entry is written for. Each **Campaign** has a default one, but can use entries from the other.
_Avoid_: Edition, ruleset

**Secret Roll**:
A roll by the **Campaign Owner** that nobody else sees: no dice on the **Tabletop Display**; in combat, only its outcome, never its number, in the **Combat Feed**; outside combat, it reaches the **Campaign Owner** alone. Chosen roll by roll; off by default.
_Avoid_: Hidden roll, GM roll, blind roll

**Physical Roll**:
A roll a **Player** throws with real dice and types in, which the game then uses as the roll. The **Campaign Owner** can turn these off for a **Campaign**.
_Avoid_: Manual roll, real roll

**Spell Animation**:
The visual of a spell or projectile drawn over the map, such as a fireball's blast. It changes nothing in the rules.
_Avoid_: Effect, spell effect
