# PureScape

A low-poly 3D browser MMORPG inspired by classic tick-based RPGs. It runs as pure static files on GitHub Pages: Three.js and PeerJS load from a CDN, and every mesh, texture, icon and sound is generated in code.

## Play
**Official link: https://littlelemons16.github.io/PureScape/** (add `?landing` to always see the landing page; the game itself is at `/play.html`).

Open `index.html` (the landing page) or `play.html` (the game itself) through any static web server (or GitHub Pages), pick a username, class and colours, then choose **Enter World 1 (Live MMO)** or **Play Solo / Offline**.

- **PC:** click to walk or interact, right-click for options, drag to orbit the camera, scroll to zoom, WASD/arrows to move, Q/E to rotate, Space to use the nearest object, Enter to chat.
- **Mobile:** virtual joystick, tap to walk or interact, long-press for options, drag to orbit, pinch to zoom, and a context action button.

## The world
A 1,600 × 1,600-tile island (16× the original kingdom) that streams in around you:
- **Lumhaven** (the original kingdom) in the centre
- **Frostspire Peaks** — Hjalmar's Rest, the Frozen Mirror, Colossus Remains, frost wolves & ice trolls
- **Stormcrown Highlands** — the Prism Spire, crystal golems, runite and elder trees
- **Glimmerwood** — glowing mushroom forest, the Fae Circle and wisps
- **Saltmere Harbor & the Sapphire Coast** — piers, lighthouse, shark fishing, Smugglers' Cove
- **Verdant Vale** — the walled city of Highmarch and its windmill farmland
- **Sandreach Desert** — Qadir Oasis, the Obsidian Ziggurat and the Sunken Colossus
- **Mirefen Swamp** — Bogwater on stilts and the bog lurkers
- **Duskhollow** — the ruined abbey and the Wraith Lord
- **Mount Cinder** (PvP Ashlands) — lava flows, fire elementals and the Ember Drake
- **Three walled cities** — Thornbury (Glimmerwood), Greymantle (Stormcrown) and Duskhaven (Duskhollow): gates, a clock-tower square, market stalls, bank, church, inn and ~38 buildings each
- **Villages, market towns and castles** clustered around the towns and cities, with open wilds between them
- **Waystones** in every town and city for fast travel once attuned
- **Dungeons**: Frostfang Caverns (key from ice trolls, Combat 50) and the Abyssal Vault (key from the Wraith Lord, Combat 70) — clear sealed chambers to reach the boss, who can drop a full outfit
- **Wonders**: floating sky islands with waterfalls, the World Tree, desert stone arches, and northern lights over the frozen north

## Features
- 14 skills on the OSRS-style XP curve (1–99), including Firemaking and Thieving, combat levels 3–126, 0.6s game tick
- Melee, Ranged and Magic combat; prayers; spellbook with Home Teleport
- Woodcutting, Mining, Fishing, Cooking and Smithing (furnace + anvil)
- 3 multi-step quests, a 100-slot bank, Trading Post and shops
- P2P multiplayer (PeerJS) with overhead chat, trading, duels and the Ashlands PvP zone
- Auto-save to localStorage, plus export/import save codes for moving between PC and mobile
- 18 skills: Fletching, Crafting, Runecrafting (altar circle + rune essence) and Agility (obstacle course) join the original 14
- Optional email accounts (Firebase) with cloud saves, so one account works on every device (see below)

- **Quests:** 65 quests in play order (3 hand-written, 62 data-driven; class lessons are shown only to that class in `js/quests2.js`), from five starter tutorial quests (chop and burn, fish and cook, mine and smelt, first fight), through gentle Lumhaven errands to level-gated adventures across the realm.
- **Quests:** 38 quests in play order (3 hand-written, 35 data-driven in `js/quests2.js`), from five starter tutorial quests (chop and burn, fish and cook, mine and smelt, first fight), through gentle Lumhaven errands to level-gated adventures across the realm.
- **Grand Exchange:** buy/sell offers that fill over time (`js/ge.js`); building west of the castle.
- **Friends:** search by name, send/accept requests, see who is online (`js/friends.js`).
- **Deep Mine:** ladder from the Dwarven Mine to a huge underground cavern (300 x 104 tiles, rock halls and ~100 ore veins, richer ores the deeper you go) (`js/deepmine.js`).
- **Monsters:** ~6,000 spawn points in difficulty rings, streamed in near the player (`js/extras.js`, `js/combat.js`).
- **Dungeons:** Frostfang Caverns and the Abyssal Vault (keys, gates, bosses, outfits).

