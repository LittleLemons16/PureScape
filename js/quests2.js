// ============================================================================
// PureScape — quests2.js
// A data-driven quest engine plus a big batch of new quests spread over the
// whole island. Each quest is a list of steps:
//   talk  – speak to an NPC            bring – hand items to an NPC
//   kill  – defeat N monsters          goto  – reach a place
//   skill – reach a skill level        have  – gather items (no hand-in yet)
// ============================================================================
import { G, Bus, log } from './config.js';
import { Audio } from './audio.js';
import { QUESTS, questVisible, currentQuest, questStar, sortQuests, QUEST_BY_ID, ITEMS, talk, choose, closeDialogue, hasItem, removeItem, addItem, setQuestStage, completeQuest, questDone, questStage, renderQuests, setQuestTalkHook } from './inventory.js';
import { addXp, SKILL_BY_ID, combatLevel } from './skills.js';
import { spawnGroundItem } from './combat.js';
import { ENEMY_SPAWNS } from './world.js';

// ---- step helpers ---------------------------------------------------------
const T = (npc, text, lines, tip) => ({ kind: 'talk', npc, text, lines, tip });
const K = (mon, n, text, style, tip) => ({ kind: 'kill', mon, n, text, style, tip });
const Y = (n, text) => ({ kind: 'bury', n, text });
const B = (npc, items, text, lines) => ({ kind: 'bring', npc, items, text, lines });
const G2 = (x, z, r, text) => ({ kind: 'goto', x, z, r, text });
const gp = (s) => (s.dyn && G.sites && G.sites[s.dyn]) || s;   // some quest places are only known once the world is built
const S = (skill, lvl, text, tip) => ({ kind: 'skill', skill, lvl, text, tip });
// any bow you strung yourself counts for "a shortbow"
const ALT = { shortbow: ['shortbow', 'oak_shortbow', 'willow_shortbow', 'maple_shortbow', 'yew_longbow'] };
const heldId = (id, n) => (ALT[id] || [id]).find((a) => hasItem(a, n)) || null;
const H = (items, text, tip) => ({ kind: 'have', items, text, tip });
/** Story lines can name their speaker: "@you: ..." is you, "@Captain Yusra: ..." anyone else; plain lines are the quest NPC. */
const spk = (t, who) => { const m = /^@([^:]+):\s*([\s\S]*)$/.exec(t); return m ? [m[1].toLowerCase() === 'you' ? 'player' : m[1], m[2]] : [who, t]; };

