//! Ironveil deterministic simulation core (M0 skeleton).
//! Rules: no floats, no wall-clock, no hash-ordered iteration. Entities iterate in index order.
pub mod data;
mod ai;
mod econ;
mod fog;
pub mod fixed;
pub mod map;
pub mod path;
pub mod rng;
pub mod strike;

use data::UNITS;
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
    /// Like Move, but the unit engages enemies it sees on the way.
    AttackMove { id: u32, x: i32, y: i32 },
    Attack { id: u32, target: u32 },
    /// Queue a unit of `kind` for `team` at its first factory.
    Produce { team: u8, kind: u8 },
    /// New units (except harvesters) attack-move to this tile after leaving the factory.
    Rally { team: u8, x: i32, y: i32 },
    /// Place a structure (cost charged up front, completes after its build time).
    Build { team: u8, kind: u8, x: i32, y: i32 },
    Sell { id: u32 },
    /// Toggle repair on a structure (costs half of the build cost over a full repair).
    Repair { id: u32 },
    /// 0 = aggressive (chase what it sees), 1 = hold (only shoot what is in weapon range, never chase).
    Stance { id: u32, stance: u8 },
    Stop { id: u32 },
    /// Launch a charged missile silo `id` at tile (x, y).
    Launch { id: u32, x: i32, y: i32 },
    /// Test strike without a silo (debug/preview); `prep` and `flight` in ticks.
    DebugStrike { team: u8, x: i32, y: i32, prep: u32, flight: u32 },
    /// Test carpet strike without an uplink; `prep` and `flight` in ticks.
    DebugCarpet { team: u8, x: i32, y: i32, prep: u32, flight: u32 },
}

#[derive(Clone, Debug)]
pub struct Entity {
    pub pos: Vec2,
    pub goal: Option<u32>, // goal cell index (key into flow-field cache)
    pub speed: Fx,
    pub hp: i32,
    pub team: u8,
    pub kind: u8,
    pub alive: bool,
    pub cd: u16,
    pub attack_move: bool,
    pub target: Option<u32>,
    pub fired_at: i32, // target index fired at this tick, or -1 (render hint, not hashed)
    pub cargo: i32,
    pub hstate: u8, // harvester: 0 decide, 1 to ore, 2 harvesting, 3 to refinery
    pub build: u32, // structures: construction ticks remaining (0 = complete)
    pub freed: bool, // structure footprint already released
    pub repair: bool,
    pub stance: u8,
}

#[derive(Clone, Debug)]
pub struct Proj {
    pub pos: Vec2,
    pub target: u32,
    pub last: Vec2, // last known target position (used when the target dies in flight)
    pub damage: i32,
    pub weapon: data::Weapon,
}

pub struct World {
    pub tick: u32,
    pub rng: Rng,
    pub map: Map,
    pub grid: Grid,
    pub entities: Vec<Entity>,
    pub projectiles: Vec<Proj>,
    pub ore: Vec<i32>,
    pub credits: [i32; 2],
    pub queues: [Vec<(u8, u32)>; 2], // (kind, ticks progressed)
    pub fog: [Vec<u8>; 2],           // 0 unexplored, 1 explored, 2 visible
    pub rally: [Option<(i32, i32)>; 2],
    pub ai: [Option<u8>; 2],         // AI difficulty per team (None = human)
    pub ai_cycle: [u32; 2],
    pub sw: strike::Strikes,
    fields: BTreeMap<u32, FlowField>,
    pending: Vec<(u32, Command)>, // (tick, command), kept in insertion order
}

