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
}

pub const RIFLEMAN: u8 = 0;
pub const ROCKETEER: u8 = 1;
pub const TANK: u8 = 2;

pub const UNITS: [UnitDef; 3] = [
    UnitDef { name: "rifleman", hp: 100, speed: Fx::ratio(1, 5), range: Fx::from_int(5), vision: Fx::from_int(10), damage: 8, cooldown: 8, weapon: Weapon::Bullet, armor: Armor::Infantry, cost: 100 },
    UnitDef { name: "rocketeer", hp: 80, speed: Fx::ratio(9, 50), range: Fx::from_int(7), vision: Fx::from_int(10), damage: 40, cooldown: 30, weapon: Weapon::AntiArmor, armor: Armor::Infantry, cost: 200 },
    UnitDef { name: "tank", hp: 400, speed: Fx::ratio(1, 4), range: Fx::from_int(8), vision: Fx::from_int(11), damage: 30, cooldown: 20, weapon: Weapon::Shell, armor: Armor::Vehicle, cost: 700 },
];

/// Damage percent by weapon (row) against armour (column).
pub const MATRIX: [[i32; 3]; 3] = [
    [100, 15, 10],  // Bullet
    [60, 100, 80],  // Shell
    [30, 150, 90],  // AntiArmor
];

pub fn damage(weapon: Weapon, base: i32, armor: Armor) -> i32 {
    base * MATRIX[weapon as usize][armor as usize] / 100
}