const DEFS = [
  { id: 'hens', name: 'The Great Hen Heist', giver: 'farmer', who: 'Farmer Giles',
    start: 'Talk to Farmer Giles on his farm west of the castle.',
    intro: ['Goblins have been nicking my eggs! Those green thieves from the village to the west.', 'Teach them a lesson — five of them should do — then bring me three eggs to restock.'],
    steps: [K('goblin', 5, 'Defeat <b>5 goblins</b> in Goblin Village (west of the farm).'), H([['egg', 3]], 'Collect <b>3 eggs</b> from the hens\' nests.'), B('farmer', [['egg', 3]], 'Give the eggs to <b>Farmer Giles</b>.', ['Splendid! The hens will be laying again in no time. Take this for your trouble.'])],
    reward: { xp: { strength: 700, hitpoints: 500 }, items: [['farmer_hat', 1]] } },
  { id: 'pike', name: "Old Pike's Supper", giver: 'fisher', who: 'Old Pike',
    start: 'Talk to Old Pike on the river dock in Lumhaven.',
    intro: ['My belly\'s rumbling and my bones are too old to cook. Net me some shrimp and cook them on the dock fire.', 'Four well-cooked shrimp will do.'],
    steps: [H([['shrimp', 4]], 'Net shrimp at the river and <b>cook 4 shrimp</b> on a fire.'), B('fisher', [['shrimp', 4]], 'Bring <b>4 cooked shrimp</b> to Old Pike.', ['Ahh, perfect! Not a burnt one among them. You\'ll make a fine angler.'])],
    reward: { xp: { fishing: 800, cooking: 600 } } },
  { id: 'bronze', name: "Thrain's Bronze Order", giver: 'smith', who: 'Thrain the Smith',
    start: 'Talk to Thrain the Smith at the Dwarven Mine furnace.',
    intro: ['A big order for the castle guard and I\'m out of bars! Mine copper and tin, smelt them at my furnace.', 'Bring me six bronze bars and I\'ll make it worth your while.'],
    steps: [H([['bronze_bar', 6]], 'Mine copper and tin, then <b>smelt 6 bronze bars</b> at the furnace.'), B('smith', [['bronze_bar', 6]], 'Bring <b>6 bronze bars</b> to Thrain.', ['Fine, even bars. You have a smith\'s hand! Here, a pickaxe worth having.'])],
    reward: { xp: { smithing: 1500, mining: 800 }, items: [['iron_pickaxe', 1]] } },
  { id: 'bramfire', name: "The Hermit's Fire", giver: 'bram', who: 'Hermit Bram',
    start: 'Talk to Hermit Bram in Lumhaven Woods (east, over the river).',
    intro: ['Cold nights out here. A man needs a proper fire, and I\'ve no tinder and my axe is blunt.', 'Bring me eight logs, and get yourself skilled at firelighting first — Firemaking level 5.'],
    steps: [S('firemaking', 5, 'Reach <b>Firemaking level 5</b> (light logs with your tinderbox).'), H([['logs', 8]], 'Chop <b>8 logs</b>.'), B('bram', [['logs', 8]], 'Give the logs to <b>Hermit Bram</b>.', ['Warm at last! The woods thank you.'])],
    reward: { xp: { firemaking: 1000, woodcutting: 800 } } },
  { id: 'hunger', name: "Hestia's Hunger", giver: 'cook', who: 'Cook Hestia',
    start: 'Talk to Cook Hestia in the Lumhaven castle kitchen.',
    intro: ['The Duke\'s guests have eaten me out of meat! Cows graze west of the castle.', 'Fetch five pieces of cooked meat — cook the raw beef on a fire.'],
    steps: [K('cow', 5, 'Defeat <b>5 cows</b> west of the castle.'), H([['cooked_meat', 5]], 'Cook <b>5 pieces of meat</b>.'), B('cook', [['cooked_meat', 5]], 'Deliver the meat to <b>Cook Hestia</b>.', ['Wonderful! The kitchen is saved.'])],
    reward: { xp: { cooking: 1800, attack: 500 }, items: [['chef_hat', 1]] } },
  { id: 'courier', name: "The Courier's Round", giver: 'citizen', who: 'Citizen', req: {},
    start: 'Talk to a Citizen in Highmarch.',
    intro: ['I\'ve a sealed letter that must cross the whole island, but my knees are done for.', 'Take it to the Harbour Master in Saltmere, then on to the merchant in Qadir Oasis, and finally Old Mother Moss in Bogwater.'],
    steps: [T('harbormaster', 'Deliver the letter to <b>Harbour Master Coralie</b> in Saltmere Harbor (east).', ['A letter from Highmarch? Ah — thank you. Take this reply to Qadir.']), T('oasis_merchant', 'Take the reply to <b>Merchant Zahra</b> in Qadir Oasis (south).', ['Hmm, yes, I\'ve been expecting this. Please carry my answer to Bogwater.']), T('mossmother', 'Take the answer to <b>Old Mother Moss</b> in Bogwater (west).', ['Heh heh, news from the whole island, and in your hands! You travel well, dearie.']), T('citizen', 'Report back to the <b>Citizen</b> in Highmarch.', ['All delivered? You\'re a marvel! Here\'s your payment.'])],
    reward: { xp: { thieving: 1500, hitpoints: 800 } } },
  { id: 'cryptgate', name: 'Trouble at the Crypt Gate', giver: 'guard', who: 'Castle Guard', req: { cb: 15 }, reqText: 'Requires Combat level 15.',
    start: 'Talk to a Castle Guard on the castle walls.',
    intro: ['The skeletons of Hollowmere Crypt are stirring — far too many of them.', 'If you\'re up to it, break eight of those bone-rattlers and report back.'],
    steps: [K('skeleton', 8, 'Defeat <b>8 skeletons</b> in Hollowmere Crypt (far west).'), T('guard', 'Report to a <b>Castle Guard</b>.', ['Eight? The captain will hear of this. Here — the castle\'s thanks.'])],
    reward: { xp: { attack: 2000, defence: 2000 } } },
  { id: 'wolves', name: 'Wolves at the Door', giver: 'jarl', who: 'Jarl Hjalmar', req: { cb: 25 }, reqText: 'Requires Combat level 25.',
    start: 'Talk to Jarl Hjalmar in Hjalmar\'s Rest (north).',
    intro: ['The frost wolves have grown bold; they took two of my hounds last night.', 'Slay six of them in the snows, and my hall will feast in your name.'],
    steps: [K('frost_wolf', 6, 'Defeat <b>6 frost wolves</b> around Hjalmar\'s Rest.'), T('jarl', 'Return to <b>Jarl Hjalmar</b>.', ['The wolves howl no more! A true shield-maiden — or shield-bearer — of the north.'])],
    reward: { xp: { defence: 2500, strength: 1500 } } },
  { id: 'wisps', name: "The Queen's Lanterns", giver: 'faequeen', who: 'Queen Elowen', req: { cb: 25 }, reqText: 'Requires Combat level 25.',
    start: 'Talk to Queen Elowen in the Fae Circle (Glimmerwood).',
    intro: ['The glimmer wisps have gone wild — they snuff out my lanterns and spoil the elder trees.', 'Quiet eight of them, mortal, and I will teach you a little of the old magic.'],
    steps: [K('wisp', 8, 'Defeat <b>8 glimmer wisps</b> in Glimmerwood.'), T('faequeen', 'Return to <b>Queen Elowen</b>.', ['The lanterns glow again. Take this gift of starlight.'])],
    reward: { xp: { magic: 3000, woodcutting: 1500 } } },
  { id: 'smugglers', name: "Smuggler's Reckoning", giver: 'harbormaster', who: 'Harbour Master Coralie', req: { cb: 30 }, reqText: 'Requires Combat level 30.',
    start: 'Talk to Harbour Master Coralie in Saltmere Harbor.',
    intro: ['Smugglers have been stealing from our ships and hiding in the cove to the south.', 'Deal with six of them and I\'ll see you rewarded handsomely.'],
    steps: [K('pirate', 6, 'Defeat <b>6 smugglers</b> in the cove south of Saltmere.'), T('harbormaster', 'Return to <b>Harbour Master Coralie</b>.', ['The docks are safe again. Here\'s the harbour\'s purse.'])],
    reward: { xp: { ranged: 3000, hitpoints: 1500 } } },
  { id: 'sands', name: "Kasim's Buried Secret", giver: 'oasis_elder', who: 'Elder Kasim', req: { cb: 35 }, reqText: 'Requires Combat level 35.',
    start: 'Talk to Elder Kasim in Qadir Oasis.',
    intro: ['Bandits and scorpions plague the dunes, and they have found a way into the old tombs.', 'Clear six scorpions and six bandits from the sands and I will tell you what lies beneath.'],
    steps: [K('scorpion', 6, 'Defeat <b>6 sand scorpions</b> in the Sandreach Desert.'), K('bandit', 6, 'Defeat <b>6 desert bandits</b>.'), T('oasis_elder', 'Return to <b>Elder Kasim</b>.', ['The tombs are quiet at last. The desert remembers its friends.'])],
    reward: { xp: { strength: 4000, defence: 2000 } } },
  { id: 'brew', name: "Mother Moss's Brew", giver: 'mossmother', who: 'Old Mother Moss', req: { cb: 35, skills: { mining: 30 } }, reqText: 'Requires Combat level 35 and Mining level 30.',
    start: 'Talk to Old Mother Moss in Bogwater (west).',
    intro: ['A proper swamp brew needs a lurker\'s bile and a bit of coal for the cauldron, dearie.', 'Slay five bog lurkers and bring me six lumps of coal — the good stuff lies deep in the Dwarven Mine.'],
    steps: [K('bog_lurker', 5, 'Defeat <b>5 bog lurkers</b> in Bogwater.'), H([['coal', 6]], 'Mine <b>6 coal</b> (found in the Deep Mine, down the ladder in the Dwarven Mine).'), B('mossmother', [['coal', 6]], 'Bring the coal to <b>Old Mother Moss</b>.', ['Heh heh, delicious! You\'ve a witch\'s patience.'])],
    reward: { xp: { magic: 2500, mining: 2500 } } },
  { id: 'deepdelve', name: 'Delve Deeper', giver: 'smith', who: 'Thrain the Smith', req: { skills: { mining: 40 } }, reqText: 'Requires Mining level 40.',
    start: 'Talk to Thrain the Smith at the Dwarven Mine.',
    intro: ['The richest veins are beneath us — the Deep Mine, reached by the ladder in the canyon.', 'Climb down, mine five coal and three gold ore, and bring them to me. Gold needs Mining level 40, mind.'],
    steps: [G2(-100, 744, 60, 'Climb down the <b>mine shaft ladder</b> into the Deep Mine.'), H([['coal', 5], ['gold_ore', 3]], 'Mine <b>5 coal</b> and <b>3 gold ore</b> in the Deep Mine.'), B('smith', [['coal', 5], ['gold_ore', 3]], 'Bring the ore to <b>Thrain the Smith</b>.', ['Gold! Real gold. The deep has treated you well.'])],
    reward: { xp: { mining: 5000, smithing: 3000 } } },
  { id: 'abbeycandle', name: "The Abbey's Last Candle", giver: 'abbey_monk', who: 'Brother Ansel', req: { cb: 60, quests: ['ashfall'] }, reqText: 'Requires Combat level 60 and the quest "The Demon of Ashfall".',
    start: 'Talk to Brother Ansel at Duskhollow Abbey (south-west).',
    intro: ['The Wraith Lord drains the abbey\'s light. Our last candle still burns, but not for long.', 'First thin the ghosts that serve him. Then, if you dare, end the Wraith Lord himself.'],
    steps: [K('ghost', 6, 'Defeat <b>6 Duskhollow ghosts</b>.'), K('wraith_lord', 1, 'Slay the <b>Wraith Lord</b> in Duskhollow Abbey.'), T('abbey_monk', 'Return to <b>Brother Ansel</b>.', ['The abbey is free... the candle burns bright. Bless you, hero.'])],
    reward: { xp: { prayer: 6000, defence: 4000 } }, qp: 2 },
  { id: 'forge', name: 'Heart of the Forge', giver: 'frostsmith', who: 'Brynja the Smith', req: { cb: 70, skills: { smithing: 40 } }, reqText: 'Requires Combat level 70 and Smithing level 40.',
    start: 'Talk to Brynja the Smith in Hjalmar\'s Rest.',
    intro: ['My forge needs fire from a living flame — the fire elementals of the Ashlands carry it.', 'Defeat three, and bring me four gold bars to temper the new crucible.'],
    steps: [K('fire_elemental', 3, 'Defeat <b>3 fire elementals</b>.'), H([['gold_bar', 4]], 'Smelt <b>4 gold bars</b>.'), B('frostsmith', [['gold_bar', 4]], 'Bring the gold bars to <b>Brynja</b>.', ['The crucible sings! Take this, you have earned every coin.'])],
    reward: { xp: { smithing: 5000, attack: 3000 } }, qp: 2 },
  { id: 'drake', name: 'The Ember Drake', giver: 'highmarch_mayor', who: 'Lord Aldric', req: { cb: 80, quests: ['ashfall'] }, reqText: 'Requires Combat level 80 and the quest "The Demon of Ashfall".',
    start: 'Talk to Lord Aldric in Highmarch.',
    intro: ['A great Ember Drake nests in the volcano and its fire reaches even our walls.', 'Only the strongest dare face it. Slay the drake, and Highmarch will name you its champion.'],
    steps: [K('ember_drake', 1, 'Slay the <b>Ember Drake</b> at the volcano.'), T('highmarch_mayor', 'Return to <b>Lord Aldric</b>.', ['The drake is dead! Highmarch bows to you, champion.'])],
    reward: { xp: { attack: 6000, strength: 6000, defence: 6000 }, items: [['amulet_of_power', 1]] }, qp: 3 },
  { id: 'grandtour', name: 'The Grand Tour', giver: 'tutor_tip', who: 'Lumhaven Guide',
    start: 'Talk to the Lumhaven Guide in the castle courtyard.',
    intro: ['You\'ve seen Lumhaven — now see the realm! Three great walled cities stand far from here.', 'Visit Thornbury in the east, Greymantle in the northern highlands and Duskhaven in the south-west. Touch each city\'s waystone and you can travel back any time.'],
    steps: [G2(320, -120, 22, 'Visit the city of <b>Thornbury</b> (east, in Glimmerwood).'), G2(440, -360, 22, 'Visit the city of <b>Greymantle</b> (north-east, in the Stormcrown Highlands).'), G2(-500, 360, 22, 'Visit the city of <b>Duskhaven</b> (south-west, in Duskhollow).'), T('tutor_tip', 'Tell the <b>Lumhaven Guide</b> about your travels.', ['All three? You\'re a true traveller now. Take this for the road.'])],
    reward: { xp: { hitpoints: 1500, thieving: 1000 } } },
  // ---- batch 2: everyday errands around Lumhaven -------------------------------------------------
  { id: 'ratcatcher', name: 'The Rat Catcher', giver: 'guard', who: 'Castle Guard',
    start: 'Talk to the Castle Guard in the Lumhaven courtyard.',
    intro: ['Rats in the grain stores again! The cook is threatening to quit.', 'Clear out a dozen of the beasts and report back to me.'],
    steps: [K('rat', 12, 'Defeat <b>12 giant rats</b> around Lumhaven.'), T('guard', 'Report back to the <b>Castle Guard</b>.', ['Twelve rats! The grain stores are safe. Here, for your trouble.'])],
    reward: { xp: { attack: 400, strength: 400, hitpoints: 300 } } },
  { id: 'shopstock', name: 'Timber for the Shop', giver: 'shopkeeper', who: 'Shopkeeper',
    start: 'Talk to the Shopkeeper at the Lumhaven General Store.',
    intro: ['I need good oak for new shelves, but my back is not what it was.', 'Learn to fell oak trees, and bring me six oak logs.'],
    steps: [S('woodcutting', 15, 'Reach <b>Woodcutting level 15</b> so you can chop oak trees.'), H([['oak_logs', 6]], 'Chop <b>6 oak logs</b> from oak trees.'), B('shopkeeper', [['oak_logs', 6]], 'Bring the oak logs to the <b>Shopkeeper</b>.', ['Lovely grain on these! The shelves will be the pride of the street.'])],
    reward: { xp: { woodcutting: 1500 } } },
  { id: 'bramweb', name: "Bram's Web Trouble", giver: 'bram', who: 'Hermit Bram',
    start: 'Talk to Hermit Bram at his hut east of Lumhaven.',
    intro: ['Spiders have spun their webs across my path and I cannot get out of my own door!', 'Drive off six of them, then bring me five logs to burn the webs away.'],
    steps: [K('giant_spider', 6, 'Defeat <b>6 giant spiders</b> near Bram\'s hut.'), H([['logs', 5]], 'Chop <b>5 logs</b> for Bram.'), B('bram', [['logs', 5]], 'Bring the logs to <b>Hermit Bram</b>.', ['A fine blaze! The webs are gone and I can finally go for a walk.'])],
    reward: { xp: { firemaking: 1200, hitpoints: 600 } } },
  { id: 'chapelbones', name: 'Bones for the Chapel', giver: 'aldous', who: 'Father Aldous',
    start: 'Talk to Father Aldous at the chapel south-east of the castle.',
    intro: ['The dead must be laid to rest, and restless ones disturbed my graveyard last night.', 'Put down four zombies, and bring me eight bones so I may bury them properly.'],
    steps: [K('zombie', 4, 'Defeat <b>4 zombies</b> that wander near the graves.'), H([['bones', 8]], 'Collect <b>8 bones</b> from fallen monsters.'), B('aldous', [['bones', 8]], 'Bring the bones to <b>Father Aldous</b>.', ['May they rest in peace. You have done a holy service.'])],
    reward: { xp: { prayer: 1200 } } },
  { id: 'troutfeast', name: 'A Trout for the Tavern', giver: 'fisher', who: 'Old Pike',
    start: 'Talk to Old Pike on the river dock in Lumhaven.',
    intro: ['The tavern wants proper trout, not shrimp. Real fishing, with a rod and bait.', 'Learn to fly-fish, catch four trout, cook them well and bring them to me.'],
    steps: [S('fishing', 20, 'Reach <b>Fishing level 20</b> to catch trout.'), H([['raw_trout', 4]], 'Catch <b>4 trout</b> with a fishing rod and bait.'), H([['trout', 4]], '<b>Cook the trout</b> on a fire.'), B('fisher', [['trout', 4]], 'Bring the cooked trout to <b>Old Pike</b>.', ['Four fat trout! The tavern will pay handsomely.'])],
    reward: { xp: { fishing: 2000, cooking: 1500 } } },
  { id: 'ironorder', name: "Thrain's Iron Order", giver: 'smith', who: 'Thrain the Smith',
    start: 'Talk to Thrain the Smith at the Dwarven Mine furnace.',
    intro: ['The castle wants iron, real iron, and I only trust hands that have learned the craft.', 'Reach Smithing level 15, smelt me five iron bars and I will pay well.'],
    steps: [S('smithing', 15, 'Reach <b>Smithing level 15</b> so you can smelt iron.'), H([['iron_bar', 5]], 'Mine and smelt <b>5 iron bars</b>.'), B('smith', [['iron_bar', 5]], 'Bring the iron bars to <b>Thrain</b>.', ['Fine, even bars. You have the makings of a smith.'])],
    reward: { xp: { smithing: 3000, mining: 1000 }, items: [['iron_axe', 1]] } },
  { id: 'dustyledgers', name: 'Dusty Ledgers', giver: 'banker', who: 'Banker',
    start: 'Talk to the Banker in the Lumhaven bank.',
    intro: ['Old ledgers were taken into the crypt for safe-keeping, and the dead have claimed them.', 'Defeat five skeletons in the crypt and I will see you rewarded.'],
    steps: [K('skeleton', 5, 'Defeat <b>5 skeletons</b> in the Hollowmere Crypt.'), T('banker', 'Tell the <b>Banker</b> the crypt is quieter.', ['Wonderful. The bank is in your debt.'])],
    reward: { xp: { attack: 900, defence: 700, hitpoints: 600 } } },
  { id: 'seerwalk', name: "Mirela's Vision", giver: 'seer', who: 'Seer Mirela',
    start: 'Talk to Seer Mirela in the Lumhaven courtyard.',
    intro: ['I have seen smoke in the west and iron in the north, but I cannot read the omens from here.', 'Walk the road for me. See the goblin village and the Dwarven Mine, and tell me what you find.'],
    steps: [G2(-104, 2, 18, 'Visit <b>Goblin Village</b> in the west.'), G2(8, -125, 26, 'Visit the <b>Dwarven Mine</b> in the north.'), T('seer', 'Tell <b>Seer Mirela</b> what you saw.', ['The omens are clear now. You walk with luck, traveller.'])],
    reward: { xp: { magic: 900, hitpoints: 400 } } },
  // ---- batch 3: errands across the wider realm ---------------------------------------------------
  { id: 'giles_flour', name: "Giles' Flour", giver: 'farmer', who: 'Farmer Giles',
    start: 'Talk to Farmer Giles on his farm west of the castle.',
    intro: ['The baker wants flour and I\'ve no time to grind it myself with all these hens about.', 'Pick some wheat, grind it at the mill, and bring me two sacks of flour.'],
    steps: [H([['sack_of_flour', 2]], 'Pick wheat and grind <b>2 sacks of flour</b> at the millstone.'), B('farmer', [['sack_of_flour', 2]], 'Bring the flour to <b>Farmer Giles</b>.', ['Smooth and white! The baker will be delighted.'])],
    reward: { xp: { cooking: 500, hitpoints: 300 } } },
  { id: 'quill_research', name: "Quill's Research", giver: 'scholar', who: 'Scholar Quill',
    start: 'Talk to Scholar Quill near the Lumhaven library.',
    intro: ['I am writing a history of the Hollowmere Crypt, but I am far too frightened to go and see it.', 'Visit the crypt, thin out the skeletons so I can work in peace, and tell me what you saw.'],
    steps: [G2(-165, 10, 22, 'Visit the <b>Hollowmere Crypt</b> in the west.'), K('skeleton', 3, 'Defeat <b>3 skeletons</b> in the crypt.'), T('scholar', 'Report back to <b>Scholar Quill</b>.', ['Fascinating! You have a gift for field research.'])],
    reward: { xp: { magic: 700, hitpoints: 500 } } },
  { id: 'pell_ore', name: "Pell's Ore Shipment", giver: 'merchant', who: 'Merchant Pell',
    start: 'Talk to Merchant Pell in Highmarch.',
    req: { skills: { mining: 15 } }, reqText: 'Requires Mining level 15.',
    intro: ['A trader is only as good as his stock, and mine is rubbish. I need ore for the smiths.', 'Bring me five iron ore and five copper ore, and I will pay you well.'],
    steps: [H([['iron_ore', 5], ['copper_ore', 5]], 'Mine <b>5 iron ore</b> and <b>5 copper ore</b> in the Dwarven Mine.'), B('merchant', [['iron_ore', 5], ['copper_ore', 5]], 'Bring the ore to <b>Merchant Pell</b> in Highmarch.', ['Good quality! My smiths will be pleased.'])],
    reward: { xp: { mining: 2500 } } },
  { id: 'gage_plate', name: "Gage's Iron Order", giver: 'armourer', who: 'Armourer Gage',
    start: 'Talk to Armourer Gage in Highmarch.',
    req: { skills: { smithing: 15 } }, reqText: 'Requires Smithing level 15.',
    intro: ['A knight\'s kit takes a lot of iron, and my supplier has vanished.', 'Smelt me six iron bars and I will make it worth the trip.'],
    steps: [H([['iron_bar', 6]], 'Smelt <b>6 iron bars</b>.'), B('armourer', [['iron_bar', 6]], 'Bring the bars to <b>Armourer Gage</b> in Highmarch.', ['Clean bars. You know your way around a furnace.'])],
    reward: { xp: { smithing: 3000 } } },
  { id: 'seraphine_runes', name: "Seraphine's Runes", giver: 'archmage', who: 'Archmage Seraphine',
    start: 'Talk to Archmage Seraphine at the Prism Spire.',
    req: { skills: { magic: 13 } }, reqText: 'Requires Magic level 13.',
    intro: ['Even an archmage runs short of the basics. My apprentices burn through them.', 'Bring me fifty air runes and fifty mind runes, and I will teach you a little respect for the craft.'],
    steps: [H([['air_rune', 50], ['mind_rune', 50]], 'Gather <b>50 air runes</b> and <b>50 mind runes</b> (buy them or take them from goblins).'), B('archmage', [['air_rune', 50], ['mind_rune', 50]], 'Bring the runes to <b>Archmage Seraphine</b>.', ['Excellent. Magic is built on good habits.'])],
    reward: { xp: { magic: 4000 } } },
  { id: 'tamsin_wolves', name: 'Wolves Among the Sheep', giver: 'vale_farmer', who: 'Farmer Tamsin',
    start: 'Talk to Farmer Tamsin in the vale south-east of Highmarch.',
    req: { cb: 20 }, reqText: 'Requires Combat level 20.',
    intro: ['Wolves have been creeping down from the hills and my flock is shrinking.', 'Drive off five of them and the sheep will sleep easy again.'],
    steps: [K('wolf', 5, 'Defeat <b>5 wolves</b> near the vale.'), T('vale_farmer', 'Tell <b>Farmer Tamsin</b> the flock is safe.', ['Thank you! Not a sheep lost since. Take this for your trouble.'])],
    reward: { xp: { attack: 1500, strength: 1500, hitpoints: 1000 } } },
  { id: 'ulf_furs', name: "Ulf's Furs", giver: 'frontier', who: 'Ulf the Trader',
    start: 'Talk to Ulf the Trader in Hjalmar\'s Rest.',
    req: { cb: 30 }, reqText: 'Requires Combat level 30.',
    intro: ['The frost wolves have been scaring off my customers, and the furs would sell well down south.', 'Hunt five of them and I will see you rewarded.'],
    steps: [K('frost_wolf', 5, 'Defeat <b>5 frost wolves</b> in the frostlands.'), T('frontier', 'Show <b>Ulf the Trader</b> the job is done.', ['Business will pick up now. Here is your share.'])],
    reward: { xp: { hitpoints: 2000, defence: 1500 } } },
  { id: 'zahra_caravan', name: "Zahra's Caravan", giver: 'oasis_merchant', who: 'Merchant Zahra',
    start: 'Talk to Merchant Zahra at the oasis.',
    req: { cb: 30 }, reqText: 'Requires Combat level 30.',
    intro: ['My caravan will not cross the sands while scorpions nest on the road.', 'Clear six of them and the trade routes open again.'],
    steps: [K('scorpion', 6, 'Defeat <b>6 scorpions</b> in the desert.'), T('oasis_merchant', 'Tell <b>Merchant Zahra</b> the road is clear.', ['The caravans will roll again. You have my thanks, and my discount.'])],
    reward: { xp: { attack: 2500, defence: 2000, hitpoints: 1500 } } },
  { id: 'fen_salmon', name: "Fen's Salmon", giver: 'bogfisher', who: 'Fen the Fisher',
    start: 'Talk to Fen the Fisher at Bogwater.',
    req: { skills: { fishing: 30 } }, reqText: 'Requires Fishing level 30.',
    intro: ['The witch\'s brew is a dreadful thing, but she pays for fish.', 'Catch three salmon and I will split the coin with you.'],
    steps: [H([['raw_salmon', 3]], 'Catch <b>3 salmon</b> with a rod and bait.'), B('bogfisher', [['raw_salmon', 3]], 'Bring the salmon to <b>Fen the Fisher</b> at Bogwater.', ['Plump and fresh! The old witch will be pleased.'])],
    reward: { xp: { fishing: 3500 } } },
  { id: 'pirate_trouble', name: 'Pirate Trouble', giver: 'sailor', who: 'Sailor',
    start: 'Talk to the Sailor on the docks of Saltmere.',
    req: { cb: 35 }, reqText: 'Requires Combat level 35.',
    intro: ['Pirates have been raiding the harbour. Our guard is stretched thin.', 'Beat back four of them and I will tell the harbour master you are a friend of the port.'],
    steps: [K('pirate', 4, 'Defeat <b>4 pirates</b> along the coast.'), T('sailor', 'Tell the <b>Sailor</b> the pirates are beaten back.', ['Bless you. The seas feel safer already.'])],
    reward: { xp: { attack: 3000, strength: 2000, defence: 2000 } } },
  // ---- batch 4: the new skills and the far corners -----------------------------------------------
  { id: 'bow_guard', name: 'A Bow for the Guard', giver: 'reyna', who: 'Captain Reyna',
    start: 'Talk to Captain Reyna in the Lumhaven courtyard.',
    req: { skills: { fletching: 5 } }, reqText: 'Requires Fletching level 5.',
    intro: ['My archers are down to their last bows, and the fletcher has run off.', 'Take a knife to some logs, string a shortbow, and bring it to me.'],
    steps: [H([['shortbow', 1]], 'Make a <b>shortbow</b> with Fletching (knife on logs, then add a bow string).'), B('reyna', [['shortbow', 1]], 'Bring the shortbow to <b>Captain Reyna</b>.', ['Fine work! The archers will thank you.'])],
    reward: { xp: { fletching: 1500, ranged: 800 } } },
  { id: 'lap_honour', name: 'Lap of Honour', giver: 'tutor_tip', who: 'Lumhaven Guide',
    start: 'Talk to the Lumhaven Guide in the castle courtyard.',
    intro: ['Every adventurer should be nimble. There is an obstacle course east of Lumhaven.', 'Train your Agility to level 10 and come back to me.'],
    steps: [S('agility', 10, 'Reach <b>Agility level 10</b> on the agility course east of Lumhaven.'), T('tutor_tip', 'Tell the <b>Lumhaven Guide</b> how you got on.', ['Nimble as a cat! Well done.'])],
    reward: { xp: { agility: 1500, hitpoints: 600 } } },
  { id: 'essence_magic', name: 'Essence of Magic', giver: 'archmage', who: 'Archmage Seraphine',
    start: 'Talk to Archmage Seraphine at the Prism Spire.',
    req: { skills: { runecrafting: 5 } }, reqText: 'Requires Runecrafting level 5.',
    intro: ['Runes do not grow on trees. They are made from rune essence at the altars of the Runecrafting Circle (a gold star on your map shows the way).', 'Essence comes from one place only: the Rune Essence Mine. <b>Wizard Orrin</b> at the Circle will teleport you there, and the huge rocks never run dry. Bring a pickaxe.', 'Each altar answers only to its talisman. Here is a <b>water talisman</b>: carry it to the blue Water altar. I need <b>thirty water runes</b>.'],
    give: [['bronze_pickaxe', 1, 'tool'], ['water_talisman', 1]], refill: ['water_talisman'],
    steps: [{ ...G2(-218, 100, 24, 'Travel to the <b>Runecrafting Circle</b> — follow the <b>gold star</b> on your minimap / world map (you need a <b>pickaxe</b>).'), dyn: 'rc' }, { ...H([['water_rune', 30]], 'Ask <b>Wizard Orrin</b> to <b>Teleport</b> you to the Rune Essence Mine, mine essence, use the portal back, then with the <b>water talisman</b> in your pack craft <b>30 water runes</b> at the blue <b>Water altar</b>.'), dyn: 'rc' }, B('archmage', [['water_rune', 30]], 'Bring the water runes to <b>Archmage Seraphine</b>.', ['Cleanly made. You have the makings of a runecrafter.'])],
    reward: { xp: { runecrafting: 3000, magic: 1000 } } },
  { id: 'willow_crown', name: 'A Crown of Willow', giver: 'faequeen', who: 'Queen Elowen',
    start: 'Talk to Queen Elowen in Glimmerwood.',
    req: { skills: { woodcutting: 30 } }, reqText: 'Requires Woodcutting level 30.',
    intro: ['A queen is crowned by the forest itself. Bring me willow, fresh and green.', 'Eight willow logs, and I shall weave something worthy.'],
    steps: [H([['willow_logs', 8]], 'Chop <b>8 willow logs</b> from willow trees.'), B('faequeen', [['willow_logs', 8]], 'Bring the willow to <b>Queen Elowen</b>.', ['Lovely. The wood sings. Take this with my thanks.'])],
    reward: { xp: { woodcutting: 4000 } } },
  { id: 'steel_jarl', name: 'Steel for the Jarl', giver: 'frostsmith', who: 'Brynja the Smith',
    start: 'Talk to Brynja the Smith in Hjalmar\'s Rest.',
    req: { skills: { smithing: 30 } }, reqText: 'Requires Smithing level 30.',
    intro: ['The Jarl wants steel for his warriors, and my forge is already busy.', 'Smelt me five steel bars. Iron and coal, mind, and a steady hand.'],
    steps: [H([['steel_bar', 5]], 'Smelt <b>5 steel bars</b> (iron ore + 2 coal each).'), B('frostsmith', [['steel_bar', 5]], 'Bring the bars to <b>Brynja</b>.', ['Sound steel. The Jarl will be pleased.'])],
    reward: { xp: { smithing: 5000, mining: 2000 } } },
  { id: 'trolls_gate', name: 'Trolls at the Gate', giver: 'jarl', who: 'Jarl Hjalmar',
    start: 'Talk to Jarl Hjalmar in Hjalmar\'s Rest.',
    req: { cb: 50 }, reqText: 'Requires Combat level 50.',
    intro: ['Ice trolls have been testing our walls at night. They grow bolder every week.', 'Cut down three of them and the town will sleep soundly.'],
    steps: [K('ice_troll', 3, 'Defeat <b>3 ice trolls</b> in the frostlands.'), T('jarl', 'Tell <b>Jarl Hjalmar</b> the trolls are broken.', ['Three trolls! Skalds will sing of this. Take your reward.'])],
    reward: { xp: { attack: 5000, strength: 5000, defence: 4000, hitpoints: 3000 } } },
  { id: 'lobster_supper', name: 'Lobster Supper', giver: 'harbormaster', who: 'Harbour Master Coralie',
    start: 'Talk to Harbour Master Coralie at Saltmere.',
    req: { skills: { fishing: 40 } }, reqText: 'Requires Fishing level 40.',
    intro: ['The harbour council dines tonight, and they want lobster, not shrimp.', 'Catch three, cook them properly, and bring them to me.'],
    steps: [H([['lobster', 3]], 'Catch lobsters with a lobster pot and <b>cook 3 lobsters</b>.'), B('harbormaster', [['lobster', 3]], 'Bring the lobsters to <b>Coralie</b>.', ['Magnificent! The council will not stop talking about it.'])],
    reward: { xp: { fishing: 6000, cooking: 4000 } } },
  { id: 'desert_wells', name: 'The Dry Wells', giver: 'oasis_elder', who: 'Elder Kasim',
    start: 'Talk to Elder Kasim at the oasis.',
    req: { cb: 25 }, reqText: 'Requires Combat level 25.',
    intro: ['The wells beyond the dunes have been fouled by sand scarabs.', 'Drive off four of the beasts so the water runs clean.'],
    steps: [K('sand_scarab', 4, 'Defeat <b>4 sand scarabs</b> in the desert.'), T('oasis_elder', 'Tell <b>Elder Kasim</b> the wells are safe.', ['The water will run sweet again. Thank you, traveller.'])],
    reward: { xp: { attack: 2500, strength: 2500, hitpoints: 1500 } } },
  { id: 'prayer_candles', name: 'Candles of Prayer', giver: 'abbey_monk', who: 'Brother Ansel',
    start: 'Talk to Brother Ansel at the abbey.',
    intro: ['We burn bone-wax candles for the dead, and the abbey stores are bare.', 'Bring me twelve bones and I shall light the candles for you.'],
    steps: [H([['bones', 12]], 'Collect <b>12 bones</b> from fallen monsters.'), B('abbey_monk', [['bones', 12]], 'Bring the bones to <b>Brother Ansel</b>.', ['May the candles burn bright. You have our gratitude.'])],
    reward: { xp: { prayer: 5000 } } },
  { id: 'mayor_march', name: "The Mayor's March", giver: 'highmarch_mayor', who: 'Lord Aldric',
    start: 'Talk to Lord Aldric in Highmarch.',
    intro: ['I want to know the road to the Prism Spire is safe, but my guards are needed here.', 'Walk it for me. Visit the Prism Spire in the north-east and report back.'],
    steps: [G2(513, -470, 28, 'Visit the <b>Prism Spire</b> in the far north-east.'), T('highmarch_mayor', 'Report to <b>Lord Aldric</b>.', ['You walked the whole road? A tough one, you.'])],
    reward: { xp: { agility: 2500, hitpoints: 1500 } } },
  // ---- starter tutorial quests (OSRS "Tutorial Island" style): the Lumhaven Guide teaches the basic skills ----
  { id: 'tut_welcome', name: 'Welcome to Lumhaven', giver: 'tutor_tip', who: 'Lumhaven Guide',
    start: 'Talk to the Lumhaven Guide in the castle courtyard.',
    intro: ['Welcome, adventurer! I will show you the ropes. First, the essentials: where to keep your gold and where to spend it.', 'Say hello to Banker Osric (west side of the courtyard) and Shopkeeper Edda (east side), then come back to me.'],
    steps: [T('banker', 'Talk to <b>Banker Osric</b> (west side of the courtyard).', ['Welcome! Anything you can\'t carry, I will keep safe in your bank. Come see me any time.']), T('shopkeeper', 'Talk to <b>Shopkeeper Edda</b> (east side of the courtyard).', ['Hello there! Tools, runes, arrows and more. I buy almost anything too.']), T('tutor_tip', 'Return to the <b>Lumhaven Guide</b>.', ['Now you know where to bank and where to shop. Right-click anything to see what you can do with it!'])],
    reward: { xp: { hitpoints: 100 } }, qp: 1 },
  { id: 'tut_logs', name: 'Chop and Burn', giver: 'tutor_tip', who: 'Lumhaven Guide', req: { quests: ['tut_welcome'] }, reqText: 'Finish "Welcome to Lumhaven" first.',
    start: 'Talk to the Lumhaven Guide in the castle courtyard.',
    intro: ['Fire! Every adventurer needs it. You already carry a bronze axe and a tinderbox.', 'Click a tree to chop four logs, then use the tinderbox on the logs to light a fire. Reach Firemaking level 2.'],
    steps: [H([['logs', 4]], 'Chop <b>4 logs</b> from a tree (click a tree with your axe in your pack).', 'Trees are all around the castle. Click one and wait; logs land in your backpack.'), S('firemaking', 2, 'Light the logs: use your <b>tinderbox</b> on the logs. Reach <b>Firemaking level 2</b>.', 'Click the logs in your backpack and pick Light. Stand clear of the fire to keep going.'), T('tutor_tip', 'Return to the <b>Lumhaven Guide</b>.', ['A crackling fire! You can cook food on it, too. That is the next lesson.'])],
    reward: { xp: { woodcutting: 150, firemaking: 100 } }, qp: 1 },
  { id: 'tut_fish', name: 'First Catch', giver: 'tutor_tip', who: 'Lumhaven Guide', req: { quests: ['tut_logs'] }, reqText: 'Finish "Chop and Burn" first.',
    start: 'Talk to the Lumhaven Guide in the castle courtyard.',
    intro: ['Now for supper. Take your small fishing net to the river dock and net some shrimp.', 'Then cook them on a fire (use the raw shrimp on a fire or a range). Burnt ones do not count, so catch five and reach Cooking level 2.'],
    steps: [H([['raw_shrimp', 5]], 'Net <b>5 raw shrimp</b> at the river (click the fishing spot with your net in your pack).', 'The river dock is just east of the castle. Click the sparkling water.'), S('cooking', 2, 'Cook the shrimp on a fire. Reach <b>Cooking level 2</b>.', 'Click a fire (or the range in the castle kitchen) while holding raw food.'), T('tutor_tip', 'Return to the <b>Lumhaven Guide</b>.', ['Delicious! Food heals you in a fight, so keep some in your pack.'])],
    reward: { xp: { fishing: 150, cooking: 100 }, items: [['shrimp', 3]] }, qp: 1 },
  { id: 'tut_mine', name: 'Rocks and Ore', giver: 'tutor_tip', who: 'Lumhaven Guide', req: { quests: ['tut_fish'] }, reqText: 'Finish "First Catch" first.',
    start: 'Talk to the Lumhaven Guide in the castle courtyard.',
    intro: ['Metal makes the world go round. The Dwarven Mine is north of the castle. Mine one copper ore and one tin ore with your pickaxe.', 'Then smelt them together at the furnace into a bronze bar.'],
    steps: [H([['copper_ore', 1], ['tin_ore', 1]], 'Mine <b>1 copper ore</b> and <b>1 tin ore</b> in the Dwarven Mine (click a rock with your pickaxe).', 'The mine is north of the castle. Copper and tin rocks are the brown and grey ones.'), H([['bronze_bar', 1]], 'Smelt them into <b>1 bronze bar</b> at the furnace (click the furnace).', 'The furnace is in the mine. Click it with both ores in your backpack.'), T('tutor_tip', 'Return to the <b>Lumhaven Guide</b>.', ['A bronze bar! With a hammer and an anvil you can turn that into a weapon.'])],
    reward: { xp: { mining: 150, smithing: 100 } }, qp: 1 },
  { id: 'tut_fight', name: 'First Blood', giver: 'tutor_tip', who: 'Lumhaven Guide', req: { quests: ['tut_mine'] }, reqText: 'Finish "Rocks and Ore" first.',
    start: 'Talk to the Lumhaven Guide in the castle courtyard.',
    intro: ['Last lesson: combat. Open the Combat tab to choose a fighting style and make sure your weapon is wielded (right-click it in your backpack).', 'Chickens on the farm west of the castle are gentle practice. Defeat three. Eat food when your health orb turns red!'],
    steps: [K('chicken', 3, 'Defeat <b>3 chickens</b> on the farm west of the castle.', undefined, 'Click a chicken to fight. Eat food from your backpack if your health orb gets low.'), T('tutor_tip', 'Return to the <b>Lumhaven Guide</b>.', ['Well fought! You are ready for real adventures. Check the Quest tab for what to do next, and talk to Cook Hestia in the castle kitchen.'])],
    reward: { xp: { attack: 120, strength: 120, defence: 120, hitpoints: 100 } }, qp: 1 },
  { id: 'tut_bread', name: 'Daily Bread', giver: 'cook', who: 'Cook Hestia', req: { quests: ['tut_fish'] }, reqText: 'Finish "First Catch" first.',
    start: 'Talk to Cook Hestia in the Lumhaven castle kitchen (north-west of the courtyard).',
    intro: ['A cook needs to know bread! I will lend you flour and milk. Right-click the sack of flour in your pack and choose <b>Make dough</b>.', 'Then use the dough on a fire or range to bake it, and bring me the bread.'],
    give: [['sack_of_flour', 1], ['bucket_of_milk', 1]], refill: ['bread_dough', 'bread', 'sack_of_flour'],
    steps: [H([['bread_dough', 1]], 'Right-click the <b>sack of flour</b> and choose <b>Make dough</b>.'), H([['bread', 1]], 'Cook the dough on a <b>fire or range</b> to bake <b>bread</b>.'), B('cook', [['bread', 1]], 'Bring the <b>bread</b> to Cook Hestia.', ['Golden and warm! You will never go hungry now. Bread heals more than shrimp.'])],
    reward: { xp: { cooking: 150 } }, qp: 1 },
  { id: 'tut_smith', name: 'Anvil Basics', giver: 'smith', who: 'Thrain the Smith', req: { quests: ['tut_mine'] }, reqText: 'Finish "Rocks and Ore" first.',
    start: 'Talk to Thrain the Smith at the Dwarven Mine furnace.',
    intro: ['You have the bar, now the anvil. Take this bar from my stock. Your hammer is on your toolbelt already.', 'Stand at the anvil, click it, and smith a bronze dagger. Bring it back to me.'],
    give: [['bronze_bar', 1]], refill: ['bronze_bar', 'bronze_dagger'],
    steps: [H([['bronze_dagger', 1]], 'Click an <b>anvil</b> and smith a <b>bronze dagger</b>.'), B('smith', [['bronze_dagger', 1]], 'Show the dagger to <b>Thrain</b>.', ['Clean edges! Daggers strike fast. Keep smithing and you will make armour next.'])],
    reward: { xp: { smithing: 150 } }, qp: 1 },
  { id: 'tut_bury', name: 'Bury the Dead', giver: 'aldous', who: 'Father Aldous', req: { quests: ['tut_fight'] }, reqText: 'Finish "First Blood" first.',
    start: 'Talk to Father Aldous at the chapel south-east of the castle.',
    intro: ['Monsters leave bones behind. Burying them honours the fallen and trains Prayer, which protects you in battle.', 'Here are three bones. Right-click each one in your pack and choose <b>Bury</b>.'],
    give: [['bones', 3]], refill: ['bones'],
    steps: [Y(3, 'Bury <b>3 bones</b> (right-click bones, then Bury). Open the Prayer tab to see your points.'), T('aldous', 'Return to <b>Father Aldous</b>.', ['Saradin smiles on you. Visit the chapel altar to recharge your prayer points whenever you run low.'])],
    reward: { xp: { prayer: 60 } }, qp: 1 },
  { id: 'tut_ranged', name: 'Bow Lessons', classes: ['ranger'], giver: 'reyna', who: 'Captain Reyna', req: { quests: ['tut_fight'] }, reqText: 'Finish "First Blood" first.',
    start: 'Talk to Captain Reyna in the Lumhaven castle courtyard.',
    intro: ['A ranger fights from afar. Wield your shortbow, put your arrows in the ammo slot, and pick your target.', 'Practise on chickens. Four should do it. Pick up and reuse arrows when you can.'],
    steps: [K('chicken', 4, 'Defeat <b>4 chickens</b> with your <b>shortbow</b> (arrows in the ammo slot).', 'ranged'), T('reyna', 'Report to <b>Captain Reyna</b>.', ['Fine shooting! Keep your quiver stocked. Arrows are sold in the armoury.'])],
    reward: { xp: { ranged: 200 } }, qp: 1 },
  { id: 'tut_magic', name: 'Spell Lessons', classes: ['mage'], giver: 'reyna', who: 'Captain Reyna', req: { quests: ['tut_fight'] }, reqText: 'Finish "First Blood" first.',
    start: 'Talk to Captain Reyna in the Lumhaven castle courtyard.',
    intro: ['A mage lives by runes. Wield your staff of air and open the Spellbook to choose Wind Strike.', 'Cast it on chickens. Four should do it. Mind runes run out, so keep some spare.'],
    steps: [K('chicken', 4, 'Defeat <b>4 chickens</b> with <b>Wind Strike</b> (staff wielded, mind runes in your pack).', 'magic'), T('reyna', 'Report to <b>Captain Reyna</b>.', ['Well cast! Runes are sold in the magic shop. Train Magic to unlock stronger spells.'])],
    reward: { xp: { magic: 200 } }, qp: 1 },
  // ---- high-level quests for experienced adventurers ----
  { id: 'stars_spells', name: 'Stars and Spells', giver: 'archmage', who: 'Archmage Seraphine', req: { cb: 60, skills: { magic: 70 } }, reqText: 'Requires Combat level 60 and Magic level 70.',
    start: 'Talk to Archmage Seraphine at the Prism Spire (far north-east).',
    intro: ['The crystal golems drink the Spire\'s starlight and grow bold. Thin them out before they spill into the valley.', 'Three golems should quiet the Spire. Mind their stone fists.'],
    steps: [K('crystal_golem', 3, 'Defeat <b>3 crystal golems</b> near the Prism Spire.'), T('archmage', 'Return to <b>Archmage Seraphine</b>.', ['The Spire hums again. You have a mage\'s courage and a warrior\'s nerve.'])],
    reward: { xp: { magic: 9000, defence: 3000 } }, qp: 2 },
  { id: 'warden_rest', name: 'Rest for the Warden', giver: 'abbey_monk', who: 'Brother Ansel', req: { cb: 70, quests: ['abbeycandle'] }, reqText: 'Requires Combat level 70 and "The Abbey\'s Last Candle".',
    start: 'Talk to Brother Ansel at Duskhollow Abbey (south-west).',
    intro: ['The Gravewarden of Hollowmere Crypt has not rested since the abbey fell. His armour rattles in my dreams.', 'Put him to rest, and the dead will lie quiet.'],
    steps: [K('gravewarden', 1, 'Defeat the <b>Gravewarden</b> in the crypt west of Lumhaven.'), T('abbey_monk', 'Return to <b>Brother Ansel</b>.', ['The crypt is silent at last. Saradin keep you.'])],
    reward: { xp: { attack: 8000, strength: 8000, prayer: 5000 } }, qp: 2 },
  { id: 'elder_wood', name: 'Songs of the Elder Wood', giver: 'faequeen', who: 'Queen Elowen', req: { skills: { woodcutting: 75 } }, reqText: 'Requires Woodcutting level 75.',
    start: 'Talk to Queen Elowen in the Fae Circle (Glimmerwood).',
    intro: ['The elder trees sing when cut, and I would hear their song once more. Only a master woodcutter may take their wood.', 'Bring me five elder logs, and treat the trees kindly.'],
    steps: [H([['elder_logs', 5]], 'Chop <b>5 elder logs</b> from elder trees (Woodcutting 75).'), B('faequeen', [['elder_logs', 5]], 'Give the elder logs to <b>Queen Elowen</b>.', ['Listen... the song carries on in the wood. Thank you, woodcutter.'])],
    reward: { xp: { woodcutting: 12000, crafting: 3000 } }, qp: 2 },
  { id: 'shark_hunter', name: 'The Shark Hunter', giver: 'harbormaster', who: 'Harbour Master Coralie', req: { skills: { fishing: 76, cooking: 80 } }, reqText: 'Requires Fishing level 76 and Cooking level 80.',
    start: 'Talk to Harbour Master Coralie in Saltmere.',
    intro: ['A banquet for the whole harbour, and nothing less than sharks will do. They only bite for the very best anglers.', 'Land three sharks, cook them properly, and bring them here.'],
    steps: [H([['shark', 3]], 'Catch and cook <b>3 sharks</b> (harpoon in deep water; cook at a range).'), B('harbormaster', [['shark', 3]], 'Bring the sharks to <b>Harbour Master Coralie</b>.', ['Magnificent! Not a burnt one among them. The harbour will feast tonight.'])],
    reward: { xp: { fishing: 15000, cooking: 15000 } }, qp: 2 },
  { id: 'master_smith', name: 'Master of the Forge', giver: 'frostsmith', who: 'Brynja the Smith', req: { skills: { smithing: 80 }, quests: ['forge'] }, reqText: 'Requires Smithing level 80 and "Heart of the Forge".',
    start: 'Talk to Brynja the Smith in Hjalmar\'s Rest.',
    intro: ['You have the crucible\'s fire in you. Now show me your best work: an adamant platebody, hammered true.', 'Bring it and I will name you a master.'],
    steps: [H([['adamant_platebody', 1]], 'Smith an <b>adamant platebody</b> at an anvil.'), B('frostsmith', [['adamant_platebody', 1]], 'Show it to <b>Brynja</b>.', ['Perfect joins, perfect temper. You are a master smith now.'])],
    reward: { xp: { smithing: 20000 } }, qp: 2 },
  { id: 'frostfang_hunt', name: "Frostfang's Hunt", giver: 'jarl', who: 'Jarl Hjalmar', req: { cb: 90, quests: ['drake'] }, reqText: 'Requires Combat level 90 and "The Ember Drake".',
    start: 'Talk to Jarl Hjalmar in Hjalmar\'s Rest (far north).',
    intro: ['The great wolf Frostfang stalks the peaks and takes our hunters. No one has lived to claim his pelt.', 'You have slain a drake. Slay the wolf, and Hjalmar\'s Rest is yours to command.'],
    steps: [K('frostfang', 1, 'Defeat <b>Frostfang</b> on the frozen peaks.'), T('jarl', 'Return to <b>Jarl Hjalmar</b>.', ['Frostfang is dead! Sing it in every hall of the north.'])],
    reward: { xp: { attack: 15000, strength: 15000, defence: 15000, hitpoints: 10000 } }, qp: 3 },
  { id: 'hollow_end', name: 'The End of the Hollow King', giver: 'highmarch_mayor', who: 'Lord Aldric', req: { cb: 100, quests: ['frostfang_hunt'] }, reqText: 'Requires Combat level 100 and "Frostfang\'s Hunt".',
    start: 'Talk to Lord Aldric in Highmarch.',
    intro: ['Beneath the realm lies the Hollow King, lord of the deep dark. He has waited longer than our kingdoms have stood.', 'Only a true champion can end him. Take the dungeon road, and do not come back until it is done.'],
    steps: [K('hollow_king', 1, 'Defeat the <b>Hollow King</b> in the deep dungeon.'), T('highmarch_mayor', 'Return to <b>Lord Aldric</b>.', ['The Hollow King is no more! You are the champion of the realm. Wear that title well.'])],
    reward: { xp: { attack: 25000, strength: 25000, defence: 25000, hitpoints: 20000 }, items: [['amulet_of_power', 1]] }, qp: 5 },
  // ---- longer story quests that tie the newer skills together -------------------------------------------------------------
  { id: 'drowned_crown', name: 'The Drowned Crown', giver: 'captain_saltmere', who: 'Captain Marlow', req: { cb: 60 }, reqText: 'Requires Combat level 60. Sailing helps.',
    start: 'Talk to Captain Marlow at Saltmere Harbour.',
    intro: ['Ships are going missing between here and Qadir. No wreckage, no survivors. Just a green sky, and then nothing.', '@you: Pirates?', 'Pirates I could live with. The old sailors talk about the Stormcaller, a drowned king of the sea who wants his crown back.', 'Captain Yusra at Port Qadir has been asking questions too. Sail down and talk to her.'],
    steps: [T('captain_qadir', 'Sail to <b>Port Qadir</b> and talk to <b>Captain Yusra</b>.', ['Marlow sent you? Good. I have lost two ships myself.', '@you: What did they find?', 'Pirates have been picking over the wrecks. Find them, and find out what they took.']),
      K('pirate', 4, 'Defeat <b>4 pirates</b> along the coast.', undefined, 'Pirates haunt the coast south of Saltmere.'),
      H([['sea_chart', 1]], 'Find a <b>sea chart fragment</b> (salvage wreckage while sailing, or ask a captain about Charts).', 'Sail between ports and click floating wreckage to salvage it.'),
      B('captain_saltmere', [['sea_chart', 1]], 'Bring the chart to <b>Captain Marlow</b>.', ['Look at this: every lost ship crossed the same patch of sea, off the Sapphire Coast.', '@you: Then that is where I am going.', 'Then go armed. Whatever calls the storm is waiting there.']),
      K('stormcaller', 1, 'Defeat <b>the Stormcaller</b> on the Sapphire Coast (step out of the lightning!).', undefined, 'He stands on the Sapphire Coast, east of the highlands. Bring food and potions.'),
      T('captain_saltmere', 'Return to <b>Captain Marlow</b>.', ['The sky is blue again. Not a single ship lost this week!', '@you: He will not trouble your sailors any more.', 'Take this, from every captain on the coast. You have earned your sea legs.'])],
    reward: { xp: { sailing: 8000, attack: 6000, strength: 6000, defence: 6000 }, items: [['captains_hat', 1], ['coins', 15000]] }, qp: 4 },
  { id: 'mire_roots', name: 'Roots of the Mire', giver: 'gardener_0', who: 'Gardener Elsie', req: { cb: 30 }, reqText: 'Requires Combat level 30.',
    start: 'Talk to Gardener Elsie at the Lumhaven farming plot.',
    intro: ['My herbs are wilting and the soil smells of the swamp. Something in the Mirefen is poisoning the water that runs down here.', '@you: How can I help?', 'First, grow me something healthy, so I have seeds to start again. Potatoes will do.'],
    steps: [H([['potato', 5]], 'Grow and harvest <b>5 potatoes</b> (rake, plant potato seeds, wait, harvest).', 'Buy potato seeds from any gardener and plant them in an allotment.'),
      B('gardener_0', [['potato', 5]], 'Bring the potatoes to <b>Gardener Elsie</b>.', ['Lovely! Now, the water. Apothecary Wren knows a tonic that cleans out poison.']),
      T('apothecary_0', 'Talk to <b>Apothecary Wren</b> beside the plot.', ['@you: Elsie says the water is poisoned.', 'Then we need healing tonics, three of them. Marrentill and chocolate dust in a vial of water. You will need Herblore 8.']),
      H([['healing_tonic_3', 3]], 'Make <b>3 healing tonics</b> (Herblore 8).', 'Marrentill + vial of water, then add chocolate dust. Wren sells the dust and the vials.'),
      B('apothecary_0', [['healing_tonic_3', 3]], 'Bring the tonics to <b>Apothecary Wren</b>.', ['These will clean the stream. But the poison comes from deep in the Mirefen.', 'Ask Huntsman Rowan: he tracks everything that walks out of that swamp.']),
      T('huntsman', 'Talk to <b>Huntsman Rowan</b>.', ['Poison? Aye. Bog lurkers have been crawling out of the Mirefen, fouling the water as they come.', '@you: How many?', 'Too many. Thin them out, five at least, and the water will clear.']),
      K('bog_lurker', 5, 'Defeat <b>5 bog lurkers</b> in the Mirefen swamp.', undefined, 'The Mirefen is the swamp far to the west.'),
      T('gardener_0', 'Return to <b>Gardener Elsie</b>.', ['The water runs clear again, and look: new shoots already!', 'Take these seeds, and my thanks. The whole plot is yours whenever you need it.'])],
    reward: { xp: { farming: 6000, herblore: 5000, hunter: 3000 }, items: [['ranarr_seed', 3], ['snapdragon_seed', 1], ['supercompost', 10]] }, qp: 3 },
  { id: 'home_own', name: "A Home of One's Own", giver: 'estate_agent', who: 'Estate Agent', req: {}, reqText: '',
    start: 'Talk to the Estate Agent by the house portal, west of Lumhaven.',
    intro: ['A new face! Every adventurer deserves a home. Yours is waiting through that portal: just a garden for now.', '@you: Only a garden?', 'Everyone starts somewhere. Let us make it a proper home. First, planks: the Sawmill next door will cut them for you.'],
    steps: [H([['plank', 6]], 'Get <b>6 planks</b> from the Sawmill (bring logs and a few coins).', 'Chop some logs, then talk to the Sawmill Operator and choose Buy-planks.'),
      B('estate_agent', [['plank', 6]], 'Show the planks to the <b>Estate Agent</b>.', ['Good, straight wood. Now go home and build a parlour next to your garden (House options, in the garden). Then furnish it.']),
      S('construction', 5, 'Reach <b>Construction level 5</b> by building furniture in your house.', 'In your house, click a glowing furniture space and choose what to build. You need a saw and a hammer.'),
      T('sawmill', 'Talk to the <b>Sawmill Operator</b>.', ['@you: The Estate Agent says I am a builder now.', 'Ha! Then take these, on the house. Oak makes far better furniture.']),
      T('estate_agent', 'Return to the <b>Estate Agent</b>.', ['A real home! Remember: a chapel altar gives more Prayer experience, and a portal chamber takes you anywhere.', 'Here is a little something for your first room.'])],
    reward: { xp: { construction: 2500 }, items: [['oak_plank', 10], ['saw', 1], ['coins', 3000]] }, qp: 2 },
  // ---- first steps in the newer skills: short, gentle, and each one lends you what you need ----
  { id: 'green_thumb', name: 'Green Thumb', giver: 'gardener_0', who: 'Gardener Elsie', req: {}, reqText: '',
    start: 'Talk to Gardener Elsie at the Lumhaven farming plot.',
    intro: ['Ever grown your own food? It is easier than it looks. Here: a rake, a seed dibber and some potato seeds.', 'Rake the weeds off an allotment, plant the seeds, and come back when they have grown. Crops grow even while you are away.'],
    give: [['rake', 1], ['seed_dibber', 1], ['potato_seed', 3]], refill: ['potato_seed', 'potato'],
    steps: [H([['potato', 3]], 'Rake an <b>allotment</b>, plant the <b>potato seeds</b> and harvest <b>3 potatoes</b>.', 'Click the allotment to Rake it, then Plant. Potatoes take a few minutes: go and do something else meanwhile.'),
      B('gardener_0', [['potato', 3]], 'Bring the <b>potatoes</b> to Gardener Elsie.', ['Look at those! You are a natural.', '@you: What should I grow next?', 'Herbs! Guam is easy, and the apothecary next to me turns herbs into potions.'])],
    reward: { xp: { farming: 250 }, items: [['guam_seed', 2], ['compost', 5]] }, qp: 1 },
  { id: 'first_brew', name: 'First Brew', giver: 'apothecary_0', who: 'Apothecary Wren', req: {}, reqText: '',
    start: 'Talk to Apothecary Wren beside the Lumhaven farming plot.',
    intro: ['A potion is three things: a clean herb, a vial of water, and the right ingredient. Here is everything for an Attack potion.', 'Use the guam leaf on the vial of water for an unfinished potion, then add the eye of newt.'],
    give: [['guam_herb', 1], ['vial_of_water', 1], ['eye_of_newt', 1]], refill: ['guam_herb', 'guam_unf', 'attack_potion_3'],
    steps: [H([['attack_potion_3', 1]], 'Use the <b>guam leaf</b> on the <b>vial of water</b>, then add the <b>eye of newt</b> to make an <b>Attack potion</b>.', 'Click the guam leaf, choose Use, then click the vial of water.'),
      B('apothecary_0', [['attack_potion_3', 1]], 'Show the potion to <b>Apothecary Wren</b>.', ['A perfect blue! Drink it before a fight and you will hit far more often.', '@you: Keep it?', 'Of course, and take a few more vials. Herbs drop from monsters and grow in the herb patch.'])],
    reward: { xp: { herblore: 200 }, items: [['attack_potion_3', 1], ['vial_of_water', 5], ['eye_of_newt', 3]] }, qp: 1 },
  { id: 'sea_legs', name: 'Sea Legs', giver: 'captain_saltmere', who: 'Captain Marlow', req: {}, reqText: '',
    start: 'Talk to Captain Marlow at the end of Saltmere Harbour\'s long pier.',
    intro: ['You want to be a sailor? Then sail. Ask me to <b>Sail</b> and I will lend you a ship for a short voyage to <b>Highmarch Quay</b>.', 'Trim the sails to go faster, patch any leak you spring, and haul in wreckage you pass. Tell the captain there I sent you.'],
    steps: [T('captain_highmarch', 'Sail your own ship to <b>Highmarch Quay</b> and talk to its captain.', ['Marlow sent you, did he? And you arrived in one piece!', '@you: Mostly.', 'Good enough. Go back and tell him you have your sea legs.'], 'Talk to Captain Marlow and choose Sail, then pick Highmarch Quay.'),
      T('captain_saltmere', 'Return to <b>Captain Marlow</b> at Saltmere.', ['Back already? Then you are a sailor. Every port on the map is open to you once your Sailing is high enough.', 'Bring me sea chart fragments from salvage and I will pay you well.'])],
    reward: { xp: { sailing: 300 }, items: [['coins', 500]] }, qp: 1 },
  { id: 'snare_season', name: 'Snare Season', giver: 'huntsman', who: 'Huntsman Rowan', req: {}, reqText: '',
    start: 'Talk to Huntsman Rowan at the edge of Lumhaven\'s fields.',
    intro: ['Birds are the place to start. Take these two snares. Lay them in the grass where the crimson swifts flit about, then step back and wait.', 'When a snare twitches, check it. Bring me the meat of two birds.'],
    give: [['bird_snare', 2]], refill: ['bird_snare'],
    steps: [H([['raw_bird_meat', 2]], 'Lay <b>bird snares</b> in the fields and catch <b>2 crimson swifts</b>.', 'Click a snare in your backpack to lay it. Crimson swifts live in the open fields around Lumhaven.'),
      B('huntsman', [['raw_bird_meat', 2]], 'Bring the bird meat to <b>Huntsman Rowan</b>.', ['Nicely done. Cook that meat on a fire, it is good eating.', '@you: What next?', 'Ferrets, with box traps, once you are a little better. Keep the snares.'])],
    reward: { xp: { hunter: 250 }, items: [['raw_bird_meat', 2], ['bird_snare', 3]] }, qp: 1 },
  // ---- the Lumhaven farmland arc: three linked quests for the middle levels ----
  { id: 'fleece_fang', name: 'Fleece and Fang', giver: 'farmer', who: 'Farmer Giles', req: { cb: 10 }, reqText: 'Requires Combat level 10.',
    start: 'Talk to Farmer Giles at his farm west of the castle.',
    intro: ['Three of my lambs gone in a week, and not a fox track in sight. Something is taking them in the night.', '@you: Have you seen anything?', 'Webs. Thick white webs on the fence. Huntsman Rowan knows the woods: ask him what spins like that.'],
    steps: [T('huntsman', 'Ask <b>Huntsman Rowan</b> about the webs on Giles\' fence.', ['Webs on a sheep fence? Giant spiders. They come down from the woods north-east of the river when they get hungry.', '@you: How do I stop them?', 'Thin the nest. Five of them and the rest will keep to the trees.'], 'Huntsman Rowan stands at the edge of Lumhaven\'s fields, east of the castle.'),
      K('giant_spider', 5, 'Defeat <b>5 giant spiders</b> in the woods north-east of the river.', undefined, 'Cross the river bridge east of the castle and head north into the trees.'),
      H([['wool', 10]], 'Shear Giles\' sheep for <b>10 wool</b> (shears from the General Store).', 'Tap a sheep in the pen and choose Shear. Each sheep gives 1-2 wool and grows it back.'),
      B('farmer', [['wool', 10]], 'Bring the wool to <b>Farmer Giles</b>.', ['No more webs, and the flock is safe! This wool will pay for new lambs.', '@you: Glad to help.', 'Take some of the fleeces back, spun. And you have my thanks: you are always welcome on this farm.'])],
    reward: { xp: { attack: 800, crafting: 600 }, items: [['ball_of_wool', 10], ['coins', 800]] }, qp: 2 },
  { id: 'goblin_toll', name: 'The Goblin Toll', giver: 'reyna', who: 'Captain Reyna', req: { cb: 18, quests: ['fleece_fang'] }, reqText: 'Requires Combat level 18 and "Fleece and Fang".',
    start: 'Talk to Captain Reyna in the Lumhaven castle courtyard.',
    intro: ['Giles speaks well of you. I have a harder job. Goblins have set up a "toll" on the east road past the cow field, and the traders pay it rather than fight.', '@you: Goblins charging tolls? They cannot even count.', 'Exactly. Someone is telling them what to do. Break up the toll and find out who.'],
    steps: [K('goblin', 8, 'Defeat <b>8 goblins</b> at the camps east of the river.', undefined, 'Cross the bridge east of the castle and follow the road past the cow field.'),
      T('fisher', 'Ask <b>Old Pike</b> by the river what he has seen.', ['Saw them all right. Men from the south road come up at dusk with a sack, and the goblins hand over the coins.', '@you: Bandits paying goblins to do their work.', 'And taking the lion\'s share, I would wager. Their camp is down the south road.'], 'Old Pike fishes on the river bank just east of the castle.'),
      K('bandit', 4, 'Defeat <b>4 bandits</b> on the south road.', undefined, 'Follow the main road south from the castle, past the fields.'),
      T('reyna', 'Report to <b>Captain Reyna</b>.', ['Bandits behind it all. The road is open again and the traders are already singing your name.', 'The garrison owes you. Take this, and keep it sharp.'])],
    reward: { xp: { attack: 2500, strength: 2500, defence: 1500 }, items: [['steel_sword', 1], ['coins', 2000]] }, qp: 2 },
  { id: 'ashen_embers', name: 'Embers of the Circle', giver: 'seer', who: 'Seer Mirela', req: { cb: 35, quests: ['goblin_toll'] }, reqText: 'Requires Combat level 35 and "The Goblin Toll".',
    start: 'Talk to Seer Mirela in the Lumhaven castle courtyard.',
    intro: ['The bandits were only a symptom. Smoke rises from the Ashen Circle again, west of the farm, and the omens show something old waking there.', '@you: What do you need?', 'Scholar Quill has been reading about the Circle. Go to him first: we will need to know what we are facing.'],
    steps: [T('scholar', 'Talk to <b>Scholar Quill</b>.', ['The Ashen Circle! The old texts say it was a gate, sealed with chaos itself.', '@you: Can it be sealed again?', 'With chaos runes, yes. Twenty should hold it. But whatever came through must be driven back first.'], 'Scholar Quill is just north-west of the castle.'),
      B('scholar', [['chaos_rune', 20]], 'Bring Scholar Quill <b>20 chaos runes</b>.', ['These will do. I will work the seal while you deal with what came through.']),
      K('lesser_demon', 4, 'Defeat <b>4 lesser demons</b> near the Ashen Circle.', undefined, 'The Ashen Circle lies west of Giles\' farm, past the Goblin Village. Bring food: demons hit hard.'),
      T('seer', 'Return to <b>Seer Mirela</b>.', ['The smoke has thinned to nothing. Quill\'s seal is holding.', '@you: For now.', 'For now is all any of us get. Lumhaven is safer for what you did. Take these: they will serve you better than me.'])],
    reward: { xp: { prayer: 4000, magic: 3000, hitpoints: 3000 }, items: [['death_rune', 25], ['coins', 5000]] }, qp: 3 },
  { id: 'garrison_bread', name: 'Bread for the Garrison', giver: 'cook', who: 'Cook Hestia', req: { quests: ['tut_bread'] }, reqText: 'Finish "Daily Bread" first.',
    start: 'Talk to Cook Hestia in the Lumhaven castle kitchen.',
    intro: ['The guards have eaten me out of bread again. I need five loaves by tonight and I have not a spare pair of hands.', '@you: I can bake.', 'Wheat from the field, ground at the mill, milk from Giles\' dairy cows: you know how by now.'],
    steps: [B('cook', [['bread', 5]], 'Bake <b>5 loaves of bread</b> and bring them to Cook Hestia.', ['Five golden loaves! The guards will stop grumbling for a day.']),
      T('reyna', 'Take word to <b>Captain Reyna</b> that supper is ready.', ['Bread? Bless you. A fed guard is an awake guard.', 'Here: a little something from the garrison purse.'])],
    reward: { xp: { cooking: 1200 }, items: [['coins', 600], ['cooked_meat', 5]] }, qp: 1 },
];

