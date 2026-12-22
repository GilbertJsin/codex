# SRD datasets for combat data and Modifiers

Research for issue #69, feeding the data decisions in *Who resolves an attack* (#58). Checked on 2026-12-22 against the live APIs, the repos' default branches, and their licence files. Counts come from scripts run over the full JSON/YAML files, not from samples, unless marked "sampled".

## Candidates

1. **5e-bits: dnd5eapi.co / 5e-srd-api.** REST API, with the seed JSON in the repo.
2. **Open5e v2.** REST API at api.open5e.com, with Django fixture JSON in the repo.
3. **Foundry VTT `dnd5e` system compendium.** YAML pack sources with Active Effects.
4. **Wizards' own SRD 5.1 / 5.2.1.** The licensed text itself. It is published as PDF downloads only, with no machine-readable data ([dndbeyond.com/srd](https://www.dndbeyond.com/srd)).

## 1. Licence and attribution

### The SRD itself (Wizards, primary)

Source: the [D&D Beyond SRD page](https://www.dndbeyond.com/srd) (which `dnd.wizards.com/resources/systems-reference-document` now redirects to).

- SRD 5.1 is available under **both OGL 1.0a and CC-BY-4.0**, and the publisher chooses which. It was put under CC-BY-4.0 in January 2023. "Content you publish under Creative Commons must use its attribution terms as specified in its SRD 5.1 preamble."
- SRD 5.2 / 5.2.1 is **CC-BY-4.0 only**: "all new SRD versions will be released exclusively under Creative Commons". The latest is v5.2.1 (published 2025-05-01).
- SRD 5.1 and 5.2 can be used in the same product "as long as proper attribution is provided". The page says outright that VTTs carry no restrictions.
- CC-BY-4.0 requires only attribution. OGL 1.0a requires the full licence text, a section 15 copyright notice, and identification of the Open Game Content.

The attribution statements, as Foundry's README reproduces them ([foundryvtt/dnd5e README](https://github.com/foundryvtt/dnd5e/blob/6.2.x/README.md#licenses)):

> This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

> This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

Codex would use "5.2.1" in place of "5.2". The canonical wording is on the legal page of each SRD PDF, so copy it from there when implementing.

**Codex today:** `Legal.md` and the `README.md` Licenses section attribute SRD 5.1 under **OGL 1.0a**, which was inherited from upstream. Importing SRD 5.2.1 data would require adding the CC-BY-4.0 statement. Switching SRD 5.1 to CC-BY is optional but simpler.

### Per dataset

| Dataset | Code | Data |
|---|---|---|
| 5e-bits | MIT ([LICENSE.md](https://github.com/5e-bits/5e-srd-api/blob/main/LICENSE.md), also [packages/5e-database/LICENSE.md](https://github.com/5e-bits/5e-srd-api/blob/main/packages/5e-database/LICENSE.md)) | The README says "The underlying material is released using the Open Gaming License Version 1.0a" ([5e-database README](https://github.com/5e-bits/5e-srd-api/blob/main/packages/5e-database/README.md#license)). That statement predates the 2024 data: SRD 5.2 content can't be OGL, so in practice it is Wizards' CC-BY-4.0. The structuring itself sits in an MIT repo. |
| Open5e | "Modified MIT", which explicitly **excludes** "SRD content provided by 3rd-parties" and artwork (CC-BY-NC-4.0) ([LICENSE.md](https://github.com/open5e/open5e-api/blob/staging/LICENSE.md)) | Per document: `/v2/documents/` lists `srd-2014` as CC-BY-4.0 + OGL-1.0a, and `srd-2024` as CC-BY-4.0. Many other documents (Kobold Press, etc.) are OGL only, so filter to `srd-2014` / `srd-2024`. |
| Foundry dnd5e | MIT ([LICENSE.txt](https://github.com/foundryvtt/dnd5e/blob/6.2.x/LICENSE.txt)). The README: "The software component of this system is distributed under the MIT license." | SRD 5.1 and 5.2 under CC-BY-4.0 (README). Each record carries `system.source.license: CC-BY-4.0` and `rules: '2014'` or `'2024'`, e.g. `packs/_source/spells24/1st-level/bless.yml`. Images and icons have separate `LICENSE` files, so don't import them blindly. |

**What Codex must show:** the CC-BY-4.0 attribution statement for each SRD version it imports, e.g. in `Legal.md`, the README and an in-app credits/about spot. It's good practice to credit the dataset project too, as it is MIT and its notice must be kept with substantial copies of its code/data files. Nothing else is needed if OGL is dropped.

## 2. Where the data lives, maintenance, SRD version

| | 5e-bits | Open5e v2 | Foundry dnd5e |
|---|---|---|---|
| Repo | [5e-bits/5e-srd-api](https://github.com/5e-bits/5e-srd-api) (monorepo; last push 2026-12-19) | [open5e/open5e-api](https://github.com/open5e/open5e-api) (default branch `staging`; last push 2026-12-13) | [foundryvtt/dnd5e](https://github.com/foundryvtt/dnd5e) (default branch `6.2.x`; last push 2026-12-22) |
| Old repo | [5e-bits/5e-database](https://github.com/5e-bits/5e-database) is **archived** (last push 2026-10-02). Its README: "deprecated and archived. The database... now lives in the 5e SRD API repository". It is now `packages/5e-database`. | n/a | n/a |
| Files | JSON files: `packages/5e-database/src/{2014,2024}/en/5e-SRD-*.json` (2014 also in fr-FR, pt-BR). | Django fixtures: `data/v2/wizards-of-the-coast/{srd-2014,srd-2024}/*.json` (Spell, SpellCastingOption, Creature, CreatureAction, CreatureActionAttack, Armor, Weapon, WeaponProperty, ConditionDescription, ...). Normalised across files by foreign key. | YAML sources: `packs/_source/{spells,spells24,monsters,actors24,items,equipment24,effects,classfeatures,classes24,...}`. Built to LevelDB for Foundry. |
| API | `https://www.dnd5eapi.co/api/2014/...` and `/api/2024/...` (`/api/` redirects to 2014) | `https://api.open5e.com/v2/...` (`?document__key=srd-2024`) | none |
| SRD | 5.1 (2014) **and** 5.2 (2024): 319 / 339 spells, 334 / 341 monsters | 5.1 (`srd-2014`) **and** 5.2 (`srd-2024`): 319 / 339 spells, 325 / 331 creatures | 5.1 (`spells`, `monsters`) **and** 5.2 (`spells24`, `actors24`) |

All three keep the data in git, so Codex can import from a pinned commit at build time without depending on a live API.

## 3. Spell completeness

Records checked: Fireball, Fire Bolt, Scorching Ray, Bless, Bane, plus counts over every spell.

| Field | 5e-bits | Open5e v2 | Foundry |
|---|---|---|---|
| Attack type | `attack_type: "ranged"/"melee"` (2014: 16 spells; **missing** on scorching-ray, flame-blade, arcane-hand, dispel-evil-and-good. 2024: 21, all present) | `attack_roll: true/false` only, so melee vs ranged isn't in the field (it is in the prose). Scorching Ray is set correctly. | activity `type: attack` with melee/ranged and spell/weapon classification |
| Save ability | `dc.dc_type.index` (`"dex"`) | `saving_throw_ability: "dexterity"` | activity `type: save`, `ability: dex`, `dc.calculation: spellcasting` |
| Half on a success | `dc.dc_success: "half"/"none"/"other"`. 2024: 46 half. 2014: 31 half, and some 2014 spells whose prose says half lack it (call-lightning, flaming-sphere, spirit-guardians, glyph-of-warding...) | **not recorded** (confirmed on `srd-2024_fireball`) | `damage.onSave: half` (Fireball) |
| Damage dice & type | `damage.damage_type` + dice per level | `damage_roll: "8d6"`, `damage_types: ["fire"]` | `damage.parts[{number, denomination, types}]` |
| Per slot level | `damage_at_slot_level {"3":"8d6",...,"9":"14d6"}` | `casting_options[{type:"slot_level_4", damage_roll:"9d6"}...]`, also `target_count` per slot (Bless: 4...11) | `scaling: {mode: whole, number: 1}` (a rule, not a table) |
| Per character level (cantrips) | `damage_at_character_level {"1":"1d10","5":"2d10",...}` | `casting_options type: player_level_5/11/17` | cantrip scaling via formula |
| Area | `area_of_effect {type: "sphere", size: 20}` (2024 adds `emanation`); 88 (2014) / 85 (2024) spells | `shape_type`, `shape_size`, `shape_size_unit` (51 / 54 spells) | `target.template {type, size, units}` |

Caveat for 5e-bits: Scorching Ray's `damage_at_slot_level` is just `{"2":"2d6"}`, because the extra rays scale the count, not the dice. No dataset models "number of rays/beams" except Foundry, partially.

## 4. Monster completeness

Records checked: Adult Red Dragon (2014 and 2024), Ogre, plus counts over every monster.

| Field | 5e-bits | Open5e v2 | Foundry |
|---|---|---|---|
| AC | `armor_class: [{type, value: 19}]` | `armor_class: 19`, `armor_detail` | `attributes.ac {flat: 19, calc: natural}` |
| HP / hit dice | `hit_points: 256`, `hit_dice: "19d12"`, `hit_points_roll: "19d12+133"` | `hit_points: 256`, `hit_dice: "19d12 + 133"` | `hp.value: 256`, `hp.formula: 19d12 + 133` |
| Save bonuses | in `proficiencies[]` as `saving-throw-dex` with `value: 6` (proficient saves only) | `saving_throws {all six abilities}` (computed), plus `initiative_bonus` | per ability `proficient` flag; the bonus is computed |
| Resist / immune / vuln | `damage_resistances`, `damage_immunities: ["fire"]`, `damage_vulnerabilities`, `condition_immunities` | `resistances_and_immunities {damage_immunities: [{key: "fire"}], ...}` | `traits.di/dr/dv/ci` |
| Attack bonus & damage | `attack_bonus: 14`, `damage: [{damage_type, damage_dice: "2d10+8"}, {fire, "2d6"}]` (534 / 440 actions) | `attacks[{to_hit_mod: 14, reach: 10, damage_die_count: 1, damage_die_type: "D10", damage_bonus: 8, damage_type, extra_damage_*}]`, at most **two** damage parts (542 / 390 attacks) | activity `type: attack`, damage parts |
| Save-based actions (breath) | **DC and ability: yes** (`dc {dc_type: dex, dc_value: 21, success_type}`). **Recharge: yes** (`usage {type: "recharge on roll", dice: "1d6", min_value: 5}`). **Area: no**, prose only ("60-foot Cone"). **Half: 2024 reliable** (67/67 half-in-prose actions have `success_type: "half"`). 2014 has 4 misses, e.g. 2014 Adult Red Dragon Fire Breath is `"none"`. | **DC and ability: no**, prose only. **Recharge: yes** (`usage_limits {type: RECHARGE_ON_ROLL, param: 5}`). **Area: no.** **Half: no.** | **All of it as data:** `type: save`, `onSave: half`, `dc.calculation: con` (8 + prof + Con), `damage.parts 17d6 fire`, `target.template {type: cone, size: 60}`, `uses.recovery {period: recharge, formula: 5}` (2024 Adult Red Dragon) |
| Multiattack | `multiattack_type`, `actions[{action_name, count}]`, 2024 `action_options` | prose | prose / activities |
| Spellcasting | 2024: `spellcasting {dc: 20, modifier: 12, spells[{index, usage}]}` | prose | spell items on the actor |

## 5. Weapons and armor

| Field | 5e-bits | Open5e v2 | Foundry |
|---|---|---|---|
| Weapon properties | `properties[{index: finesse/light/thrown/ammunition/reach/heavy/loading/two-handed/versatile}]`; 2024 adds `mastery` | `WeaponPropertyAssignment` → ammunition, finesse, reach, thrown, ... plus mastery properties; `detail: "range 20/60"` | `system.properties` set |
| Damage | `damage {damage_dice: "1d4", damage_type}`; `two_handed_damage` for versatile | `damage_dice`, `damage_type` | damage base |
| Range | `range {normal: 5}`, `throw_range {normal: 20, long: 60}` | `range: 20`, `long_range: 60` | `range {value, long}` |
| Armor base AC / Dex / cap | `armor_class {base: 15, dex_bonus: true, max_bonus: 2}` (13 armors incl. shield in each version); 2024 heavy: `dex_bonus: false, max_bonus: 0` | `ac_base: 15, ac_add_dexmod: true, ac_cap_dexmod: 2` (12 / 13 armors) | `armor {value, dex}` + type (light/medium/heavy) |

All three cover Quick-Create's "AC from chosen armor" need equally well.

## 6. Modifiers (conditions and buffs as machine-readable effects)

**5e-bits:** prose only.
- Conditions are `{index, name, desc}` (2014) or `{index, name, description}` (2024), 15 each. Poisoned: `"- A poisoned creature has disadvantage on attack rolls and ability checks."`
- The Bless/Bane spell records have no effect fields.
- Rage (`/api/2014/features/rage`) is prose.

**Open5e v2:** prose only.
- `/v2/conditions/` has 21 records (15 SRD + 6 A5E) with `descriptions` only. Bless (`srd_bless`) has `target_count` per slot but no effect.

**Foundry dnd5e: yes, for most of them.** Active Effects carry `changes[{key, value, type}]`:

| Modifier | Foundry record | Changes |
|---|---|---|
| Bless | `spells24/1st-level/bless.yml`, effect "Blessed", `duration 60 s`, `expiry: turnStart` | `system.bonuses.abilities.save +1d4`, `bonuses.{mwak,rwak,msak,rsak}.attack +1d4` |
| Bane | `spells24/1st-level/bane.yml` | same keys, `-1d4` |
| Rage | `classes24/barbarian/class-features/rage.yml`, `duration 10` | `traits.dr.value` slashing / piercing / bludgeoning, `abilities.str.check.roll.mode 1` and `str.save.roll.mode 1` (advantage), `rolls.damage.mwak.bonus +@scale.barbarian.rage-damage` |
| Shield | `spells24/1st-level/shield.yml`, `expiry: sourceStart` | `attributes.ac.bonus 5` |
| Protection from Energy | `spells24/3rd-level/protection-from-energy.yml` | one effect per type: `traits.dr.value acid/cold/fire/...` |
| Haste | `spells24/3rd-level/haste.yml` | `ac.bonus 2`, `movement.multiplier 2`, `dex.save.roll.mode 1`, plus the lethargy effect |
| Shield of Faith | `spells24/1st-level/shield-of-faith.yml` | `ac.bonus 2` |
| Hunter's Mark | `spells24/1st-level/hunters-mark.yml` | **no changes**: the extra damage is handled by the spell's activity, not the effect |

The buff rows above were sampled, not exhaustive.

Foundry's **conditions and cover** (`packs/_source/effects/conditions/*.yml`) are different. They hold only a status id (`statuses: [poisoned]`, `[coverHalf]`) with `changes: []`. Their mechanics live in **code**, in `module/config.mjs`:

- `DND5E.conditionEffects` maps status ids to effects:
  - `attackDisadvantage: blinded, poisoned, prone, restrained`
  - `abilityCheckDisadvantage: poisoned`
  - `dexteritySaveDisadvantage: restrained`
  - `noMovement: grappled, paralyzed, petrified, restrained, unconscious`
  - `crawl: prone`
  - `initiativeAdvantage: invisible`, ...
- `DND5E.statusEffects.coverHalf` has `coverBonus: 2` and `coverThreeQuarters` has `coverBonus: 5`, in the `exclusiveGroup: "cover"`. `actor.mjs` `coverBonus` applies them to AC and Dex saves.

This code is MIT, so the tables can be copied with the notice kept. They are incomplete, though. For example, "attacks against a prone/restrained/paralyzed creature have advantage" and auto-crit within 5 ft. are partly handled elsewhere in Foundry's code.

**Translation is needed either way.** Foundry's keys (`system.bonuses.mwak.attack`, `@scale.barbarian.rage-damage`, `roll.mode`) are paths in Foundry's actor data model. Codex would have to map them onto its own Modifier shape (e.g. `{target: "attack" | "save" | "ac" | "damage", op: "add", value: "1d4"}`, `{resist: ["bludgeoning", "piercing", "slashing"]}`, `{advantage: "str.save"}`). That mapping is mechanical for the common keys.

No candidate defines the SRD conditions as pure data. Foundry comes closest (config tables in code). The other two are prose only.

## Comparison

| | 5e-bits (5e-srd-api) | Open5e v2 | Foundry dnd5e |
|---|---|---|---|
| Data licence | SRD (README says OGL; really CC-BY for 5.2), MIT repo | CC-BY-4.0 for srd-2014 / srd-2024; other docs OGL | CC-BY-4.0, tagged per record |
| Maintained | yes (5e-database archived → monorepo) | yes | yes, very active |
| Format | flat JSON per type + REST | normalised fixture JSON + REST | YAML, Foundry schema |
| SRD 5.1 / 5.2 | both | both | both |
| Spell attack / save / half | yes / yes / yes (2014 gaps) | attack bool / yes / **no** | yes / yes / yes |
| Spell damage per slot & cantrip | explicit tables | explicit casting_options | scaling rule |
| Spell area | yes | yes | yes |
| Monster AC / HP / saves / resists | yes | yes | yes |
| Monster attack bonus & damage | yes | yes (max 2 parts) | yes |
| Breath: DC / ability / half / area / recharge | yes / yes / yes (2024) / **no** / yes | **no / no / no / no** / yes | all yes |
| Weapons & armor (properties, AC, Dex cap) | yes | yes | yes |
| Modifiers (Bless, Bane, Rage, Shield...) | prose | prose | **machine-readable Active Effects** |
| Conditions, cover | prose | prose | status ids + MIT code tables (partial) |
| Import effort | lowest: shape is close to what Codex needs | medium: join several fixture files; save data missing | highest: Foundry schema, activities, `@` formulas |

## Recommendation

The user makes the final choice in a later grilling ticket. The evidence points to:

- **Spells, monsters, weapons and armor from 5e-bits** (`packages/5e-database/src/2024/en/` for SRD 5.2.1, or `2014/en/` for SRD 5.1), pinned to a commit and imported at build time.
  - It is the only flat JSON that carries "half on a success" and monster save DC + ability as data. Its 2024 set is clean on both (46 half spells, 67/67 half breath-type actions).
  - It still lacks monster action areas (cone/line size). Those would come from parsing the 2024 desc, which is now formulaic ("each creature in a 60-foot Cone"), or from Foundry.
  - If the 2014 set is chosen, a small patch list is needed: the 4 missing `attack_type` values and the few wrong `success_type` / `dc_success` values.
- **Modifier definitions from Foundry dnd5e:**
  - translate the Active Effects of the buffs Codex supports (Bless, Bane, Rage, Shield, Shield of Faith, Haste, Protection from Energy) into Codex's own Modifier shape;
  - take the condition and cover rules from Foundry's MIT `conditionEffects` / `statusEffects` tables, filled out by hand from the SRD text where they are incomplete.
  - This is a one-off, hand-reviewed conversion of roughly two dozen Modifiers, not a live dependency.
- **Open5e v2** offers nothing the other two don't: no half-on-success, and no monster save DC. Its only advantage is the per-slot `target_count`, which 5e-bits lacks.
- **Licence:** whichever data is used, switch Codex's attribution to the CC-BY-4.0 statements for each SRD version imported (5.2.1 requires it) in `Legal.md` and the README, and keep the MIT notices of the source projects with the imported files.
- **Open question for the grilling:** SRD 5.1 (2014), which matches Codex's current data, or SRD 5.2.1 (2024)? It drives which 5e-bits folder is imported and which Foundry packs (`spells` vs `spells24`) the Modifiers come from.
