// Authored skill tables for all 15 job classes plus the starter Adventurer.
import type { SkillDef } from './types-extra';
import { JOB_LINES } from './constants';

type S = SkillDef;
function sk(
  id: string, name: string, desc: string, icon: string, level: number, mp: number, cd: number, pct: number,
  range: number, radius: number, kind: S['kind'], vfx: string, color: number,
  extra: Partial<S> = {}
): S {
  return { id, name, desc, icon, level, mp, cd, pct, range, radius, kind, vfx, color, ...extra };
}

export const ADVENTURER_SKILLS: SkillDef[] = [
  sk('adv_slash', 'Wayfarer Slash', 'A quick sword cut.', '⚔', 1, 0, 0.7, 1.0, 3.4, 2.2, 'melee', 'slash', 0xe8d9a8),
  sk('adv_cleave', 'Brave Cleave', 'A wide cut that hits every foe in front.', '🗡', 3, 10, 5, 1.6, 4.2, 4.2, 'cone', 'slash', 0xe8d9a8, { shake: 0.2 }),
  sk('adv_rally', 'Second Wind', 'Recover some health.', '✚', 6, 16, 20, 0.25, 0, 0, 'heal', 'heal', 0x9cffb0)
];

const TABLE: Record<string, SkillDef[]> = {
  mercenary: [
    sk('mer_runecleave', 'Rune Cleave', 'A heavy gold-steel cut carved with runes.', '⚔', 15, 8, 3, 1.25, 3.8, 0, 'melee', 'slash', 0xffc83a),
    sk('mer_shieldslam', 'Shield Slam', 'Slam the round shield down in a shock cone.', '🛡', 15, 14, 6, 1.5, 4.5, 4.5, 'cone', 'shieldBash', 0xffc83a, { shake: 0.3 }),
    sk('mer_goldwhirl', 'Golden Whirl', 'Spin the greatsword in a full circle of sparks.', '🌀', 18, 18, 8, 1.8, 0, 5, 'ring', 'whirl', 0xffd24a, { shake: 0.3 }),
    sk('mer_crossbreak', 'Cross Breaker', 'A cross-shaped shockwave tears the ground.', '✝', 24, 24, 11, 2.4, 0, 5.5, 'cone', 'crossSlash', 0xffe08a, { shake: 0.5 }),
    sk('mer_ironoath', 'Iron Oath', 'Swear an oath. Armor rises by 35% for a short time.', '🛡', 30, 20, 20, 0.35, 0, 0, 'buff', 'aura', 0xffc83a, { duration: 10, buff: { stat: 'defense', pct: 0.35 } }),
    sk('mer_judgement', 'Judgement Cleave', 'Call a pillar of golden judgement onto the foe.', '🌟', 38, 35, 18, 3.0, 0, 6, 'aoe', 'pillarGold', 0xffe08a, { shake: 0.7 })
  ],
  blademaster: [
    sk('blm_crimsonedge', 'Crimson Edge', 'A red-hot blade cut that leaves a burning line.', '⚔', 60, 9, 3, 1.4, 4, 0, 'melee', 'slashRed', 0xff7a3a),
    sk('blm_twinfang', 'Twin Fang', 'Two crossing cuts in one motion.', '⚔', 60, 16, 6, 1.9, 4.4, 4.4, 'cone', 'doubleSlash', 0xffb347, { shake: 0.25 }),
    sk('blm_cyclone', 'Blade Cyclone', 'A roaring ring of steel.', '🌀', 64, 20, 8, 2.1, 0, 5.5, 'ring', 'whirl', 0xff9a3a, { shake: 0.35 }),
    sk('blm_rift', 'Sundering Rift', 'Split the earth in a line ahead.', '⚡', 70, 26, 11, 2.8, 9, 1.6, 'line', 'rift', 0xffb347, { shake: 0.5 }),
    sk('blm_warcry', 'War Cry', 'A fearless shout. Attack rises by 30% for 10 seconds.', '📣', 76, 22, 22, 0.3, 0, 0, 'buff', 'aura', 0xff7a3a, { duration: 10, buff: { stat: 'attack', pct: 0.3 } }),
    sk('blm_sevensouls', 'Seven Soul Cuts', 'Seven blazing cuts fall in a burst around you.', '💥', 84, 36, 18, 3.4, 0, 6, 'aoe', 'multiSlash', 0xffb347, { shake: 0.7, hits: 7 })
  ],
  master_swordsman: [
    sk('msw_sovereign', 'Sovereign Slash', 'The blade of a master, bright as dawn.', '⚔', 150, 10, 2.8, 1.6, 4.2, 0, 'melee', 'slashGold', 0xffe08a),
    sk('msw_cross', 'Celestial Cross', 'A giant cross of star-white fire erupts around you.', '✝', 150, 26, 8, 2.4, 0, 6.5, 'aoe', 'hugeCross', 0xfff0b0, { shake: 0.5 }),
    sk('msw_skysplit', 'Sky Splitter', 'A beam of gold light cleaves everything in a line.', '🌅', 150, 28, 10, 3.2, 12, 2.2, 'line', 'skyBeam', 0xffe08a, { shake: 0.6 }),
    sk('msw_whirl', 'Emperor Whirl', 'A storm of gold arcs around the Master.', '🌀', 150, 24, 8, 2.6, 0, 6.5, 'ring', 'goldWhirl', 0xffd24a, { shake: 0.45 }),
    sk('msw_oath', 'Undying Oath', 'A star-white shield absorbs damage.', '🛡', 150, 24, 16, 0.35, 0, 0, 'shield', 'divineShield', 0xfff0c0, { duration: 10, buff: { stat: 'defense', pct: 0.35 } }),
    sk('msw_verdict', 'Final Verdict', 'The heavens pass sentence in a pillar of gold light.', '🌟', 150, 40, 18, 4.2, 0, 7.5, 'aoe', 'verdictPillar', 0xfff2c8, { shake: 1 })
  ],
  magician: [
    sk('mag_emberbolt', 'Ember Bolt', 'A bolt of crimson fire seeks the foe.', '🔥', 15, 8, 2.5, 1.5, 22, 0, 'burst', 'fireball', 0xff6a2a),
    sk('mag_flamenova', 'Flame Nova', 'A ring of fire bursts outward.', '💥', 15, 16, 6, 1.7, 0, 5, 'ring', 'fireNova', 0xff7a2a, { shake: 0.3 }),
    sk('mag_cinderlance', 'Cinder Lance', 'A spear of white-hot flame pierces a line.', '⚡', 18, 20, 8, 2.2, 14, 1.6, 'line', 'fireLance', 0xffa040, { shake: 0.35 }),
    sk('mag_meteor', 'Meteor Call', 'A burning stone falls from the sky.', '☄', 24, 30, 14, 3.0, 20, 6, 'aoe', 'meteor', 0xff5a2a, { shake: 0.7 }),
    sk('mag_veil', 'Arcane Veil', 'A crimson-gold ward absorbs incoming damage.', '🔮', 30, 18, 18, 0.25, 0, 0, 'shield', 'manaShield', 0xffb060, { duration: 10 }),
    sk('mag_inferno', 'Inferno Crown', 'A crown of fire ignites the ground around you.', '👑', 38, 38, 20, 3.4, 0, 7, 'aoe', 'inferno', 0xff6a2a, { shake: 0.8 })
  ],
  elemental_keeper: [
    sk('elk_tempest', 'Tempest Orb', 'A crackling orb of storm strikes the foe.', '🌩', 60, 9, 2.4, 1.7, 24, 0, 'burst', 'orbLightning', 0x8ad8ff),
    sk('elk_thunderring', 'Thunder Ring', 'Lightning races in a ring around you.', '⚡', 60, 18, 6, 2.0, 0, 5.5, 'ring', 'lightningRing', 0x9ad8ff, { shake: 0.4 }),
    sk('elk_glacier', 'Glacial Spear', 'A spear of blue ice pierces forward.', '❄', 64, 22, 8, 2.5, 15, 1.8, 'line', 'iceLance', 0xaee6ff, { shake: 0.35 }),
    sk('elk_storm', 'Storm Cataclysm', 'A pillar of thunder crashes down and chains outward.', '🌪', 70, 34, 14, 3.2, 22, 7, 'aoe', 'stormCall', 0x9ad8ff, { shake: 0.8 }),
    sk('elk_ward', 'Prismatic Ward', 'A many-colored ward absorbs damage.', '🔮', 76, 20, 18, 0.3, 0, 0, 'shield', 'prismWard', 0xffb060, { duration: 10 }),
    sk('elk_fury', 'Elemental Fury', 'Fire, ice, and storm burst together.', '💥', 84, 40, 20, 3.8, 0, 7.5, 'aoe', 'fury', 0xffa040, { shake: 0.9 })
  ],
  ascended_druid: [
    sk('dru_sunseed', 'Sunseed Bolt', 'A seed of golden sunfire flies to the foe.', '🌞', 150, 10, 2.2, 1.9, 26, 0, 'burst', 'solarOrb', 0xffd25a),
    sk('dru_bloom', 'Bloom Nova', 'A ring of star-flowers blooms and burns.', '🌼', 150, 22, 6, 2.3, 0, 6, 'ring', 'bloom', 0xffd86a, { shake: 0.35 }),
    sk('dru_root', 'World Root', 'A beam of living light bursts down a line.', '🌿', 150, 24, 8, 2.9, 16, 2, 'line', 'rootBeam', 0xa8ff9a, { shake: 0.45 }),
    sk('dru_grove', 'Starfall Grove', 'Stars fall in a wide grove of light.', '🌟', 150, 36, 14, 3.6, 24, 8, 'aoe', 'starGrove', 0xfff0a0, { shake: 0.8 }),
    sk('dru_gaia', 'Gaia\'s Embrace', 'The world gathers around you and mends your wounds.', '💚', 150, 28, 18, 0.35, 0, 0, 'heal', 'heal', 0x9cffb0),
    sk('dru_aurora', 'Aurora Judgement', 'A storm of aurora light fills the sky.', '🌌', 150, 44, 22, 4.4, 0, 8.5, 'aoe', 'aurora', 0xffd86a, { shake: 1 })
  ],
  archer: [
    sk('arc_swiftshot', 'Swift Shot', 'A fast bronze-tipped arrow.', '🏹', 15, 5, 1.8, 1.3, 26, 0, 'burst', 'arrow', 0x9cff6a),
    sk('arc_pierce', 'Piercing Volley', 'A long arrow punches through a line.', '➶', 15, 14, 5, 1.9, 22, 1.3, 'line', 'piercingArrow', 0xc8ff8a, { shake: 0.2 }),
    sk('arc_fan', 'Fan of Arrows', 'Seven arrows spread in a wide cone.', '🏹', 18, 16, 6, 1.6, 14, 12, 'cone', 'arrowFan', 0x9cff6a, { shake: 0.2, hits: 7 }),
    sk('arc_hawkeye', 'Hawk Eye', 'Steady breath. Critical chance rises by 30% for 10 seconds.', '👁', 24, 18, 20, 0.3, 0, 0, 'buff', 'aura', 0xc8ff8a, { duration: 10, buff: { stat: 'crit', pct: 0.3 } }),
    sk('arc_gust', 'Gust Trap', 'A burst of wind throws up dust and shards.', '🌪', 30, 20, 10, 2.2, 20, 5, 'aoe', 'windTrap', 0xa8ffd8, { shake: 0.3 }),
    sk('arc_rain', 'Storm of Arrows', 'A cloud of arrows rains onto the target area.', '🌧', 38, 30, 15, 2.8, 24, 7, 'aoe', 'arrowRain', 0xc8ff8a, { shake: 0.5 })
  ],
  ranger: [
    sk('rng_twinshot', 'Twin Shot', 'Two arrows loose as one.', '🏹', 60, 7, 1.7, 1.5, 28, 0, 'burst', 'arrow', 0x7dff6a, { hits: 2 }),
    sk('rng_venom', 'Venom Piercer', 'A green-glowing arrow cuts a long line.', '☠', 60, 16, 5, 2.2, 24, 1.4, 'line', 'venomArrow', 0x8aff6a, { shake: 0.25 }),
    sk('rng_blades', 'Whirling Blades', 'A ring of thrown bronze blades spins outward.', '🌀', 64, 20, 8, 2.1, 0, 6, 'ring', 'bladeFan', 0xc8e06a, { shake: 0.3 }),
    sk('rng_sense', 'Beast Sense', 'Attack speed rises by 35% for 10 seconds.', '🐾', 70, 20, 22, 0.35, 0, 0, 'buff', 'aura', 0x8aff6a, { duration: 10, buff: { stat: 'haste', pct: 0.35 } }),
    sk('rng_flare', 'Explosive Flare', 'A fire-bright arrow bursts in a wide circle.', '💥', 76, 24, 10, 2.6, 22, 5.5, 'aoe', 'flare', 0xffb050, { shake: 0.5 }),
    sk('rng_rain', 'Rain of Ruin', 'The sky darkens with enchanted arrows.', '🌧', 84, 34, 15, 3.3, 26, 7.5, 'aoe', 'arrowRain', 0x8aff6a, { shake: 0.6 })
  ],
  grove_keeper: [
    sk('grk_shot', 'Verdant Shot', 'A star-green arrow wrapped in leaves.', '🏹', 150, 8, 1.6, 1.65, 30, 0, 'burst', 'arrowGreen', 0xc8ff8a),
    sk('grk_thorn', 'Thorn Lance', 'A lance of glowing thorns erupts ahead.', '🌿', 150, 20, 5, 2.5, 26, 1.6, 'line', 'thornBeam', 0xa8ff8a, { shake: 0.3 }),
    sk('grk_cyclone', 'Emerald Cyclone', 'A whirling storm of emerald blades.', '🌀', 150, 24, 8, 2.5, 0, 6.5, 'ring', 'greenWhirl', 0xc8ff8a, { shake: 0.4 }),
    sk('grk_blessing', 'Worldtree Blessing', 'Leaves of light knit your wounds closed.', '💚', 150, 26, 18, 0.3, 0, 0, 'heal', 'heal', 0x9cffb0),
    sk('grk_barrage', 'Bloom Barrage', 'A blooming storm of seeds and light.', '🌼', 150, 30, 12, 3.2, 26, 7, 'aoe', 'bloomBarrage', 0xd8ff9a, { shake: 0.6 }),
    sk('grk_wrath', 'Wrath of the Grove', 'The forest itself rises in a ring of light and roots.', '🌳', 150, 42, 20, 4.0, 0, 8.5, 'aoe', 'groveWrath', 0xa8ff9a, { shake: 0.9 })
  ],
  priest: [
    sk('pri_smite', 'Smite', 'A small bolt of white-gold light.', '✨', 15, 7, 2, 1.3, 24, 0, 'burst', 'lightBolt', 0xbfe8ff),
    sk('pri_heal', 'Holy Light', 'Warm light restores your health.', '✚', 15, 18, 6, 0.28, 0, 0, 'heal', 'heal', 0xbfe8ff),
    sk('pri_aegis', 'Aegis', 'A pale blue shield absorbs damage.', '🛡', 18, 16, 10, 0.2, 0, 0, 'shield', 'shield', 0xbfe8ff, { duration: 10 }),
    sk('pri_consecrate', 'Consecrate', 'Holy ground burns foes in a circle.', '⭕', 24, 20, 9, 1.8, 0, 5.5, 'aoe', 'consecrate', 0xfff2c0, { shake: 0.2 }),
    sk('pri_chains', 'Chains of Light', 'Links of light bind and burn a line of foes.', '⛓', 30, 18, 8, 2.0, 14, 1.8, 'line', 'lightChain', 0xd8f2ff, { shake: 0.25 }),
    sk('pri_dawn', 'Dawn Judgement', 'A white-gold sunburst falls around you.', '🌅', 38, 32, 16, 2.9, 0, 6.5, 'aoe', 'dawn', 0xfff2c0, { shake: 0.6 })
  ],
  caelum: [
    sk('cae_smite', 'Sky Smite', 'A spear of blue-white lightning from above.', '⚡', 60, 9, 2, 1.6, 26, 0, 'burst', 'skyBolt', 0xd8f2ff),
    sk('cae_grace', 'Seraphic Grace', 'Soft blue light restores a large amount of health.', '✚', 60, 24, 7, 0.36, 0, 0, 'heal', 'heal', 0xd8f2ff),
    sk('cae_halo', 'Halo Bulwark', 'A spinning halo shields you from harm.', '🛡', 64, 20, 12, 0.28, 0, 0, 'shield', 'haloShield', 0xd8f2ff, { duration: 10 }),
    sk('cae_verdict', 'Thunder Verdict', 'A crash of sky-thunder strikes the ground.', '🌩', 70, 28, 10, 2.3, 0, 6, 'aoe', 'thunderVerdict', 0xbfe8ff, { shake: 0.6 }),
    sk('cae_rays', 'Binding Rays', 'Rays of light lock a line of enemies in place.', '🌟', 76, 24, 9, 2.5, 15, 1.8, 'line', 'rayBind', 0xffffff, { shake: 0.3 }),
    sk('cae_gate', 'Gates of Heaven', 'Pillars of light open and pour down around you.', '⛩', 84, 38, 18, 3.5, 0, 7.5, 'aoe', 'heavenGate', 0xfff2c0, { shake: 0.8 })
  ],
  noctis: [
    sk('noc_smite', 'Void Smite', 'A shard of violet-black starlight.', '🌑', 150, 10, 2, 1.8, 28, 0, 'burst', 'voidBolt', 0xa8c8ff),
    sk('noc_mend', 'Eclipse Mend', 'Dark light closes your wounds.', '✚', 150, 28, 7, 0.42, 0, 0, 'heal', 'heal', 0xa8c8ff),
    sk('noc_aegis', 'Night Aegis', 'A starless shield absorbs damage.', '🛡', 150, 24, 12, 0.35, 0, 0, 'shield', 'voidShield', 0x9ab0ff, { duration: 10 }),
    sk('noc_rite', 'Umbral Rite', 'A ring of nightfire rises around you.', '🌑', 150, 30, 10, 2.8, 0, 6.5, 'aoe', 'umbralRite', 0xa8c8ff, { shake: 0.5 }),
    sk('noc_chain', 'Star Chain', 'A chain of dead stars lashes ahead.', '⛓', 150, 26, 9, 3.0, 16, 2, 'line', 'starChain', 0xc8d8ff, { shake: 0.35 }),
    sk('noc_eclipse', 'Final Eclipse', 'A black sun swallows the field and bursts.', '🌑', 150, 42, 20, 4.2, 0, 8.5, 'aoe', 'eclipse', 0xa8c8ff, { shake: 1 })
  ],
  summoner: [
    sk('sum_bolt', 'Spirit Bolt', 'A violet bolt of spirit flame.', '🔮', 15, 6, 2, 1.3, 22, 0, 'burst', 'spiritOrb', 0xb46aff),
    sk('sum_wolf', 'Spectral Wolf', 'Summon a spirit wolf that fights beside you.', '🐺', 15, 20, 18, 1.0, 4, 0, 'summon', 'summon', 0xb46aff, { duration: 30, pet: true }),
    sk('sum_soulburst', 'Soul Burst', 'Stored souls burst in a ring of violet fire.', '💥', 18, 16, 6, 1.8, 0, 5, 'aoe', 'soulBurst', 0xc07aff, { shake: 0.3 }),
    sk('sum_hexbind', 'Hex Bind', 'Violet chains lash out in a cone.', '⛓', 24, 14, 8, 1.7, 0, 6, 'cone', 'violetCone', 0xb46aff, { shake: 0.2 }),
    sk('sum_mend', 'Dark Mend', 'Spirit light restores some health.', '✚', 30, 18, 10, 0.2, 0, 0, 'heal', 'heal', 0xc07aff),
    sk('sum_wildhunt', 'Wild Hunt', 'A stampede of spirits charges across the field.', '🐎', 38, 32, 16, 2.8, 0, 6.5, 'aoe', 'wildHunt', 0xd090ff, { shake: 0.7 })
  ],
  beastmaster: [
    sk('bst_bolt', 'Fang Bolt', 'A gold-violet bolt shaped like a fang.', '🐾', 60, 8, 2, 1.6, 24, 0, 'burst', 'beastOrb', 0xc07aff),
    sk('bst_dire', 'Dire Beast', 'Summon a dire beast that mauls your foes.', '🐻', 60, 24, 20, 1.2, 4, 0, 'summon', 'summon', 0xc07aff, { duration: 40, pet: true }),
    sk('bst_howl', 'Howling Ring', 'A shockwave of sound bursts in a wide circle.', '🐺', 64, 18, 6, 2.0, 0, 5.5, 'ring', 'howl', 0xc07aff, { shake: 0.4 }),
    sk('bst_pack', 'Savage Pack', 'Spirit beasts lunge at every foe nearby.', '🐾', 70, 24, 10, 2.6, 0, 6, 'aoe', 'packStrike', 0xd090ff, { shake: 0.5 }),
    sk('bst_bond', 'Alpha Bond', 'The bond sharpens. Attack rises by 35% for 12 seconds.', '🔗', 76, 22, 22, 0.35, 0, 0, 'buff', 'aura', 0xc07aff, { duration: 12, buff: { stat: 'attack', pct: 0.35 } }),
    sk('bst_kings', 'Kings of the Wild', 'Three beast spirits roar in a storm of violet light.', '🦁', 84, 36, 18, 3.4, 0, 7.5, 'aoe', 'beastKings', 0xd090ff, { shake: 0.8 })
  ],
  celestial_herder: [
    sk('her_orb', 'Star Orb', 'A calm orb of starlight drifts to the foe.', '🌟', 150, 10, 2, 1.9, 28, 0, 'burst', 'starOrb', 0xe0b0ff),
    sk('her_kirin', 'Celestial Kirin', 'Summon a kirin of starlight to fight for you.', '🦄', 150, 28, 22, 1.4, 4, 0, 'summon', 'summon', 0xe0b0ff, { duration: 60, pet: true }),
    sk('her_constellation', 'Constellation Nova', 'Lines of stars join and flare around you.', '✨', 150, 24, 7, 2.5, 0, 6.5, 'ring', 'constellation', 0xe0b0ff, { shake: 0.4 }),
    sk('her_tide', 'Astral Tide', 'A tide of starlight rolls over the field.', '🌊', 150, 32, 12, 3.0, 0, 7, 'aoe', 'astralTide', 0xf0c8ff, { shake: 0.6 }),
    sk('her_grace', 'Celestial Grace', 'A gentle star heals your wounds.', '✚', 150, 26, 14, 0.4, 0, 0, 'heal', 'heal', 0xe0b0ff),
    sk('her_herd', 'Herd of Heaven', 'A host of star beasts charges across the field.', '🌌', 150, 44, 20, 4.0, 0, 8.5, 'aoe', 'heavenHerd', 0xf0c8ff, { shake: 0.9 })
  ]
};