// ---- "where do I get that?" hints, so nobody has to tab out to a wiki ----------------------
const SOURCES = {
  egg: "from the hens' nests at Giles' farm (west of the castle)", shrimp: 'net them at the river and cook them on a fire', raw_shrimp: 'net them at the river',
  bronze_bar: 'smelt 1 copper ore + 1 tin ore at the furnace in the Dwarven Mine', iron_bar: 'smelt iron ore at a furnace (Smithing 15)', logs: 'chop any normal tree',
  cooked_meat: 'kill cows, then cook the raw beef on a fire', coal: 'mine coal rocks in the Deep Mine (ladder in the Dwarven Mine)', gold_ore: 'mine gold rocks in the Deep Mine (Mining 40)',
  gold_bar: 'smelt gold ore at a furnace (Smithing 40)', bucket_of_milk: 'milk the dairy cow with a bucket', sack_of_flour: 'pick wheat, then grind it at the millstone',
};
const hintFor = (items) => {
  const bits = (items || []).map(([id]) => SOURCES[id] && `${ITEMS[id].name.toLowerCase()}: ${SOURCES[id]}`).filter(Boolean);
  return bits.length ? ` <span class="q-hint">(${bits.join('; ')})</span>` : '';
};
// ---- build quest objects ---------------------------------------------------
function rewardText(r, qp) {
  const out = [`${qp} Quest Point${qp > 1 ? 's' : ''}`];
  for (const [sk, n] of Object.entries(r.xp || {})) out.push(`${n.toLocaleString('en-US')} ${SKILL_BY_ID[sk]?.name || sk} XP`);
  if (r.coins) out.push(`${r.coins.toLocaleString('en-US')} Coins`);
  for (const [id, n] of r.items || []) out.push(`${n > 1 ? n + ' ' : ''}${ITEMS[id]?.name || id}`);
  return out;
}
export function initQuestDefs() {
  for (const d of DEFS) {
    if (QUEST_BY_ID[d.id]) continue;
    const q = {
      id: d.id, name: d.name, classes: d.classes, start: d.start, stages: d.steps.length, reqText: d.reqText, qp: d.qp || 1, def: d,
      rewards: rewardText(d.reward, d.qp || 1),
      journal: (st) => [[st >= 1, d.intro[0]], ...d.steps.map((s, i) => [st >= i + 2, s.text + ((s.kind === 'have' || s.kind === 'bring') ? hintFor(s.items) : '')])],
    };
    QUESTS.push(q);
    QUEST_BY_ID[d.id] = q;
    if (G.quests && !G.quests[d.id]) G.quests[d.id] = { stage: 0, done: false, kc: 0 };
  }
  sortQuests();            // keep the quest list in play order
}
export function isNewQuest(id) { return DEFS.some((d) => d.id === id); }