impl Entity {
    pub fn spawn(x: i32, y: i32, team: u8, kind: u8) -> Entity {
        let d = &UNITS[kind as usize];
        Entity {
            pos: Vec2::new(Fx::from_int(x) + Fx::ratio(1, 2), Fx::from_int(y) + Fx::ratio(1, 2)),
            goal: None,
            speed: d.speed,
            hp: d.hp,
            team,
            kind,
            alive: true,
            cd: 0,
            attack_move: false,
            target: None,
            fired_at: -1,
            cargo: 0,
            hstate: 0,
            build: 0,
            freed: false,
            repair: false,
            stance: 0,
        }
    }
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
            entities.push(Entity::spawn(x, y, 0, 0));
        }
        World {
            tick: 0,
            rng,
            map,
            grid,
            entities,
            projectiles: Vec::new(),
            ore: vec![0; (W * H) as usize],
            credits: [data::START_CREDITS; 2],
            queues: [Vec::new(), Vec::new()],
            fog: [vec![0; (W * H) as usize], vec![0; (W * H) as usize]],
            rally: [None, None],
            ai: [None, None],
            ai_cycle: [0, 0],
            sw: strike::Strikes::default(),
            fields: BTreeMap::new(),
            pending: Vec::new(),
        }
    }

    /// Two armies of `per_team` mixed units: team 0 on the west side, team 1 on the east.
    pub fn new_battle(seed: u64, per_team: u32) -> World {
        let mut w = World::new(seed, 0);
        for team in 0..2u8 {
            let (x0, x1) = if team == 0 { (30, 90) } else { (166, 226) };
            let mut count = 0;
            while count < per_team {
                let x = x0 + w.rng.below((x1 - x0) as u32) as i32;
                let y = 78 + w.rng.below(100) as i32;
                if w.grid.blocked[w.grid.idx(x, y)] {
                    continue;
                }
                let kind = match count % 5 { 0 | 1 => 0, 2 | 3 => 1, _ => 2 };
                w.entities.push(Entity::spawn(x, y, team, kind));
                count += 1;
            }
        }
        w
    }

    pub fn push_command(&mut self, at_tick: u32, c: Command) {
        self.pending.push((at_tick, c));
    }

    /// Nearest open tile to (x, y), searching square rings outward in a fixed order.
    pub(crate) fn nearest_open(&self, x: i32, y: i32) -> Option<(i32, i32)> {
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
        for i in 0..self.entities.len() {
            self.entities[i].fired_at = -1;
            if !self.entities[i].alive {
                continue;
            }
            if self.entities[i].build > 0 {
                self.entities[i].build -= 1;
                continue; // under construction: inert
            }
            if self.entities[i].cd > 0 {
                self.entities[i].cd -= 1;
            }
            if self.entities[i].kind == data::HARVESTER {
                self.harvest(i);
            }
            let can_fight = self.entities[i].goal.is_none() || self.entities[i].attack_move;
            if can_fight && self.fight(i) {
                continue;
            }
            let Some(goal) = self.entities[i].goal else { continue };
            if UNITS[self.entities[i].kind as usize].air {
                // Flyers steer straight at the goal cell centre; no terrain, no flow field.
                let e = &mut self.entities[i];
                let tgt = Vec2::new(Fx::from_int(goal as i32 % W) + half, Fx::from_int(goal as i32 / W) + half);
                let d = tgt.sub(e.pos);
                if d.len() <= e.speed {
                    e.pos = tgt;
                    e.goal = None;
                    e.attack_move = false;
                } else {
                    e.pos = e.pos.add(d.normalized().scale(e.speed));
                }
                continue;
            }
            self.ensure_field(goal);
            let e = &mut self.entities[i];
            let ff = &self.fields[&goal];
            let (cx, cy) = (e.pos.x.to_int(), e.pos.y.to_int());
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
                    e.attack_move = false;
                }
            } else {
                e.pos = e.pos.add(d.normalized().scale(e.speed));
            }
        }
        self.run_repairs();
        self.separate();
        self.update_projectiles();
        self.run_strikes();
        self.release_dead_footprints();
        self.update_fog();
        self.run_production();
        self.run_ai();
        self.tick += 1;
    }

    /// Moves projectiles toward their targets and applies damage on arrival (index order, deterministic).
    fn update_projectiles(&mut self) {
        let mut keep = Vec::with_capacity(self.projectiles.len());
        let projs = core::mem::take(&mut self.projectiles);
        for mut p in projs {
            let tgt = &self.entities[p.target as usize];
            if tgt.alive {
                p.last = tgt.pos;
            }
            let sp = data::PROJ_SPEED[p.weapon as usize];
            let d = p.last.sub(p.pos);
            if d.len() <= sp {
                let tgt = &mut self.entities[p.target as usize];
                if tgt.alive {
                    let dmg = data::damage(p.weapon, p.damage, UNITS[tgt.kind as usize].armor);
                    tgt.hp -= dmg;
                    if tgt.hp <= 0 {
                        tgt.alive = false;
                    }
                }
            } else {
                p.pos = p.pos.add(d.normalized().scale(sp));
                keep.push(p);
            }
        }
        self.projectiles = keep;
    }

    /// Separation steering: overlapping units push each other apart (coarse spatial buckets, index order).
    fn separate(&mut self) {
        const CELL: i32 = 4;
        const BW: i32 = W / CELL;
        let radius = Fx::ratio(9, 10);
        let r2 = (radius.0 as i64) * (radius.0 as i64);
        let mut head = vec![u32::MAX; (BW * BW) as usize];
        let mut next = vec![u32::MAX; self.entities.len()];
        for (i, e) in self.entities.iter().enumerate().rev() {
            if !e.alive || UNITS[e.kind as usize].structure || UNITS[e.kind as usize].air {
                continue;
            }
            let b = ((e.pos.y.to_int() / CELL).clamp(0, BW - 1) * BW + (e.pos.x.to_int() / CELL).clamp(0, BW - 1)) as usize;
            next[i] = head[b];
            head[b] = i as u32;
        }
        for i in 0..self.entities.len() {
            if !self.entities[i].alive || UNITS[self.entities[i].kind as usize].structure || UNITS[self.entities[i].kind as usize].air {
                continue;
            }
            let pi = self.entities[i].pos;
            let (bx, by) = ((pi.x.to_int() / CELL).clamp(0, BW - 1), (pi.y.to_int() / CELL).clamp(0, BW - 1));
            let mut push = Vec2::default();
            for yy in (by - 1).max(0)..=(by + 1).min(BW - 1) {
                for xx in (bx - 1).max(0)..=(bx + 1).min(BW - 1) {
                    let mut j = head[(yy * BW + xx) as usize];
                    while j != u32::MAX {
                        if j as usize != i {
                            let mut d = pi.sub(self.entities[j as usize].pos);
                            if d.x.0 == 0 && d.y.0 == 0 {
                                // Exactly stacked: split along an axis chosen from the indices, opposite for the pair.
                                let axis = [(1, 0), (0, 1), (-1, 0), (0, -1)][(i + j as usize) % 4];
                                let sgn = if i < j as usize { 1 } else { -1 };
                                d = Vec2::new(Fx(axis.0 * sgn * 4096), Fx(axis.1 * sgn * 4096));
                            }
                            let d2 = d.len2_raw();
                            if d2 < r2 {
                                let len = d.len();
                                let overlap = (radius - len) / radius; // 0..1
                                push = push.add(d.normalized().scale(overlap * Fx::ratio(1, 12)));
                            }
                        }
                        j = next[j as usize];
                    }
                }
            }
            if push.x.0 != 0 || push.y.0 != 0 {
                let np = pi.add(push);
                let (cx, cy) = (np.x.to_int().clamp(0, W - 1), np.y.to_int().clamp(0, H - 1));
                if !self.grid.blocked[self.grid.idx(cx, cy)] {
                    self.entities[i].pos = np;
                }
            }
        }
    }

    /// Combat for entity `i`. Returns true when it used its turn (fired or chased), false to continue moving.
    fn fight(&mut self, i: usize) -> bool {
        let me = self.entities[i].clone();
        let def = &UNITS[me.kind as usize];
        if def.damage == 0 {
            return false;
        }
        // Drop dead targets.
        let mut target = me.target.filter(|&t| self.entities[t as usize].alive && data::can_hit(def, &UNITS[self.entities[t as usize].kind as usize]));
        if target.is_none() && (self.tick + i as u32) % 4 == 0 {
            // Acquire the nearest visible enemy (lowest index on ties).
            let reach = if me.stance == 1 { def.range } else { def.vision };
            let vis2 = (reach.0 as i64) * (reach.0 as i64);
            let mut best: Option<(i64, u32)> = None;
            for (j, o) in self.entities.iter().enumerate() {
                if !o.alive || o.team == me.team || !data::can_hit(def, &UNITS[o.kind as usize]) {
                    continue;
                }
                let d2 = o.pos.sub(me.pos).len2_raw();
                if d2 <= vis2 && best.map_or(true, |(bd, _)| d2 < bd) {
                    best = Some((d2, j as u32));
                }
            }
            target = best.map(|b| b.1);
        }
        self.entities[i].target = target;
        let Some(t) = target else { return false };
        let tp = self.entities[t as usize].pos;
        let d = tp.sub(me.pos);
        let r2 = (def.range.0 as i64) * (def.range.0 as i64);
        if d.len2_raw() <= r2 {
            if me.cd == 0 {
                self.projectiles.push(Proj { pos: me.pos, target: t, last: tp, damage: def.damage, weapon: def.weapon });
                self.entities[i].cd = def.cooldown;
                self.entities[i].fired_at = t as i32;
            }
            return true;
        }
        if me.stance == 1 {
            self.entities[i].target = None; // hold: never chase
            return false;
        }
        // Chase: straight steer with axis sliding around blocked cells.
        let step = d.normalized().scale(me.speed);
        let tries = [step, Vec2::new(step.x, Fx::ZERO), Vec2::new(Fx::ZERO, step.y)];
        for s in tries {
            let np = me.pos.add(s);
            if def.air || !self.grid.blocked[self.grid.idx(np.x.to_int().clamp(0, W - 1), np.y.to_int().clamp(0, H - 1))] {
                self.entities[i].pos = np;
                break;
            }
        }
        true
    }

    /// Sends entity `id` to the nearest open tile around (x, y).
    pub(crate) fn order_move(&mut self, id: u32, x: i32, y: i32, am: bool) {
        if (id as usize) >= self.entities.len() {
            return;
        }
        let air = UNITS[self.entities[id as usize].kind as usize].air;
        let Some((gx, gy)) = (if air { Some((x.clamp(0, W - 1), y.clamp(0, H - 1))) } else { self.nearest_open(x, y) }) else { return };
        let key = (gy * W + gx) as u32;
        if !air {
            self.ensure_field(key);
        }
        let e = &mut self.entities[id as usize];
        e.goal = Some(key);
        e.attack_move = am;
        if !am {
            e.target = None;
        }
    }

    /// Makes sure the flow field for goal cell `key` is cached (rebuilt after structures change the grid).
    pub(crate) fn ensure_field(&mut self, key: u32) {
        if self.fields.contains_key(&key) {
            return;
        }
        if self.fields.len() >= 64 {
            let used: Vec<u32> = self.entities.iter().filter_map(|e| e.goal).collect();
            if let Some(v) = self.fields.keys().copied().find(|k| !used.contains(k)) {
                self.fields.remove(&v);
            }
        }
        let (gx, gy) = (key as i32 % W, key as i32 / W);
        let ff = self.grid.flow_field(gx, gy);
        self.fields.insert(key, ff);
    }

    fn apply(&mut self, c: Command) {
        match c {
            Command::Attack { id, target } => {
                if (id as usize) < self.entities.len() && (target as usize) < self.entities.len() && data::can_hit(&UNITS[self.entities[id as usize].kind as usize], &UNITS[self.entities[target as usize].kind as usize]) {
                    let e = &mut self.entities[id as usize];
                    e.goal = None;
                    e.attack_move = false;
                    e.target = Some(target);
                }
            }
            Command::Move { id, x, y } | Command::AttackMove { id, x, y } => {
                self.order_move(id, x, y, matches!(c, Command::AttackMove { .. }));
            }
            Command::Produce { team, kind } => self.enqueue(team, kind),
            Command::Rally { team, x, y } => {
                if team < 2 {
                    self.rally[team as usize] = Some((x.clamp(0, W - 1), y.clamp(0, H - 1)));
                }
            }
            Command::Build { team, kind, x, y } => self.build_structure(team, kind, x, y),
            Command::Sell { id } => self.sell(id),
            Command::Stance { id, stance } => {
                if let Some(e) = self.entities.get_mut(id as usize) {
                    e.stance = stance.min(1);
                }
            }
            Command::Repair { id } => {
                if let Some(e) = self.entities.get_mut(id as usize) {
                    if e.alive && UNITS[e.kind as usize].structure && e.build == 0 {
                        e.repair = !e.repair;
                    }
                }
            }
            Command::Stop { id } => {
                if let Some(e) = self.entities.get_mut(id as usize) {
                    e.goal = None;
                    e.attack_move = false;
                    e.target = None;
                }
            }
            Command::Launch { id, x, y } => self.launch(id, x, y),
            Command::DebugStrike { team, x, y, prep, flight } => self.debug_strike(team, x, y, prep, flight),
            Command::DebugCarpet { team, x, y, prep, flight } => self.debug_carpet(team, x, y, prep, flight),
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
        feed(self.fog[0].iter().filter(|&&c| c > 0).count() as u64 * 65537 + self.fog[1].iter().filter(|&&c| c > 0).count() as u64);
        let rally: u64 = self.rally.iter().map(|r| r.map_or(0, |(x, y)| (x * 1000 + y + 1) as u64)).sum();
        if rally != 0 {
            feed(rally); // only hashed once a rally point exists, so older golden hashes stay valid
        }
        feed(self.ai_cycle[0] as u64 * 31 + self.ai_cycle[1] as u64);
        feed(self.credits[0] as u32 as u64);
        feed(self.credits[1] as u32 as u64);
        feed(self.ore.iter().map(|&o| o as i64 as u64).fold(0u64, |a, b| a.wrapping_mul(31).wrapping_add(b)));
        feed(self.projectiles.len() as u64);
        for p in &self.projectiles {
            feed(p.pos.x.0 as u32 as u64);
            feed(p.pos.y.0 as u32 as u64);
        }
        for e in &self.entities {
            feed(e.pos.x.0 as u32 as u64);
            feed(e.pos.y.0 as u32 as u64);
            feed(e.hp as u32 as u64);
            feed(((e.team as u64) << 24) | ((e.kind as u64) << 16) | ((e.alive as u64) << 8) | e.cd as u64);
            feed(((e.cargo as u64) << 8) | e.hstate as u64);
            feed(e.build as u64);
            if e.repair {
                feed(0xBEEF);
            }
            if e.stance != 0 {
                feed(0x57A9CE);
            }
        }
        if !self.sw.is_empty() {
            feed(self.sw.hash()); // only fed once a silo, interceptor or strike exists: older replays keep their hashes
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
/// Starts a two-army battle: `per_team` units for each of team 0 (west) and team 1 (east).
#[no_mangle]
pub extern "C" fn sim_init_battle(seed_lo: u32, seed_hi: u32, per_team: u32) {
    let seed = ((seed_hi as u64) << 32) | seed_lo as u64;
    *WORLD.lock().unwrap() = Some(World::new_battle(seed, per_team));
}
#[no_mangle]
pub extern "C" fn sim_command_attack_move(at_tick: u32, id: u32, x: i32, y: i32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.push_command(at_tick, Command::AttackMove { id, x, y });
    }
}
/// Starts a skirmish: two bases (factory, refinery, ore field, harvester, 3 riflemen each).
#[no_mangle]
pub extern "C" fn sim_init_skirmish(seed_lo: u32, seed_hi: u32) {
    let seed = ((seed_hi as u64) << 32) | seed_lo as u64;
    *WORLD.lock().unwrap() = Some(World::new_skirmish(seed));
}
/// Enables the built-in AI for `team` at `level` (0 easy, 1 normal, 2 hard).
#[no_mangle]
pub extern "C" fn sim_set_ai(team: u32, level: u32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.set_ai(team as u8, level as u8);
    }
}
#[no_mangle]
pub extern "C" fn sim_command_produce(at_tick: u32, team: u32, kind: u32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.push_command(at_tick, Command::Produce { team: team as u8, kind: kind as u8 });
    }
}
#[no_mangle]
pub extern "C" fn sim_command_rally(at_tick: u32, team: u32, x: i32, y: i32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.push_command(at_tick, Command::Rally { team: team as u8, x, y });
    }
}
/// Rally point for a team as x * 1000 + y, or -1 when none is set.
#[no_mangle]
pub extern "C" fn sim_rally(team: u32) -> i32 {
    WORLD.lock().unwrap().as_ref().map_or(-1, |w| w.rally[(team & 1) as usize].map_or(-1, |(x, y)| x * 1000 + y))
}
#[no_mangle]
pub extern "C" fn sim_credits(team: u32) -> i32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| w.credits[(team & 1) as usize])
}
/// Ore per cell (i32), row-major; valid while the world lives (contents change as ore is harvested).
#[no_mangle]
pub extern "C" fn sim_ore() -> *const i32 {
    WORLD.lock().unwrap().as_ref().map_or(core::ptr::null(), |w| w.ore.as_ptr())
}
/// Production queue length and head progress percent for a team: returns len*1000 + percent.
#[no_mangle]
pub extern "C" fn sim_queue(team: u32) -> i32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| {
        let q = &w.queues[(team & 1) as usize];
        match q.first() {
            Some(&(k, p)) => q.len() as i32 * 1000 + (p * 100 / UNITS[k as usize].build_ticks) as i32,
            None => 0,
        }
    })
}
#[no_mangle]
pub extern "C" fn sim_command_build(at_tick: u32, team: u32, kind: u32, x: i32, y: i32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.push_command(at_tick, Command::Build { team: team as u8, kind: kind as u8, x, y });
    }
}
#[no_mangle]
pub extern "C" fn sim_command_stance(at_tick: u32, id: u32, stance: u32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.push_command(at_tick, Command::Stance { id, stance: stance as u8 });
    }
}
#[no_mangle]
pub extern "C" fn sim_command_repair(at_tick: u32, id: u32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.push_command(at_tick, Command::Repair { id });
    }
}
#[no_mangle]
pub extern "C" fn sim_command_sell(at_tick: u32, id: u32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.push_command(at_tick, Command::Sell { id });
    }
}
/// Placement preview: 1 if the structure could be placed now, 0 otherwise (read-only).
#[no_mangle]
pub extern "C" fn sim_can_place(team: u32, kind: u32, x: i32, y: i32) -> i32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| w.can_place(team as u8, kind as u8, x, y) as i32)
}
/// 1 if the team has a completed structure of `kind` (used by the UI to grey out locked items).
#[no_mangle]
pub extern "C" fn sim_has_structure(team: u32, kind: u32) -> i32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| w.has_structure((team & 1) as u8, kind as u8) as i32)
}
/// Power for a team: generated * 10000 + consumed (both capped at 9999).
#[no_mangle]
pub extern "C" fn sim_power(team: u32) -> i32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| {
        let (g, u) = w.power(team as u8);
        g.min(9999) * 10000 + u.min(9999)
    })
}
/// Fog grid for `team` (u8 per cell: 0 unexplored, 1 explored, 2 visible), row-major 256x256.
#[no_mangle]
pub extern "C" fn sim_fog(team: u32) -> *const u8 {
    WORLD.lock().unwrap().as_ref().map_or(core::ptr::null(), |w| w.fog[(team & 1) as usize].as_ptr())
}
static PROJ: Mutex<Vec<i32>> = Mutex::new(Vec::new());
/// Projectiles as [x, y, weapon] triples (x,y raw Q16.16); returns pointer, count via sim_proj_count.
#[no_mangle]
pub extern "C" fn sim_proj() -> *const i32 {
    let w = WORLD.lock().unwrap();
    let mut m = PROJ.lock().unwrap();
    m.clear();
    if let Some(w) = w.as_ref() {
        for p in &w.projectiles {
            m.extend_from_slice(&[p.pos.x.0, p.pos.y.0, p.weapon as i32]);
        }
    }
    m.as_ptr()
}
#[no_mangle]
pub extern "C" fn sim_proj_count() -> u32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| w.projectiles.len() as u32)
}
static META: Mutex<Vec<i32>> = Mutex::new(Vec::new());
/// Per entity 7 ints: [team, kind, hp_percent, alive, fired_at(-1 none), cargo, build_percent]. Pointer valid until next call.
#[no_mangle]
pub extern "C" fn sim_meta() -> *const i32 {
    let w = WORLD.lock().unwrap();
    let mut m = META.lock().unwrap();
    m.clear();
    if let Some(w) = w.as_ref() {
        for e in &w.entities {
            let max = UNITS[e.kind as usize].hp;
            let bp = if e.build > 0 { 100 - (e.build as i32 * 100 / UNITS[e.kind as usize].build_ticks.max(1) as i32) } else { 100 };
            m.extend_from_slice(&[e.team as i32, e.kind as i32, (e.hp.max(0) * 100 / max), e.alive as i32, e.fired_at, e.cargo, bp]);
        }
    }
    m.as_ptr()
}
#[no_mangle]
pub extern "C" fn sim_command_launch(at_tick: u32, id: u32, x: i32, y: i32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.push_command(at_tick, Command::Launch { id, x, y });
    }
}
#[no_mangle]
pub extern "C" fn sim_command_debug_strike(at_tick: u32, team: u32, x: i32, y: i32, prep: u32, flight: u32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.push_command(at_tick, Command::DebugStrike { team: team as u8, x, y, prep, flight });
    }
}
#[no_mangle]
pub extern "C" fn sim_command_debug_carpet(at_tick: u32, team: u32, x: i32, y: i32, prep: u32, flight: u32) {
    if let Some(w) = WORLD.lock().unwrap().as_mut() {
        w.push_command(at_tick, Command::DebugCarpet { team: team as u8, x, y, prep, flight });
    }
}
/// Charge needed by structure kind `kind` (silo or uplink).
#[no_mangle]
pub extern "C" fn sim_charge_need(kind: u32) -> u32 {
    strike::charge_need(kind as u8)
}
static BOMBS: Mutex<Vec<i32>> = Mutex::new(Vec::new());
/// Bombs of strike `k` as [x, y (raw Q16.16), impact tick] triples; count via sim_strike_bomb_count.
#[no_mangle]
pub extern "C" fn sim_strike_bombs(k: u32) -> *const i32 {
    let w = WORLD.lock().unwrap();
    let mut m = BOMBS.lock().unwrap();
    m.clear();
    if let Some(s) = w.as_ref().and_then(|w| w.sw.list.get(k as usize)) {
        for (p, t) in &s.bombs {
            m.extend_from_slice(&[p.x.0, p.y.0, *t as i32]);
        }
    }
    m.as_ptr()
}
#[no_mangle]
pub extern "C" fn sim_strike_bomb_count(k: u32) -> u32 {
    WORLD.lock().unwrap().as_ref().and_then(|w| w.sw.list.get(k as usize)).map_or(0, |s| s.bombs.len() as u32)
}
/// Silo charge in ticks (0 if `id` is not a completed silo); full at `sim_charge_ticks()`.
#[no_mangle]
pub extern "C" fn sim_silo_charge(id: u32) -> u32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| w.sw.charge_of(id))
}
#[no_mangle]
pub extern "C" fn sim_charge_ticks() -> u32 {
    strike::CHARGE_TICKS
}
/// Interceptor reload ticks left (0 = ready).
#[no_mangle]
pub extern "C" fn sim_interceptor_reload(id: u32) -> u32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| w.sw.reload.iter().find(|r| r.0 == id).map_or(0, |r| r.1))
}
static STRK: Mutex<Vec<i32>> = Mutex::new(Vec::new());
/// Strikes, 17 ints each (index 16 = kind: 0 nuke, 1 carpet): [team, phase, from_x, from_y, to_x, to_y (raw Q16.16), launch, liftoff, impact,
/// icpt_fire, icpt_at, icpt_x, icpt_y (raw), seed, silo (-1 none), front (raw)]. Phases: 0 countdown,
/// 1 flight, 2 blast, 3 done, 4 intercepted, 5 aborted. Count via sim_strike_count.
#[no_mangle]
pub extern "C" fn sim_strikes() -> *const i32 {
    let w = WORLD.lock().unwrap();
    let mut m = STRK.lock().unwrap();
    m.clear();
    if let Some(w) = w.as_ref() {
        for s in &w.sw.list {
            let (ix, iy) = if s.icpt_site != u32::MAX { let p = w.entities[s.icpt_site as usize].pos; (p.x.0, p.y.0) } else { (0, 0) };
            m.extend_from_slice(&[s.team as i32, s.phase as i32, s.from.x.0, s.from.y.0, s.to.x.0, s.to.y.0, s.launch as i32, s.liftoff as i32, s.impact as i32, s.icpt_fire as i32, s.icpt_at as i32, ix, iy, s.seed as i32, s.silo as i32, s.front.0, s.kind as i32]);
        }
    }
    m.as_ptr()
}
#[no_mangle]
pub extern "C" fn sim_strike_count() -> u32 {
    WORLD.lock().unwrap().as_ref().map_or(0, |w| w.sw.list.len() as u32)
}
/// Blast constants for the renderer: [kill radius, blast radius, shock speed per tick, zone radius] raw Q16.16, then zone ticks.
#[no_mangle]
pub extern "C" fn sim_strike_const(i: u32) -> i32 {
    use strike::*;
    match i { 0 => KILL_RADIUS.0, 1 => BLAST_RADIUS.0, 2 => SHOCK_SPEED.0, 3 => ZONE_RADIUS.0, 4 => ZONE_TICKS as i32, 5 => INTERCEPT_RANGE.0, _ => 0 }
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
    fn battle_hashes(seed: u64) -> (Vec<u64>, usize, usize) {
        let mut w = World::new_battle(seed, 100);
        for id in 0..w.entities.len() as u32 {
            let (x, y) = if w.entities[id as usize].team == 0 { (200, 128) } else { (55, 128) };
            w.push_command(1, Command::AttackMove { id, x, y });
        }
        let mut h = Vec::new();
        for _ in 0..1800 {
            w.step();
            if w.tick % 15 == 0 {
                h.push(w.state_hash());
            }
        }
        let a = w.entities.iter().filter(|e| e.alive && e.team == 0).count();
        let b = w.entities.iter().filter(|e| e.alive && e.team == 1).count();
        (h, a, b)
    }
    #[test]
    fn battle_is_deterministic_and_decisive() {
        let (h1, a, b) = battle_hashes(99);
        let (h2, _, _) = battle_hashes(99);
        assert_eq!(h1, h2);
        eprintln!("survivors after 2 min: team0 {a}, team1 {b}");
        assert!(a + b < 200, "nobody died");
    }
    #[test]
    fn counter_relationship_per_cost() {
        use data::*;
        let per_tick_per_cost = |atk: usize, def: usize| {
            let a = &UNITS[atk];
            let d = &UNITS[def];
            (damage(a.weapon, a.damage, d.armor) as f64) / a.cooldown as f64 / a.cost as f64
        };
        // Rocketeers hurt tanks more per cost than tanks hurt rocketeers, and rifles are poor against tanks.
        assert!(per_tick_per_cost(ROCKETEER as usize, TANK as usize) > per_tick_per_cost(TANK as usize, ROCKETEER as usize));
        assert!(per_tick_per_cost(ROCKETEER as usize, TANK as usize) > per_tick_per_cost(RIFLEMAN as usize, TANK as usize));
    }
    #[test]
    fn hold_stance_does_not_chase() {
        let run = |stance: u8| {
            let mut w = World::new(5, 0);
            w.entities.push(Entity::spawn(100, 100, 0, data::RIFLEMAN));
            w.entities.push(Entity::spawn(109, 100, 1, data::TANK)); // inside vision (10), outside range (5)
            w.entities[0].stance = stance;
            w.entities[1].stance = 1; // the tank stays put too
            w.entities[1].hp = 100_000;
            for _ in 0..90 {
                w.step();
            }
            w.entities[0].pos.x.to_int()
        };
        assert!(run(0) > 100 + 2, "aggressive rifleman should advance");
        assert_eq!(run(1), 100, "holding rifleman should stay");
    }

    #[test]
    fn separation_spreads_stacked_units() {
        let mut w = World::new(5, 0);
        for _ in 0..60 {
            w.entities.push(Entity::spawn(128, 128, 0, 0));
        }
        for _ in 0..150 {
            w.step();
        }
        let mut min = i64::MAX;
        for i in 0..w.entities.len() {
            for j in i + 1..w.entities.len() {
                min = min.min(w.entities[i].pos.sub(w.entities[j].pos).len2_raw());
            }
        }
        // closest pair should be at least 0.4 tile apart (0.16 tiles squared in Q32.32)
        eprintln!("closest pair dist^2 raw {min}");
        assert!(min > (Fx::ratio(2, 5).0 as i64).pow(2));
    }
    #[test]
    fn projectile_flies_before_hitting() {
        let mut w = World::new(5, 0);
        w.entities.push(Entity::spawn(100, 100, 0, data::TANK));
        w.entities.push(Entity::spawn(106, 100, 1, data::TANK));
        let hp0 = w.entities[1].hp;
        let mut fired = false;
        for _ in 0..40 {
            w.step();
            if !fired && !w.projectiles.is_empty() {
                fired = true;
                assert_eq!(w.entities[1].hp, hp0, "damage applied instantly");
            }
        }
        assert!(fired && w.entities[1].hp < hp0);
    }
    #[test]
    fn tick_cost_with_big_battle() {
        let mut w = World::new_battle(7, 150);
        for id in 0..w.entities.len() as u32 {
            let x = if w.entities[id as usize].team == 0 { 200 } else { 55 };
            w.push_command(1, Command::AttackMove { id, x, y: 88 + (id as i32 % 24) * 3 });
        }
        let t = std::time::Instant::now();
        for _ in 0..600 {
            w.step();
        }
        eprintln!("avg tick cost, 300 units: {} us", t.elapsed().as_micros() / 600);
    }
    const GOLDEN: u64 = 62818994616034425;
}

