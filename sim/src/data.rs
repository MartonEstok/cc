//! Static game data (M1 slice). Later this moves to data files; keep numbers balanced by test, not by feel.
use crate::fixed::Fx;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Weapon { Bullet = 0, Shell = 1, AntiArmor = 2, Flak = 3 }
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Armor { Infantry = 0, Vehicle = 1, Structure = 2, Air = 3 }

pub const NONE: u8 = 255;

pub struct UnitDef {
    pub name: &'static str,
    pub hp: i32,
    pub speed: Fx,
    pub range: Fx,   // tiles
    pub vision: Fx,  // tiles
    pub damage: i32,
    pub cooldown: u16, // ticks
    pub weapon: Weapon,
    pub armor: Armor,
    pub cost: i32,
    pub build_ticks: u32,
    pub producible: bool,  // units made in a production structure
    pub structure: bool,
    pub buildable: bool,   // structures the player may place
    pub footprint: i32,    // structures: square size in tiles
    pub power: i32,        // + generated, - consumed (completed structures only)
    pub requires: u8,      // kind that must exist (completed) to build/produce this
    pub produced_at: u8,   // units: kind of structure that produces it
    pub air: bool,         // flies: ignores terrain and unit collision, drawn above the ground
    pub aa: u8,            // what it can hit: 0 ground only, 1 ground and air, 2 air only
}

pub const RIFLEMAN: u8 = 0;
pub const ROCKETEER: u8 = 1;
pub const TANK: u8 = 2;
pub const REFINERY: u8 = 3;
pub const FACTORY: u8 = 4;
pub const HARVESTER: u8 = 5;
pub const POWER_PLANT: u8 = 6;
pub const BARRACKS: u8 = 7;
pub const TURRET: u8 = 8;
/// Strategic missile silo (superweapon). Charge, launch and blast rules live in `strike.rs`.
pub const SILO: u8 = 9;
/// Anti-ballistic interceptor site: can shoot down one incoming strategic missile per reload.
pub const INTERCEPTOR: u8 = 10;

const fn unit(name: &'static str, hp: i32, speed: Fx, range: i32, vision: i32, damage: i32, cooldown: u16, weapon: Weapon, armor: Armor, cost: i32, build_ticks: u32, produced_at: u8) -> UnitDef {
    UnitDef { name, hp, speed, range: Fx::from_int(range), vision: Fx::from_int(vision), damage, cooldown, weapon, armor, cost, build_ticks, producible: true, structure: false, buildable: false, footprint: 0, power: 0, requires: NONE, produced_at, air: false, aa: 0 }
}
const fn building(name: &'static str, hp: i32, cost: i32, build_ticks: u32, footprint: i32, power: i32, requires: u8, buildable: bool) -> UnitDef {
    UnitDef { name, hp, speed: Fx::ZERO, range: Fx::ZERO, vision: Fx::from_int(8), damage: 0, cooldown: 0, weapon: Weapon::Bullet, armor: Armor::Structure, cost, build_ticks, producible: false, structure: true, buildable, footprint, power, requires, produced_at: NONE, air: false, aa: 0 }
}

pub const SCOUT: u8 = 11;
pub const ARTILLERY: u8 = 12;
pub const HEAVY_TANK: u8 = 13;
pub const TECH_LAB: u8 = 14;
/// Strike uplink: calls in a carpet bombing run (second special weapon, rules in `strike.rs`).
pub const UPLINK: u8 = 16;

pub const AIRFIELD: u8 = 17;
pub const GUNSHIP: u8 = 18;
pub const STRIKER: u8 = 19;
pub const FLAK: u8 = 20;

