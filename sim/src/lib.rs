//! Ironveil deterministic simulation core (M0 skeleton).
//! Rules: no floats, no wall-clock, no hash-ordered iteration. Entities iterate in index order.
pub mod fixed;
pub mod map;
pub mod path;
pub mod rng;

use fixed::{Fx, Vec2};
use map::{Map, H, W};
use path::{FlowField, Grid};
use rng::Rng;
use std::collections::BTreeMap;

pub const TICK_HZ: u32 = 15;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Command {
    /// Move entity `id` to tile (x, y); the nearest open tile is used if it is blocked.
    Move { id: u32, x: i32, y: i32 },
    Stop { id: u32 },
}

#[derive(Clone, Debug)]
pub struct Entity {
    pub pos: Vec2,
    pub goal: Option<u32>, // goal cell index (key into flow-field cache)
    pub speed: Fx,
    pub hp: i32,
}

pub struct World {
    pub tick: u32,
    pub rng: Rng,
    pub map: Map,
    pub grid: Grid,
    pub entities: Vec<Entity>,
    fields: BTreeMap<u32, FlowField>,
    pending: Vec<(u32, Command)>, // (tick, command), kept in insertion order
}

impl World {
    /// Generates terrain from `seed` and scatters `n` entities on open tiles.
    pub fn new(seed: u64, n: u32) -> World {
        let map = Map::generate(seed);
        let mut grid = Grid::new(W, H);
        grid.blocked = map.blocked.clone();
        let mut rng = Rng::new(seed);
        let mut entities = Vec::with_capacity(n as usize);
        while entities.len() < n as usize {
            let x = rng.below(W as u32) as i32;
            let y = rng.below(H as u32) as i32;
            if grid.blocked[grid.idx(x, y)] {
                continue;
            }
            entities.push(Entity {
                pos: Vec2::new(Fx::from_int(x) + Fx::ratio(1, 2), Fx::from_int(y) + Fx::ratio(1, 2)),
                goal: None,
                speed: Fx::ratio(1, 4),
                hp: 100,
            });
        }
        World { tick: 0, rng, map, grid, entities, fields: BTreeMap::new(), pending: Vec::new() }
    }

    pub fn push_command(&mut self, at_tick: u32, c: Command) {
        self.pending.push((at_tick, c));
    }

    /// Nearest open tile to (x, y), searching square rings outward in a fixed order.
    fn nearest_open(&self, x: i32, y: i32) -> Option<(i32, i32)> {
        let (x, y) = (x.clamp(0, W - 1), y.clamp(0, H - 1));
        for r in 0..W {
            for dy in -r..=r {
                for dx in -r..=r {
                    if dx.abs().max(dy.abs()) != r {
                        continue;
                    }
                    let (nx, ny) = (x + dx, y + dy);
                    if nx >= 0 && ny >= 0 && nx < W && ny < H && !self.grid.blocked[self.grid.idx(nx, ny)] {
                        return Some((nx, ny));
                    }
                }
            }
        }
        None
    }

    pub fn step(&mut self) {
        let now = self.tick;
        let mut i = 0;
        while i < self.pending.len() {
            if self.pending[i].0 == now {
                let (_, c) = self.pending.remove(i);
                self.apply(c);
            } else {
                i += 1;
            }
        }
        let half = Fx::ratio(1, 2);
        for e in self.entities.iter_mut() {
            let Some(goal) = e.goal else { continue };
            let ff = &self.fields[&goal];
            let (cx, cy) = (e.pos.x.to_int(), e.pos.y.to_int());
            // Aim at the next cell centre from the flow field, or the goal cell centre when there.
            let (tx, ty) = match ff.next(&self.grid, cx, cy) {
                Some(c) => c,
                None => (cx, cy),
            };
            let target = Vec2::new(Fx::from_int(tx) + half, Fx::from_int(ty) + half);
            let d = target.sub(e.pos);
            if d.len() <= e.speed {
                e.pos = target;
                if ff.dist[(ty * W + tx) as usize] == 0 {
                    e.goal = None;
                }
            } else {
                e.pos = e.pos.add(d.normalized().scale(e.speed));
            }
        }
        self.tick += 1;
    }