/// Replay = seed + entity count + ordered command list; verifying re-simulates and returns hashes.
pub mod replay {
    use super::*;
    pub struct Replay {
        pub seed: u64,
        pub entities: u32,
        pub commands: Vec<(u32, Command)>,
    }
    /// Optional replay setup: a skirmish map (two bases) instead of scattered units, plus built-in AI teams.
    #[derive(Default)]
    pub struct Setup {
        pub skirmish: bool,
        pub ai: Vec<(u8, u8)>,
    }
    impl Replay {
        pub fn hashes(&self, ticks: u32, every: u32) -> Vec<u64> {
            self.hashes_with(&Setup::default(), ticks, every)
        }
        pub fn hashes_with(&self, setup: &Setup, ticks: u32, every: u32) -> Vec<u64> {
            let mut w = if setup.skirmish { World::new_skirmish(self.seed) } else { World::new(self.seed, self.entities) };
            for &(team, level) in &setup.ai {
                w.set_ai(team, level);
            }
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

    fn spawn_at(w: &mut World, x: i32, y: i32, team: u8, kind: u8) -> u32 {
        w.entities.push(Entity::spawn(x, y, team, kind));
        (w.entities.len() - 1) as u32
    }
    #[test]
    fn air_units_fly_straight_over_any_terrain() {
        let mut w = World::new_skirmish(9);
        let g = spawn_at(&mut w, 40, 40, 0, data::GUNSHIP);
        w.push_command(w.tick + 1, Command::Move { id: g, x: 215, y: 200 });
        for _ in 0..1500 {
            w.step();
        }
        let p = w.entities[g as usize].pos;
        assert_eq!((p.x.to_int(), p.y.to_int()), (215, 200));
    }
    #[test]
    fn only_anti_air_can_hit_air() {
        let run = |attacker: u8| {
            let mut w = World::new(3, 0);
            spawn_at(&mut w, 100, 100, 0, attacker);
            let g = spawn_at(&mut w, 104, 100, 1, data::GUNSHIP);
            for _ in 0..600 {
                w.step();
            }
            // the gunship may fight back, so look only at its remaining hp relative to full
            (w.entities[g as usize].alive, w.entities[g as usize].hp)
        };
        let (tank_alive, tank_hp) = run(data::TANK);
        assert!(tank_alive && tank_hp == UNITS[data::GUNSHIP as usize].hp, "tank must not hurt a gunship");
        let (flak_alive, _) = run(data::FLAK);
        assert!(!flak_alive, "flak tank should shoot down a gunship");
        let (rifle_alive, rifle_hp) = run(data::RIFLEMAN);
        assert!(!rifle_alive || rifle_hp < UNITS[data::GUNSHIP as usize].hp, "riflemen should scratch air");
    }
    #[test]
    fn gunship_beats_tank_and_flak_beats_gunship_per_cost() {
        use data::*;
        let dpc = |a: u8, d: u8| {
            let (a, d) = (&UNITS[a as usize], &UNITS[d as usize]);
            assert!(can_hit(a, d));
            (damage(a.weapon, a.damage, d.armor) as f64) / a.cooldown as f64 / a.cost as f64
        };
        assert!(dpc(GUNSHIP, TANK) > dpc(TANK, TANK));
        assert!(dpc(FLAK, GUNSHIP) > dpc(RIFLEMAN, GUNSHIP));
        assert!(!can_hit(&UNITS[GUNSHIP as usize], &UNITS[STRIKER as usize]));
        assert!(!can_hit(&UNITS[FLAK as usize], &UNITS[TANK as usize]));
    }
    #[test]
    fn striker_wrecks_structures() {
        let mut w = World::new(4, 0);
        spawn_at(&mut w, 100, 100, 0, data::STRIKER);
        let f = spawn_at(&mut w, 104, 100, 1, data::TURRET);
        for _ in 0..1200 {
            w.step();
        }
        assert!(!w.entities[f as usize].alive, "striker failed to destroy a turret");
    }
}
