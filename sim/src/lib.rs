//! Ironveil deterministic simulation core (M0 skeleton).
//! Rules: no floats, no wall-clock, no hash-ordered iteration. Entities iterate in index order.
pub mod fixed;
pub mod path;
pub mod rng;

use fixed::{Fx, Vec2};
use rng::Rng;

pub const TICK_HZ: u32 = 15;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Command {
    /// Move entity `id` towards a target position.
    Move { id: u32, x: i32, y: i32 }, // x,y in Q16.16 raw
    Stop { id: u32 },
}

#[derive(Clone, Debug)]
pub struct Entity {
    pub pos: Vec2,
    pub target: Option<Vec2>,
    pub speed: Fx,
    pub hp: i32,
}

pub struct World {
    pub tick: u32,
    pub rng: Rng,
    pub entities: Vec<Entity>,
    pending: Vec<(u32, Command)>, // (tick, command), kept in insertion order
}

impl World {
    /// Creates a world with `n` entities scattered by the seeded RNG on a 256x256 map.
    pub fn new(seed: u64, n: u32) -> World {
        let mut rng = Rng::new(seed);
        let mut entities = Vec::with_capacity(n as usize);
        for _ in 0..n {
            let x = rng.below(256) as i32;
            let y = rng.below(256) as i32;
            entities.push(Entity {
                pos: Vec2::new(Fx::from_int(x), Fx::from_int(y)),
                target: None,
                speed: Fx::ratio(1, 4),
                hp: 100,
            });
        }
        World { tick: 0, rng, entities, pending: Vec::new() }
    }

    pub fn push_command(&mut self, at_tick: u32, c: Command) {
        self.pending.push((at_tick, c));
    }

    pub fn step(&mut self) {
        // Apply commands scheduled for this tick, in insertion order.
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
        // Move entities.
        for e in self.entities.iter_mut() {
            if let Some(t) = e.target {
                let d = t.sub(e.pos);
                let dist = d.len();
                if dist <= e.speed {
                    e.pos = t;
                    e.target = None;
                } else {
                    e.pos = e.pos.add(d.normalized().scale(e.speed));
                }
            }
        }
        self.tick += 1;
    }

    fn apply(&mut self, c: Command) {
        match c {
            Command::Move { id, x, y } => {
                if let Some(e) = self.entities.get_mut(id as usize) {
                    e.target = Some(Vec2::new(Fx(x), Fx(y)));
                }
            }
            Command::Stop { id } => {
                if let Some(e) = self.entities.get_mut(id as usize) {
                    e.target = None;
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
            w.push_command(3, Command::Move { id, x: Fx::from_int(100 + (id as i32 % 50)).0, y: Fx::from_int(200).0 });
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
    const GOLDEN: u64 = 7652958560049642147;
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
                (0..50u32).map(|i| (5 + i, Command::Move { id: i, x: Fx::from_int(10 + i as i32).0, y: Fx::from_int(20).0 })).collect();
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