    fn apply(&mut self, c: Command) {
        match c {
            Command::Move { id, x, y } => {
                if (id as usize) < self.entities.len() {
                    if let Some((gx, gy)) = self.nearest_open(x, y) {
                        let key = (gy * W + gx) as u32;
                        if !self.fields.contains_key(&key) {
                            if self.fields.len() >= 64 {
                                // Evict the lowest key still unused by any entity (deterministic).
                                let used: Vec<u32> = self.entities.iter().filter_map(|e| e.goal).collect();
                                let victim = self.fields.keys().copied().find(|k| !used.contains(k));
                                if let Some(v) = victim {
                                    self.fields.remove(&v);
                                }
                            }
                            let ff = self.grid.flow_field(gx, gy);
                            self.fields.insert(key, ff);
                        }
                        self.entities[id as usize].goal = Some(key);
                    }
                }
            }
            Command::Stop { id } => {
                if let Some(e) = self.entities.get_mut(id as usize) {
                    e.goal = None;
                }
            }
        }
    }

    /// FNV-1a 64-bit hash of all gameplay-relevant state.
    pub fn state_hash(&self) -> u64 {
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        let mut feed = |v: u64| {
            for b in v.to_le_bytes() {
                h ^= b as u64;
                h = h.wrapping_mul(0x0000_0100_0000_01b3);
            }
        };
        feed(self.tick as u64);
        feed(self.rng.0);
        for e in &self.entities {
            feed(e.pos.x.0 as u32 as u64);
            feed(e.pos.y.0 as u32 as u64);
            feed(e.hp as u32 as u64);
        }
        h
    }
}

// ---- Wasm C ABI (no wasm-bindgen; same approach as Lotus Racing) ----
use std::sync::Mutex;
static WORLD: Mutex<Option<World>> = Mutex::new(None);