pub const UNITS: [UnitDef; 21] = [
    UnitDef { aa: 1, ..unit("rifleman", 100, Fx::ratio(1, 5), 5, 10, 8, 8, Weapon::Bullet, Armor::Infantry, 100, 90, BARRACKS) },
    UnitDef { aa: 1, ..unit("rocketeer", 80, Fx::ratio(9, 50), 7, 10, 40, 30, Weapon::AntiArmor, Armor::Infantry, 200, 150, BARRACKS) },
    unit("tank", 400, Fx::ratio(1, 4), 8, 11, 30, 20, Weapon::Shell, Armor::Vehicle, 700, 300, FACTORY),
    building("refinery", 1000, 1500, 300, 3, -30, POWER_PLANT, true),
    building("factory", 1200, 2000, 0, 3, -30, NONE, false),
    UnitDef { speed: Fx::ratio(3, 20), vision: Fx::from_int(8), ..unit("harvester", 300, Fx::ZERO, 0, 8, 0, 0, Weapon::Bullet, Armor::Vehicle, 800, 300, FACTORY) },
    building("power plant", 600, 600, 240, 3, 100, FACTORY, true),
    building("barracks", 800, 500, 200, 3, -20, POWER_PLANT, true),
    UnitDef { range: Fx::from_int(8), vision: Fx::from_int(10), damage: 20, cooldown: 15, weapon: Weapon::Shell, ..building("turret", 500, 400, 150, 1, -10, BARRACKS, true) },
    building("missile silo", 1500, 5000, 900, 3, -60, FACTORY, true),
    building("interceptor site", 700, 1500, 450, 3, -40, BARRACKS, true),
    // Roster additions (ids 11..14)
    unit("scout", 120, Fx::ratio(7, 20), 5, 14, 6, 6, Weapon::Bullet, Armor::Vehicle, 250, 120, FACTORY),
    UnitDef { requires: TECH_LAB, ..unit("artillery", 150, Fx::ratio(3, 25), 14, 9, 50, 45, Weapon::Shell, Armor::Vehicle, 900, 360, FACTORY) },
    UnitDef { requires: TECH_LAB, ..unit("heavy tank", 900, Fx::ratio(17, 100), 9, 11, 55, 25, Weapon::Shell, Armor::Vehicle, 1400, 480, FACTORY) },
    building("tech lab", 700, 900, 280, 3, -40, BARRACKS, true),
    building("reserved", 1, 0, 0, 1, 0, NONE, false), // 15: placeholder
    building("strike uplink", 900, 2500, 450, 3, -40, TECH_LAB, true),
    // Air roster (ids 17..20): airfield, gunship (helicopter), striker (bomber jet), flak tank.
    building("airfield", 900, 1200, 320, 3, -40, TECH_LAB, true),
    UnitDef { air: true, aa: 0, armor: Armor::Air, ..unit("gunship", 250, Fx::ratio(11, 50), 6, 12, 34, 20, Weapon::AntiArmor, Armor::Air, 1000, 360, AIRFIELD) },
    UnitDef { air: true, aa: 0, armor: Armor::Air, ..unit("striker", 180, Fx::ratio(3, 5), 2, 14, 110, 100, Weapon::Shell, Armor::Air, 1200, 420, AIRFIELD) },
    UnitDef { aa: 2, requires: BARRACKS, ..unit("flak tank", 300, Fx::ratio(1, 5), 10, 12, 20, 8, Weapon::Flak, Armor::Vehicle, 600, 260, FACTORY) },
];

/// Harvesting numbers: ore per tick taken, cargo capacity, credits per ore unit.
pub const HARVEST_RATE: i32 = 1;
pub const CARGO_CAP: i32 = 100;
pub const CREDITS_PER_ORE: i32 = 2;
pub const START_CREDITS: i32 = 1000;
/// New structures must be within this many tiles of an existing completed own structure.
pub const BASE_RADIUS: i32 = 16;
/// Percent of cost refunded when selling.
pub const SELL_PERCENT: i32 = 50;

/// Projectile speed in tiles per tick by weapon (Bullet, Shell, AntiArmor).
pub const PROJ_SPEED: [Fx; 4] = [Fx::ratio(3, 2), Fx::ratio(4, 5), Fx::ratio(3, 5), Fx::ratio(2, 1)];

/// Damage percent by weapon (row) against armour (column).
pub const MATRIX: [[i32; 4]; 4] = [
    [100, 15, 10, 35],  // Bullet
    [60, 100, 80, 0],   // Shell
    [30, 150, 90, 50],  // AntiArmor
    [40, 20, 5, 100],   // Flak
];

/// Can an attacker of kind `a` target kind `t`? (air units only fall to anti-air capable weapons)
pub fn can_hit(a: &UnitDef, t: &UnitDef) -> bool {
    if t.air { a.aa >= 1 } else { a.aa <= 1 }
}

pub fn damage(weapon: Weapon, base: i32, armor: Armor) -> i32 {
    base * MATRIX[weapon as usize][armor as usize] / 100
}