// ---- requirements ----------------------------------------------------------
function missingReq(d) {
  const r = d.req || {};
  if (r.cb && combatLevel() < r.cb) return `You need Combat level ${r.cb}.`;
  for (const [sk, lv] of Object.entries(r.skills || {})) if ((G.skills[sk]?.level || 1) < lv) return `You need ${SKILL_BY_ID[sk].name} level ${lv}.`;
  for (const qid of r.quests || []) if (!questDone(qid)) return `You must first complete "${QUEST_BY_ID[qid]?.name}".`;
  return null;
}

// ---- stage progress --------------------------------------------------------
const cur = (d) => d.steps[questStage(d.id) - 1];
function advance(d, quiet) {
  const st = questStage(d.id);
  G.quests[d.id].kc = 0;
  if (st >= d.steps.length) { finish(d); return; }
  setQuestStage(d.id, st + 1);
  if (!quiet) Audio.click();
  const nx = d.steps[st];
  log(`Quest updated: ${d.name}`, { color: '#ffd24a' });
  // The next step may already be satisfied
  if (nx && autoDone(d, nx)) advance(d, true);
}
function finish(d) {
  const r = d.reward;
  for (const [sk, n] of Object.entries(r.xp || {})) addXp(sk, n, { raw: true });
  if (r.coins) { if (!addItem('coins', r.coins)) spawnGroundItem('coins', r.coins, G.player.pos.x, G.player.pos.z, { owner: 'me' }); }
  for (const [id, n] of r.items || []) if (!addItem(id, n)) spawnGroundItem(id, n, G.player.pos.x, G.player.pos.z, { owner: 'me' });
  completeQuest(d.id);
}
function autoDone(d, s) {
  if (s.kind === 'skill') return (G.skills[s.skill]?.level || 1) >= s.lvl;
  if (s.kind === 'have') return s.items.every(([id, n]) => heldId(id, n));
  if (s.kind === 'goto') { const t = gp(s); return !!G.player && Math.hypot(G.player.pos.x - t.x, G.player.pos.z - t.z) <= s.r; }
  return false;
}
function poll() {
  if (!G.player || !G.quests) return;
  for (const d of DEFS) {
    const q = G.quests[d.id];
    if (!q || q.done || q.stage < 1) continue;
    const s = cur(d);
    if (s && autoDone(d, s)) advance(d);
  }
}
Bus.on('bury', () => {
  for (const d of DEFS) {
    const q = G.quests[d.id];
    if (!q || q.done || q.stage < 1) continue;
    const s = cur(d);
    if (s && s.kind === 'bury') {
      q.kc = (q.kc | 0) + 1; G.dirty = true;
      if (q.kc >= s.n) { log(`${d.name}: objective complete.`, { color: '#9fe0ff' }); advance(d); }
      else log(`${d.name}: ${q.kc} / ${s.n}`, { color: '#9fe0ff' });
    }
  }
});
Bus.on('partyKill', (type) => questKill(type, null, true));   // shared quest credit: a party or group member's kill nearby counts for you too
Bus.on('kill', (type, style) => questKill(type, style));
function questKill(type, style, shared) {
  for (const d of DEFS) {
    const q = G.quests[d.id];
    if (!q || q.done || q.stage < 1) continue;
    const s = cur(d);
    if (s && s.kind === 'kill' && s.mon === type && (!s.style || s.style === style)) {
      if (shared) log(`(Shared kill from your party)`, { color: '#8ad0ff' });
      q.kc = (q.kc | 0) + 1;
      G.dirty = true;
      if (q.kc >= s.n) { log(`${d.name}: objective complete.`, { color: '#9fe0ff' }); advance(d); }
      else log(`${d.name}: ${q.kc} / ${s.n}`, { color: '#9fe0ff' });
    }
  }
}
Bus.on('inventory', () => poll());