export const SKILLS_BY_JOB: Record<string, SkillDef[]> = {
  adventurer: ADVENTURER_SKILLS,
  ...TABLE
};

export function skillsFor(jobId: string): SkillDef[] {
  return SKILLS_BY_JOB[jobId] ?? ADVENTURER_SKILLS;
}

export function findSkill(jobId: string, skillId: string): SkillDef | undefined {
  return skillsFor(jobId).find((s) => s.id === skillId);
}

// Flat list of all job ids for validation.
export const ALL_JOB_IDS: string[] = ['adventurer', ...JOB_LINES.flatMap((l) => l.tiers.map((t) => t.id))];

// Primary auto attack used by left click / attack button. Scales with weapon.
export interface BasicAttack { name: string; pct: number; range: number; style: string; color: number; }
export const BASIC_ATTACKS: Record<string, BasicAttack> = {
  adventurer: { name: 'Sword Strike', pct: 0.9, range: 3.2, style: 'melee', color: 0xe8d9a8 },
  mercenary: { name: 'Greatsword Cleave', pct: 1.05, range: 3.9, style: 'melee', color: 0xffc83a },
  blademaster: { name: 'Blade Rush', pct: 1.2, range: 4.1, style: 'melee', color: 0xffb347 },
  master_swordsman: { name: 'Sovereign Cut', pct: 1.4, range: 4.4, style: 'melee', color: 0xffe08a },
  magician: { name: 'Ember Tap', pct: 0.9, range: 20, style: 'projectile', color: 0xff6a2a },
  elemental_keeper: { name: 'Storm Tap', pct: 1.05, range: 22, style: 'projectile', color: 0x9ad8ff },
  ascended_druid: { name: 'Sun Tap', pct: 1.2, range: 24, style: 'projectile', color: 0xffd25a },
  archer: { name: 'Quick Shot', pct: 0.95, range: 26, style: 'arrow', color: 0x9cff6a },
  ranger: { name: 'Hunter\'s Shot', pct: 1.1, range: 28, style: 'arrow', color: 0x7dff6a },
  grove_keeper: { name: 'Verdant Shot', pct: 1.3, range: 30, style: 'arrow', color: 0xc8ff8a },
  priest: { name: 'Light Tap', pct: 0.9, range: 20, style: 'projectile', color: 0xbfe8ff },
  caelum: { name: 'Sky Tap', pct: 1.05, range: 22, style: 'projectile', color: 0xd8f2ff },
  noctis: { name: 'Void Tap', pct: 1.2, range: 24, style: 'projectile', color: 0xa8c8ff },
  summoner: { name: 'Spirit Tap', pct: 0.9, range: 20, style: 'projectile', color: 0xb46aff },
  beastmaster: { name: 'Fang Tap', pct: 1.05, range: 22, style: 'projectile', color: 0xc07aff },
  celestial_herder: { name: 'Star Tap', pct: 1.2, range: 24, style: 'projectile', color: 0xe0b0ff }
};