#[no_mangle]
pub extern "C" fn sim_init(seed_lo: u32, seed_hi: u32, n: u32) {
    let seed = ((seed_hi as u64) << 32) | seed_lo as u64;
    *WORLD.lock().unwrap() = Some(World::new(seed, n));
}
#[no_mangle]
pub extern "C" fn sim_command_move(at_tick: u32, id: u32, x: i32, y: i32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.push_command(at_tick, Command::Move { id, x, y });
    }
}
#[no_mangle]
pub extern "C" fn sim_step(ticks: u32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        for _ in 0..ticks {
            w.step();
        }
    }
}
/// Terrain height per cell (1/1000 tile), row-major 256x256. Valid while the world lives.
#[no_mangle]
pub extern "C" fn sim_heights() -> *const i32 {
    WORLD.lock().unwrap().as_ref().map_or(core::ptr::null(), |w| w.map.height.as_ptr())
}
/// Blocked flag per cell (1 = water or cliff), row-major.
#[no_mangle]
pub extern "C" fn sim_blocked() -> *const u8 {
    WORLD.lock().unwrap().as_ref().map_or(core::ptr::null(), |w| w.map.blocked.as_ptr() as *const u8)
}
static SNAP: Mutex<Vec<i32>> = Mutex::new(Vec::new());
/// Fills the snapshot buffer with [x0,y0,x1,y1,...] raw Q16.16 and returns its pointer (valid until next call).
#[no_mangle]
pub extern "C" fn sim_snapshot() -> *const i32 {
    let w = WORLD.lock().unwrap();
    let mut snap = SNAP.lock().unwrap();
    snap.clear();
    if let Some(w) = w.as_ref() {
        for e in &w.entities {
            snap.push(e.pos.x.0);
            snap.push(e.pos.y.0);
        }
    }
    snap.as_ptr()
}
#[no_mangle]
pub extern "C" fn sim_count() -> u32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| w.entities.len() as u32)
}
#[no_mangle]
pub extern "C" fn sim_tick() -> u32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| w.tick)
}
#[no_mangle]
pub extern "C" fn sim_hash_lo() -> u32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| w.state_hash() as u32)
}
#[no_mangle]
pub extern "C" fn sim_hash_hi() -> u32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| (w.state_hash() >> 32) as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(seed: u64) -> Vec<u64> {
        let mut w = World::new(seed, 500);
        for id in 0..500u32 {
            w.push_command(3, Command::Move { id, x: 100 + (id as i32 % 10) * 3, y: 200 });
        }
        let mut hashes = Vec::new();
        for _ in 0..600 {
            w.step();
            if w.tick % 15 == 0 {
                hashes.push(w.state_hash());
            }
        }
        hashes
    }

    #[test]
    fn same_seed_same_hashes() {
        assert_eq!(run(42), run(42));
    }
    #[test]
    fn different_seed_differs() {
        assert_ne!(run(42), run(43));
    }
    #[test]
    fn sqrt_and_div() {
        assert_eq!(Fx::from_int(9).sqrt(), Fx::from_int(3));
        assert_eq!(Fx::from_int(3) / Fx::from_int(2), Fx::ratio(3, 2));
        assert_eq!(Vec2::new(Fx::from_int(3), Fx::from_int(4)).len(), Fx::from_int(5));
    }
    /// Golden hash: if this changes, simulation behaviour changed; update intentionally.
    #[test]
    fn golden_hash() {
        let h = run(42);
        assert_eq!(*h.last().unwrap(), GOLDEN);
    }
    #[test]
    fn units_respect_terrain_and_arrive() {
        let mut w = World::new(1234, 200);
        for id in 0..200u32 {
            w.push_command(1, Command::Move { id, x: 128, y: 128 });
        }
        for _ in 0..1500 {
            w.step();
            for e in &w.entities {
                assert!(!w.grid.blocked[w.grid.idx(e.pos.x.to_int(), e.pos.y.to_int())], "unit entered blocked cell");
            }
        }
        let moving = w.entities.iter().filter(|e| e.goal.is_some()).count();
        eprintln!("still moving after 1500 ticks: {moving}");
        assert!(moving < 20);
    }
    const GOLDEN: u64 = 15402936494421647539;
}

/// Replay = seed + entity count + ordered command list; verifying re-simulates and returns hashes.
pub mod replay {
    use super::*;
    pub struct Replay {
        pub seed: u64,
        pub entities: u32,
        pub commands: Vec<(u32, Command)>,
    }
    impl Replay {
        pub fn hashes(&self, ticks: u32, every: u32) -> Vec<u64> {
            let mut w = World::new(self.seed, self.entities);
            for (t, c) in &self.commands {
                w.push_command(*t, *c);
            }
            let mut out = Vec::new();
            for _ in 0..ticks {
                w.step();
                if w.tick % every == 0 {
                    out.push(w.state_hash());
                }
            }
            out
        }
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn replay_matches_live_run() {
            let cmds: Vec<(u32, Command)> =
                (0..50u32).map(|i| (5 + i, Command::Move { id: i, x: 10 + (i as i32 % 5) * 4, y: 20 })).collect();
            let r = Replay { seed: 7, entities: 100, commands: cmds.clone() };
            // Live run in a different command-insertion order for different ticks still matches.
            let mut w = World::new(7, 100);
            for (t, c) in cmds.iter().rev() {
                w.push_command(*t, *c);
            }
            let mut live = Vec::new();
            for _ in 0..300 {
                w.step();
                if w.tick % 15 == 0 {
                    live.push(w.state_hash());
                }
            }
            assert_eq!(r.hashes(300, 15), live);
        }
    }
}