// ---- dialogue --------------------------------------------------------------
function giveList(list) {
  for (const [gid, gn, cond] of list || []) {
    if (cond === 'tool' && (G.inventory.some((x) => x && ITEMS[x.id]?.tool?.kind === ITEMS[gid]?.tool?.kind) || Object.keys(G.toolbelt || {}).some((x) => ITEMS[x]?.tool?.kind === ITEMS[gid]?.tool?.kind))) continue;   // only lend a tool you don't already have
    const stack = !!ITEMS[gid]?.stack;
    for (let k = 0; k < (stack ? 1 : gn); k++) { if (!addItem(gid, stack ? gn : 1)) spawnGroundItem(gid, 1, G.player.pos.x, G.player.pos.z, { owner: 'me' }); }
    log(`You are given ${gn} x ${ITEMS[gid]?.name || gid}.`, { color: '#9fe0ff' });
  }
}
function actionsFor(npcId, pos) {
  const acts = [];
  for (const d of DEFS) {
    const q = G.quests[d.id];
    if (!q || q.done) continue;
    if (q.stage === 0 && !questVisible(QUEST_BY_ID[d.id])) continue;      // other classes' lessons
    if (q.stage === 0 && (d.req?.quests || []).some((qid) => !questDone(qid))) continue;   // quests that need an earlier quest stay hidden until it is done
    if (q.stage === 0 && d.giver === npcId) {
      acts.push([questStar(d.id) + d.name, () => {
        const miss = missingReq(d);
        const lines = d.intro.map((t) => spk(t, d.who));
        if (miss) talk([[d.who, d.intro[0]], [d.who, `But you aren't ready yet. ${miss}`]], null, pos);
        else talk(lines, () => choose(`Start the quest <b>${d.name}</b>?`, [['Yes, I\'ll help.', () => { closeDialogue(); setQuestStage(d.id, 1); Audio.click(); giveList(d.give); G.trackedQuest = d.id; G.dirty = true;   // the quest you just started is the one the map star follows
          poll(); }], ['Not now.', () => closeDialogue()]], pos), pos);
      }]);
    } else if (q.stage > 0) {
      const s = cur(d);
      // lost the supplies the quest handed out? the giver hands them over again
      if (d.refill && d.giver === npcId && d.give && s && (s.kind === 'have' || s.kind === 'bury') && !d.refill.some((id) => hasItem(id))) {
        acts.push([`${d.name}: I lost the supplies`, () => { giveList(d.give); closeDialogue(); }]);
      }
      if (!s || s.npc !== npcId) continue;
      if (s.kind === 'talk') acts.push([questStar(d.id) + d.name, () => talk(s.lines.map((t) => spk(t, d.who === 'x' ? '' : npcName(npcId))), () => { closeDialogue(); advance(d); }, pos)]);
      else if (s.kind === 'bring') {
        acts.push([questStar(d.id) + d.name, () => {
          if (s.items.every(([id, n]) => heldId(id, n))) {
            talk(s.lines.map((t) => spk(t, npcName(npcId))), () => { closeDialogue(); for (const [id, n] of s.items) removeItem(heldId(id, n) || id, n); advance(d); }, pos);
          } else talk([[npcName(npcId), (s.items.some(([id]) => (ALT[id] || [id]).includes(G.equipment.weapon?.id)) ? 'You are wielding it — take it off first (tap it in your Equipment), then hand it over. ' : '') + `Bring me ${s.items.map(([id, n]) => n + ' ' + (ITEMS[id]?.name || id).toLowerCase()).join(' and ')}, please.`]], null, pos);
        }]);
      }
    }
  }
  const clean = (x) => x.replace(/^★ /, '');
  acts.sort((a, b) => (b[0].startsWith('★') - a[0].startsWith('★')) || QUESTS.findIndex((q) => q.name === clean(a[0])) - QUESTS.findIndex((q) => q.name === clean(b[0])));   // easiest (earliest) quest first
  return acts;
}
const HAND_WRITTEN = new Set(['tutor_tip', 'cook', 'aldous', 'bram', 'ghost', 'seer', 'reyna']);
const NAMES = {};
function npcName(id) { return NAMES[id] || (G.npcs.find((n) => n.npcId === id)?.name) || 'Villager'; }