### Quality-of-life features (the "OSRS wishlist")
- **Toolbelt & coin pouch:** hammer, chisel, spade, tinderbox, fishing gear and coins never use backpack slots.
- **Stackable scroll boxes** (easy / medium / hard) from monsters and bosses.
- **Smithing aligned with gear levels** (rune gear = Smithing 40) and **reinforcing** metal gear to a "+" version at the anvil.
- **Dry-streak protection** on rare drops; **free running** outside combat.
- **HD toggle**, tile indicators, loot beams and a camera-zoom slider.

## Optional Supabase transport
Set `CONFIG.SUPABASE` in `js/config.js` (`enabled`, `url`, `anonKey`) to use Supabase Realtime instead of PeerJS.


## Email accounts (cloud saves)
Off by default. To switch it on (free Firebase plan):
1. Create a project at <https://console.firebase.google.com>.
2. **Build → Authentication → Get started → Email/Password → Enable.** Under Authentication → Settings → Authorized domains, add the domain the game is served from (e.g. `littlelemons16.github.io`).
3. **Build → Firestore Database → Create database**, then set these **Rules** and publish:
   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{db}/documents {
       match /users/{uid}/chars/{c} { allow read, write: if request.auth != null && request.auth.uid == uid; }
       match /groups/{g} { allow read, write: if request.auth != null; }
       match /hiscores/{h} { allow read: if true; allow write: if request.auth != null && h.matches(request.auth.uid + '_.*'); }
     }
   }
   ```
4. Project settings → Your apps → add a **Web app** and copy its config into `js/firebase-config.js` (`FIREBASE_CONFIG`).

The `hiscores` rule powers the World tab of the Hiscores (🏆 in the Skills tab): anyone can read it, but each player can only write their own characters' rows.

The `groups` rule lets signed-in Group Ironmen keep their group storage online, so members never need to be playing at the same time (without it, group storage still syncs whenever members meet in a world).

Then **☁️ Account** on the start menu lets players create an account / sign in. Signing in merges this device with the cloud (newest copy of each character wins) and every save is mirrored online. Last save wins if the same character is played on two devices at once.

## Multiplayer notes
Multiplayer is peer-to-peer (WebRTC through PeerJS): the first player into a world hosts it and everyone else connects through them. The game ships with several STUN/TURN relay servers so strict routers and mobile networks can still connect, the host sends keep-alive beats, silent connections are dropped after about 12 seconds, and if the host leaves the rest of the group elects a new host and reconnects. Phones that sleep reconnect when they wake, and tapping the connection label (top of the screen) retries by hand. There is no game server: nothing in the world is stored online, only characters (locally, or in your email account).

## What's new (v3.x highlights)
- **Towns laid out like real towns:** planned villages along the trails, Highmarch avenues, market towns framed by houses, paved castle courtyards, big fenced pens, a wheat field and a dairy pen.
- **Monster lairs** (camps, nests, graveyards, dens, circles) instead of random packs, with quiet countryside between.
- **Gathering like old-school:** your axe or pickaxe sets the swing time (bronze 4.0s ... crystal 1.0s) and skill level shaves off more; dragon, infernal and crystal tools with special attacks, felling axes and forester's rations. Get them from the great bosses, a smouldering stone and the singing bowl at the Prism Spire.
- **Toolbelt window** (🧰 button in the backpack), **friends that belong to you** (kept across characters and synced to your account), a Friends page on the start menu with **Join** buttons, and a performance readout in Settings.
- **Own relay for multiplayer:** if players cannot connect, add your own TURN server in `js/turn-config.js`.
