//! Static unit data (M1 slice). Later this moves to data files; keep numbers here balanced by test, not by feel.
use crate::fixed::Fx;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Weapon { Bullet = 0, Shell = 1, AntiArmor = 2 }
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Armor { Infantry = 0, Vehicle = 1, Structure = 2 }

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
    pub producible: bool,
    pub structure: bool,
    pub footprint: i32, // structures: square size in tiles (0 for units)
}

pub const RIFLEMAN: u8 = 0;
pub const ROCKETEER: u8 = 1;
pub const TANK: u8 = 2;

pub const REFINERY: u8 = 3;
pub const FACTORY: u8 = 4;
pub const HARVESTER: u8 = 5;

pub const UNITS: [UnitDef; 6] = [
    UnitDef { name: "rifleman", hp: 100, speed: Fx::ratio(1, 5), range: Fx::from_int(5), vision: Fx::from_int(10), damage: 8, cooldown: 8, weapon: Weapon::Bullet, armor: Armor::Infantry, cost: 100, build_ticks: 90, producible: true, structure: false, footprint: 0 },
    UnitDef { name: "rocketeer", hp: 80, speed: Fx::ratio(9, 50), range: Fx::from_int(7), vision: Fx::from_int(10), damage: 40, cooldown: 30, weapon: Weapon::AntiArmor, armor: Armor::Infantry, cost: 200, build_ticks: 150, producible: true, structure: false, footprint: 0 },
    UnitDef { name: "tank", hp: 400, speed: Fx::ratio(1, 4), range: Fx::from_int(8), vision: Fx::from_int(11), damage: 30, cooldown: 20, weapon: Weapon::Shell, armor: Armor::Vehicle, cost: 700, build_ticks: 300, producible: true, structure: false, footprint: 0 },
    UnitDef { name: "refinery", hp: 1000, speed: Fx::ZERO, range: Fx::ZERO, vision: Fx::from_int(8), damage: 0, cooldown: 0, weapon: Weapon::Bullet, armor: Armor::Structure, cost: 1500, build_ticks: 0, producible: false, structure: true, footprint: 3 },
    UnitDef { name: "factory", hp: 1200, speed: Fx::ZERO, range: Fx::ZERO, vision: Fx::from_int(8), damage: 0, cooldown: 0, weapon: Weapon::Bullet, armor: Armor::Structure, cost: 2000, build_ticks: 0, producible: false, structure: true, footprint: 3 },
    UnitDef { name: "harvester", hp: 300, speed: Fx::ratio(3, 20), range: Fx::ZERO, vision: Fx::from_int(8), damage: 0, cooldown: 0, weapon: Weapon::Bullet, armor: Armor::Vehicle, cost: 800, build_ticks: 300, producible: true, structure: false, footprint: 0 },
];

/// Harvesting numbers: ore per tick taken, cargo capacity, credits per ore unit.
pub const HARVEST_RATE: i32 = 1;
pub const CARGO_CAP: i32 = 100;
pub const CREDITS_PER_ORE: i32 = 2;
pub const START_CREDITS: i32 = 1000;

/// Projectile speed in tiles per tick by weapon (Bullet, Shell, AntiArmor).
pub const PROJ_SPEED: [Fx; 3] = [Fx::ratio(3, 2), Fx::ratio(4, 5), Fx::ratio(3, 5)];

/// Damage percent by weapon (row) against armour (column).
pub const MATRIX: [[i32; 3]; 3] = [
    [100, 15, 10],  // Bullet
    [60, 100, 80],  // Shell
    [30, 150, 90],  // AntiArmor
];

pub fn damage(weapon: Weapon, base: i32, armor: Armor) -> i32 {
    base * MATRIX[weapon as usize][armor as usize] / 100
}