initQuestDefs(); // register before any save is loaded
// ---- where is my quest? (a gold star on the minimap and the world map) ------------------------------
const HAND_STEPS = {   // the three hand-written quests: who/what to head for at each stage (a function can decide from what you carry)
  feast: [() => 'cook', () => (hasItem('egg') && hasItem('bucket_of_milk') && hasItem('sack_of_flour') ? 'cook' : 'farmer'), () => 'cook'],
  whispers: [() => 'aldous', () => 'bram', () => 'bram', () => coffinPos(), () => (hasItem('ancestral_skull') ? coffinPos() : { mon: 'skeleton' }), () => null],
  ashfall: [() => 'seer', () => 'seer', () => 'reyna', () => (G.inventory.filter((x) => x && x.id === 'iron_bar').length >= 3 ? 'reyna' : 'smith'), () => ({ mon: 'vazgoroth' }), () => 'seer'],
};
let objCache = { t: -9, v: null, key: '' };
function nearestSpawn(mon) {
  const p = G.player; let best = null, bd = 1e12;
  for (const sp of ENEMY_SPAWNS) if (sp.type === mon) { const d = (sp.x - p.pos.x) ** 2 + (sp.z - p.pos.z) ** 2; if (d < bd) { bd = d; best = sp; } }
  return best && { x: best.x, z: best.z };
}
// the star marks where an NPC lives (its home), not where it has wandered to this second, so it never jumps about
function npcPos(id) { const n = G.npcs.find((m) => m.npcId === id); return n ? (n.home ? { x: n.home.x, z: n.home.z } : { x: n.pos.x, z: n.pos.z }) : null; }
function coffinPos() { const c = G.entities.find((e) => e.name === 'Coffin'); return c ? { x: c.pos.x, z: c.pos.z } : null; }
/** World position of the current objective of the tracked quest (or null when it has none, e.g. "collect 5 logs"). */
export function questObjective() {
  if (!G.player || !G.quests) return null;
  const { q } = currentQuest();
  if (!q) return null;
  const st = G.quests[q.id].stage, key = q.id + ':' + st + (q.id === 'whispers' && hasItem('ancestral_skull') ? ':skull' : '');   // the star moves to the coffin the moment the skull drops
  if (key === objCache.key && G.time - objCache.t < 1.0) return objCache.v;
  let v = null;
  const d = q.def;
  if (!d) {
    const h = HAND_STEPS[q.id]; const f = h && h[Math.min(st, h.length - 1)]; const e = f ? f() : null;
    v = typeof e === 'string' ? npcPos(e) : e && e.mon ? (objCache.key === key && objCache.mon === e.mon ? objCache.v : nearestSpawn(e.mon)) : e && e.x !== undefined ? e : null;
  } else if (st === 0) v = npcPos(d.giver);
  else {
    const step = d.steps[st - 1];
    if (step) v = step.kind === 'goto' ? { x: gp(step).x, z: gp(step).z } : step.npc ? npcPos(step.npc) : step.kind === 'kill' ? (objCache.key === key && objCache.mon === step.mon ? objCache.v : nearestSpawn(step.mon)) : (step.dyn && G.sites && G.sites[step.dyn]) || null;
  }
  { const h = !d && HAND_STEPS[q.id]; const f = h && h[Math.min(st, h.length - 1)]; const e = f ? f() : null; const step = d && st > 0 ? d.steps[st - 1] : null;
    objCache = { t: G.time, v, key, mon: (e && e.mon) || (step && step.kind === 'kill' ? step.mon : null) }; }   // (a monster target is picked once per quest stage: the star stays put)
  return v;
}
export function initQuests2() {
  G.questObjective = questObjective;
  setQuestTalkHook((npcId, pos, fallback) => {
    const acts = actionsFor(npcId, pos);
    // the hand-written quests (Feast, Whispers, Ashfall) live in the person's normal dialogue: put a starred entry for them at the top
    { const cq = currentQuest().q;
      if (cq && !cq.def && HAND_STEPS[cq.id]) { const h = HAND_STEPS[cq.id], f = h[Math.min(G.quests[cq.id].stage, h.length - 1)], target = f ? f() : null;
        if (target === npcId) acts.unshift(['★ ' + cq.name, () => { closeDialogue(); fallback(); }]); } }
    if (!acts.length) return false;
    // NPCs that also run a hand-written quest (Feast, Whispers, Ashfall) always show a menu, so that quest stays reachable
    if (acts.length === 1 && !HAND_WRITTEN.has(npcId)) { acts[0][1](); return true; }
    choose('What would you like to discuss?', [...acts.map(([n, fn]) => [n, fn]), ['Something else.', () => { closeDialogue(); fallback(); }]], pos);
    return true;
  });
  setInterval(poll, 800);
  renderQuests();
}
