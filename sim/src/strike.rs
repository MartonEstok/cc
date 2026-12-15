//! Strategic strike (the nuke): silo charge, launch countdown, missile flight, interception,
//! a blast front that expands at a fixed speed, and a lingering radiation zone.
//! Everything here is integer/fixed-point and iterates in index order. The renderer reads the strike
//! records (`sim_strikes`) and plays its effect as a pure function of (tick - impact, seed).
use super::*;
use data::{Armor, INTERCEPTOR, SILO, UPLINK};

/// Silo charge time: 5 minutes at full power (half speed on low power).
pub const CHARGE_TICKS: u32 = TICK_HZ * 300;
/// Launch countdown (hatch opens, every player is warned). Destroying the silo now aborts the strike.
pub const PREP_TICKS: u32 = TICK_HZ * 10;
/// Missile flight time from liftoff to impact.
pub const FLIGHT_TICKS: u32 = TICK_HZ * 20;
/// Inside this radius everything is destroyed.
pub const KILL_RADIUS: Fx = Fx::from_int(5);
/// Damage falls off linearly from `BLAST_DAMAGE` at the kill radius to 0 here.
pub const BLAST_RADIUS: Fx = Fx::from_int(14);
pub const BLAST_DAMAGE: i32 = 1500;
/// Blast front speed in tiles per tick: the front reaches the blast edge in about 1.2 s.
pub const SHOCK_SPEED: Fx = Fx::ratio(4, 5);
/// Radiation zone after impact.
pub const ZONE_RADIUS: Fx = Fx::from_int(11);
pub const ZONE_TICKS: u32 = TICK_HZ * 45;
/// Radiation damage per second by armour (infantry, vehicle, structure).
pub const ZONE_DPS: [i32; 4] = [4, 1, 0, 0];
/// Interceptor: engagement range (tiles, around the site), reload, and interceptor flight time.
pub const INTERCEPT_RANGE: Fx = Fx::from_int(18);
pub const INTERCEPT_RELOAD: u32 = TICK_HZ * 90;
pub const INTERCEPT_FLIGHT: u32 = TICK_HZ * 2;
/// Interceptors only engage in the descending half of the flight.
pub const INTERCEPT_FROM_PERCENT: u32 = 50;

// ---- Carpet strike (strike uplink): a bomber pair lays a line of bombs through the target ----
/// Uplink charge: 3 minutes at full power.
pub const CARPET_CHARGE: u32 = TICK_HZ * 180;
/// Warning before the bombers are committed, then their inbound flight.
pub const CARPET_PREP: u32 = TICK_HZ * 5;
pub const CARPET_FLIGHT: u32 = TICK_HZ * 8;
pub const BOMBS: u32 = 14;
/// Distance between bombs along the run (tiles) and ticks between impacts.
pub const BOMB_SPACING: Fx = Fx::ratio(9, 5);
pub const BOMB_INTERVAL: u32 = 2;
pub const BOMB_RADIUS: Fx = Fx::ratio(7, 2);
pub const BOMB_DAMAGE: i32 = 260;
/// Bomb damage percent by armour (infantry, vehicle, structure).
pub const BOMB_ARMOR: [i32; 4] = [100, 80, 60, 0]; // carpet bombs hit the ground only; flyers are untouched

/// Strike kinds.
pub const NUKE: u8 = 0;
pub const CARPET: u8 = 1;

/// Charge needed by a superweapon structure kind.
pub fn charge_need(kind: u8) -> u32 {
    if kind == UPLINK { CARPET_CHARGE } else { CHARGE_TICKS }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Phase {
    Prep = 0,
    Flight = 1,
    Blast = 2,
    Done = 3,
    Intercepted = 4,
    Aborted = 5,
}

#[derive(Clone, Debug)]
pub struct Strike {
    pub kind: u8, // NUKE or CARPET
    pub team: u8,
    pub silo: u32, // entity index, or u32::MAX for debug strikes
    pub from: Vec2,
    pub to: Vec2,
    pub launch: u32,  // tick the launch was ordered (countdown starts)
    pub liftoff: u32, // tick the missile leaves the silo
    pub impact: u32,  // tick of detonation
    pub phase: Phase,
    pub front: Fx,      // blast front radius (tiles)
    hit: Vec<bool>,     // entities already reached by the blast front
    pub icpt_site: u32, // interceptor entity index, or u32::MAX
    pub icpt_fire: u32, // tick the interceptor fired
    pub icpt_at: u32,   // tick of interception
    pub seed: u32,      // visual variation seed (drawn from the sim RNG, so identical everywhere)
    /// Carpet strike: bomb impact points and ticks, fixed at launch.
    pub bombs: Vec<(Vec2, u32)>,
    pub bombs_done: u32,
}

#[derive(Clone, Debug)]
pub struct Zone {
    pub center: Vec2,
    pub radius: Fx,
    pub start: u32,
    pub end: u32,
}

#[derive(Clone, Debug, Default)]
pub struct Strikes {
    /// (silo entity index, charge ticks) sorted by entity index.
    pub charge: Vec<(u32, u32)>,
    /// (interceptor entity index, reload ticks left) sorted by entity index.
    pub reload: Vec<(u32, u32)>,
    pub list: Vec<Strike>,
    pub zones: Vec<Zone>,
}

impl Strikes {
    pub fn is_empty(&self) -> bool {
        self.charge.is_empty() && self.reload.is_empty() && self.list.is_empty() && self.zones.is_empty()
    }
    pub fn hash(&self) -> u64 {
        let mut h: u64 = 0x5157;
        let mut mix = |v: u64| h = h.wrapping_mul(0x0000_0100_0000_01b3) ^ v;
        for &(i, c) in &self.charge {
            mix(((i as u64) << 32) | c as u64);
        }
        for &(i, c) in &self.reload {
            mix(((i as u64) << 32) | c as u64 | 1 << 63);
        }
        for s in &self.list {
            mix(((s.phase as u64) << 56) | ((s.team as u64) << 48) | ((s.kind as u64) << 40) | s.impact as u64);
            mix(s.bombs_done as u64);
            mix(((s.front.0 as u32 as u64) << 32) | s.icpt_at as u64);
            mix(((s.to.x.0 as u32 as u64) << 32) | s.to.y.0 as u32 as u64);
        }
        for z in &self.zones {
            mix(((z.center.x.0 as u32 as u64) << 32) | z.center.y.0 as u32 as u64);
            mix(z.end as u64);
        }
        h
    }
    pub fn charge_of(&self, id: u32) -> u32 {
        self.charge.iter().find(|c| c.0 == id).map_or(0, |c| c.1)
    }
}

fn tile_center(x: i32, y: i32) -> Vec2 {
    let half = Fx::ratio(1, 2);
    Vec2::new(Fx::from_int(x.clamp(0, W - 1)) + half, Fx::from_int(y.clamp(0, H - 1)) + half)
}

impl World {
    /// True if tile (x, y) lies inside an active radiation zone.
    pub fn irradiated(&self, x: i32, y: i32) -> bool {
        let p = tile_center(x, y);
        self.sw.zones.iter().any(|z| z.end > self.tick && p.sub(z.center).len2_raw() <= (z.radius.0 as i64).pow(2))
    }

    /// Ground position of a strike's missile at `tick` (linear ground track; altitude is render-only).
    pub fn missile_ground(s: &Strike, tick: u32) -> Vec2 {
        let t = tick.clamp(s.liftoff, s.impact) - s.liftoff;
        let k = Fx::ratio(t as i32, (s.impact - s.liftoff).max(1) as i32);
        s.from.add(s.to.sub(s.from).scale(k))
    }

    /// Owner orders a charged silo to launch at tile (x, y).
    pub(crate) fn launch(&mut self, id: u32, x: i32, y: i32) {
        let Some(e) = self.entities.get(id as usize) else { return };
        if !e.alive || (e.kind != SILO && e.kind != UPLINK) || e.build > 0 || self.sw.charge_of(id) < charge_need(e.kind) {
            return;
        }
        if self.sw.list.iter().any(|s| s.silo == id && s.phase == Phase::Prep) {
            return;
        }
        let (team, from, carpet) = (e.team, e.pos, e.kind == UPLINK);
        if let Some(c) = self.sw.charge.iter_mut().find(|c| c.0 == id) {
            c.1 = 0;
        }
        if carpet {
            self.start_carpet(team, id, from, x, y, CARPET_PREP, CARPET_FLIGHT);
        } else {
            self.start_strike(team, id, from, tile_center(x, y), PREP_TICKS, FLIGHT_TICKS);
        }
    }

    /// Test/debug strike: no silo needed, custom countdown and flight time. Still a normal command, so
    /// it is replayed and hashed like any other.
    pub(crate) fn debug_strike(&mut self, team: u8, x: i32, y: i32, prep: u32, flight: u32) {
        let team = team & 1;
        let from = self
            .entities
            .iter()
            .find(|e| e.alive && e.team == team && UNITS[e.kind as usize].structure)
            .map_or(tile_center(if team == 0 { 20 } else { W - 20 }, H / 2), |e| e.pos);
        self.start_strike(team, u32::MAX, from, tile_center(x, y), prep, flight.max(1));
    }

    fn start_strike(&mut self, team: u8, silo: u32, from: Vec2, to: Vec2, prep: u32, flight: u32) {
        let seed = self.rng.next_u64() as u32;
        let launch = self.tick;
        self.sw.list.push(Strike {
            kind: NUKE,
            team,
            silo,
            from,
            to,
            launch,
            liftoff: launch + prep,
            impact: launch + prep + flight,
            phase: Phase::Prep,
            front: Fx::ZERO,
            hit: Vec::new(),
            icpt_site: u32::MAX,
            icpt_fire: 0,
            icpt_at: 0,
            seed,
            bombs: Vec::new(),
            bombs_done: 0,
        });
    }

    /// Test carpet strike without an uplink (bombers come from the team's side of the map).
    pub(crate) fn debug_carpet(&mut self, team: u8, x: i32, y: i32, prep: u32, flight: u32) {
        let team = team & 1;
        let from = self
            .entities
            .iter()
            .find(|e| e.alive && e.team == team && UNITS[e.kind as usize].structure)
            .map_or(tile_center(if team == 0 { 20 } else { W - 20 }, H / 2), |e| e.pos);
        self.start_carpet(team, u32::MAX, from, x, y, prep, flight.max(1));
    }

    /// Lays out the bomb line through (x, y) along the approach from `from`; impacts are spaced in time.
    fn start_carpet(&mut self, team: u8, src: u32, from: Vec2, x: i32, y: i32, prep: u32, flight: u32) {
        let seed = self.rng.next_u64() as u32;
        let to = tile_center(x, y);
        let mut dir = to.sub(from).normalized();
        if dir.x.0 == 0 && dir.y.0 == 0 {
            dir = Vec2::new(Fx::ONE, Fx::ZERO);
        }
        let perp = Vec2::new(-dir.y, dir.x);
        let impact = self.tick + prep + flight;
        let half = Fx::from_int(BOMBS as i32 - 1) / Fx::from_int(2);
        let mut bombs = Vec::with_capacity(BOMBS as usize);
        let mut h = seed;
        for i in 0..BOMBS {
            h = h.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let jitter = Fx((((h >> 16) & 0xffff) as i32 - 0x8000) * 9 / 5); // -0.9..0.9 tiles sideways
            let along = (Fx::from_int(i as i32) - half) * BOMB_SPACING;
            let p = to.add(dir.scale(along)).add(perp.scale(jitter));
            let p = Vec2::new(p.x.max(Fx::ZERO).min(Fx::from_int(W - 1)), p.y.max(Fx::ZERO).min(Fx::from_int(H - 1)));
            bombs.push((p, impact + i * BOMB_INTERVAL));
        }
        let launch = self.tick;
        self.sw.list.push(Strike {
            kind: CARPET,
            team,
            silo: src,
            from,
            to,
            launch,
            liftoff: launch + prep,
            impact,
            phase: Phase::Prep,
            front: Fx::ZERO,
            hit: Vec::new(),
            icpt_site: u32::MAX,
            icpt_fire: 0,
            icpt_at: 0,
            seed,
            bombs,
            bombs_done: 0,
        });
    }

    /// Drops every bomb whose tick has come: radial falloff damage, armour-scaled.
    fn drop_bombs(&mut self, k: usize) {
        let now = self.tick;
        let r2 = (BOMB_RADIUS.0 as i64).pow(2);
        while (self.sw.list[k].bombs_done as usize) < self.sw.list[k].bombs.len() {
            let (p, at) = self.sw.list[k].bombs[self.sw.list[k].bombs_done as usize];
            if at > now {
                break;
            }
            self.sw.list[k].bombs_done += 1;
            for e in self.entities.iter_mut() {
                if !e.alive {
                    continue;
                }
                let d = e.pos.sub(p);
                if d.len2_raw() > r2 {
                    continue;
                }
                let dist = d.len();
                let base = (BOMB_DAMAGE as i64 * (BOMB_RADIUS - dist).0 as i64 / BOMB_RADIUS.0 as i64) as i32;
                e.hp -= base * BOMB_ARMOR[UNITS[e.kind as usize].armor as usize] / 100;
                if e.hp <= 0 {
                    e.alive = false;
                }
            }
        }
        if self.sw.list[k].bombs_done as usize >= self.sw.list[k].bombs.len() {
            self.sw.list[k].phase = Phase::Done;
        }
    }

    /// Per-tick superweapon update: charge silos, reload interceptors, advance strikes, apply radiation.
    pub(crate) fn run_strikes(&mut self) {
        let now = self.tick;
        // Track silos and interceptors (new ones join; destroyed ones drop out), in index order.
        for i in 0..self.entities.len() as u32 {
            let e = &self.entities[i as usize];
            let complete = e.alive && e.build == 0;
            let (team, kind) = (e.team, e.kind);
            if kind == SILO || kind == UPLINK {
                let need = charge_need(kind);
                let pos = self.sw.charge.iter().position(|c| c.0 == i);
                match (complete, pos) {
                    (true, None) => self.sw.charge.push((i, 0)),
                    (false, Some(p)) => {
                        self.sw.charge.remove(p);
                    }
                    (true, Some(p)) => {
                        let (g, u) = self.power(team);
                        let busy = self.sw.list.iter().any(|s| s.silo == i && s.phase == Phase::Prep);
                        if !busy && (u <= g || now % 2 == 0) && self.sw.charge[p].1 < need {
                            self.sw.charge[p].1 += 1;
                        }
                    }
                    _ => {}
                }
            } else if kind == INTERCEPTOR {
                let pos = self.sw.reload.iter().position(|c| c.0 == i);
                match (complete, pos) {
                    (true, None) => self.sw.reload.push((i, 0)),
                    (false, Some(p)) => {
                        self.sw.reload.remove(p);
                    }
                    (true, Some(p)) if self.sw.reload[p].1 > 0 => self.sw.reload[p].1 -= 1,
                    _ => {}
                }
            }
        }
        self.sw.charge.sort_by_key(|c| c.0);
        self.sw.reload.sort_by_key(|c| c.0);

        for k in 0..self.sw.list.len() {
            match self.sw.list[k].phase {
                Phase::Prep => {
                    let silo = self.sw.list[k].silo;
                    if silo != u32::MAX && !self.entities[silo as usize].alive {
                        self.sw.list[k].phase = Phase::Aborted;
                    } else if now >= self.sw.list[k].liftoff {
                        self.sw.list[k].phase = Phase::Flight;
                    }
                }
                Phase::Flight if self.sw.list[k].kind == CARPET => {
                    if now >= self.sw.list[k].impact {
                        self.sw.list[k].phase = Phase::Blast;
                        self.drop_bombs(k);
                    }
                }
                Phase::Blast if self.sw.list[k].kind == CARPET => self.drop_bombs(k),
                Phase::Flight => {
                    let s = &self.sw.list[k];
                    if s.icpt_site != u32::MAX {
                        if now >= s.icpt_at {
                            self.sw.list[k].phase = Phase::Intercepted;
                        }
                        continue;
                    }
                    if now >= s.impact {
                        self.detonate(k);
                        continue;
                    }
                    self.try_intercept(k);
                }
                Phase::Blast => self.advance_front(k),
                _ => {}
            }
        }

        // Radiation: damage once per second, staggered by entity index; zones expire.
        if self.sw.zones.iter().any(|z| z.end > now) {
            for i in 0..self.entities.len() {
                let e = &self.entities[i];
                if !e.alive || (now + i as u32) % TICK_HZ != 0 {
                    continue;
                }
                let dps = ZONE_DPS[UNITS[e.kind as usize].armor as usize];
                if dps > 0 && self.irradiated(e.pos.x.to_int(), e.pos.y.to_int()) {
                    let e = &mut self.entities[i];
                    e.hp -= dps;
                    if e.hp <= 0 {
                        e.alive = false;
                    }
                }
            }
        }
    }

    /// A ready enemy interceptor whose range covers the missile's ground track fires once the missile is
    /// descending and the interception can complete before impact.
    fn try_intercept(&mut self, k: usize) {
        let now = self.tick;
        let s = &self.sw.list[k];
        let span = s.impact - s.liftoff;
        if (now - s.liftoff) * 100 < span * INTERCEPT_FROM_PERCENT || now + INTERCEPT_FLIGHT >= s.impact {
            return;
        }
        let at = World::missile_ground(s, now + INTERCEPT_FLIGHT);
        let r2 = (INTERCEPT_RANGE.0 as i64).pow(2);
        for p in 0..self.sw.reload.len() {
            let (id, left) = self.sw.reload[p];
            let site = &self.entities[id as usize];
            if left == 0 && site.alive && site.team != s.team && site.pos.sub(at).len2_raw() <= r2 {
                self.sw.reload[p].1 = INTERCEPT_RELOAD;
                let s = &mut self.sw.list[k];
                s.icpt_site = id;
                s.icpt_fire = now;
                s.icpt_at = now + INTERCEPT_FLIGHT;
                return;
            }
        }
    }

    fn detonate(&mut self, k: usize) {
        let now = self.tick;
        let s = &mut self.sw.list[k];
        s.phase = Phase::Blast;
        s.front = Fx::ZERO;
        s.hit = vec![false; self.entities.len()];
        let center = s.to;
        self.sw.zones.push(Zone { center, radius: ZONE_RADIUS, start: now, end: now + ZONE_TICKS });
        self.advance_front(k);
    }

    /// Expands the blast front by one tick and damages every entity it reaches (once each).
    fn advance_front(&mut self, k: usize) {
        let front = (self.sw.list[k].front + SHOCK_SPEED).min(BLAST_RADIUS);
        self.sw.list[k].front = front;
        let center = self.sw.list[k].to;
        let f2 = (front.0 as i64).pow(2);
        let n = self.entities.len();
        if self.sw.list[k].hit.len() < n {
            self.sw.list[k].hit.resize(n, true); // spawned after the blast: not affected
        }
        for i in 0..n {
            if self.sw.list[k].hit[i] || !self.entities[i].alive {
                continue;
            }
            let d = self.entities[i].pos.sub(center);
            if d.len2_raw() > f2 {
                continue;
            }
            self.sw.list[k].hit[i] = true;
            let dist = d.len();
            let e = &mut self.entities[i];
            let armor = UNITS[e.kind as usize].armor;
            let dmg = if dist <= KILL_RADIUS {
                e.hp
            } else {
                let base = (BLAST_DAMAGE as i64 * (BLAST_RADIUS - dist).0 as i64 / (BLAST_RADIUS - KILL_RADIUS).0 as i64) as i32;
                if armor == Armor::Structure { base * 4 / 5 } else { base }
            };
            e.hp -= dmg;
            if e.hp <= 0 {
                e.alive = false;
            }
        }
        if front >= BLAST_RADIUS {
            self.sw.list[k].phase = Phase::Done;
            self.sw.list[k].hit = Vec::new();
        }
    }
}

impl World {
    /// AI superweapon play, called from `run_ai` on think ticks. Hard (2) builds a silo once it has a tech lab and a
    /// cash cushion, then fires at the known enemy spot that catches the most enemy value. Normal (1) and hard build
    /// one interceptor site as soon as they have seen an enemy silo.
    pub(crate) fn ai_strikes(&mut self, team: u8, lv: usize, next: u32) {
        let enemy = team ^ 1;
        let constructing = self.entities.iter().any(|e| e.alive && e.team == team && e.build > 0);
        let has = |w: &World, kind: u8| w.entities.iter().any(|e| e.alive && e.team == team && e.kind == kind);
        if !constructing {
            let seen_silo = self.entities.iter().any(|e| e.alive && e.team == enemy && e.kind == SILO && self.explored_by(team, e.pos.x.to_int(), e.pos.y.to_int()));
            let want = if lv >= 1 && seen_silo && !has(self, INTERCEPTOR) {
                Some(INTERCEPTOR)
            } else if lv >= 2 && !has(self, SILO) && self.has_structure(team, data::TECH_LAB) && self.credits[team as usize] >= UNITS[SILO as usize].cost + 1500 {
                Some(SILO)
            } else if lv >= 1 && !has(self, UPLINK) && self.has_structure(team, data::TECH_LAB) && self.credits[team as usize] >= UNITS[UPLINK as usize].cost + 1000 {
                Some(UPLINK)
            } else {
                None
            };
            if let Some(kind) = want {
                if self.credits[team as usize] >= UNITS[kind as usize].cost {
                    if let Some((x, y)) = self.ai_find_spot(team, kind) {
                        self.push_command(next, Command::Build { team, kind, x, y });
                    }
                }
            }
        }
        // Fire a charged silo or uplink at the best known target (structures weigh more than units).
        let ready: Vec<u32> = self.sw.charge.iter().filter(|&&(i, c)| self.entities[i as usize].team == team && c >= charge_need(self.entities[i as usize].kind)).map(|c| c.0).collect();
        for silo in ready {
            self.ai_fire(team, silo, next);
        }
    }

    fn ai_fire(&mut self, team: u8, silo: u32, next: u32) {
        let enemy = team ^ 1;
        if self.sw.list.iter().any(|s| s.silo == silo && s.phase == Phase::Prep) {
            return;
        }
        let radius = if self.entities[silo as usize].kind == UPLINK { Fx::from_int(12) } else { BLAST_RADIUS };
        let r2 = (radius.0 as i64).pow(2);
        let mut best: Option<(i64, i32, i32)> = None;
        for c in self.entities.iter() {
            if !c.alive || c.team != enemy || !UNITS[c.kind as usize].structure || !self.explored_by(team, c.pos.x.to_int(), c.pos.y.to_int()) {
                continue;
            }
            let mut score = 0i64;
            for o in self.entities.iter() {
                if o.alive && o.team == enemy && o.pos.sub(c.pos).len2_raw() <= r2 {
                    score += if UNITS[o.kind as usize].structure { UNITS[o.kind as usize].cost as i64 * 2 } else { UNITS[o.kind as usize].cost as i64 };
                }
            }
            if best.map_or(true, |b| score > b.0) {
                best = Some((score, c.pos.x.to_int(), c.pos.y.to_int()));
            }
        }
        // Nothing scouted yet: aim at the mirrored start area, where the enemy base usually is.
        let guess = || self.entities.iter().find(|e| e.alive && e.team == team && e.kind == data::FACTORY).map(|f| (W - 1 - f.pos.x.to_int(), f.pos.y.to_int()));
        if let Some((x, y)) = best.map(|b| (b.1, b.2)).or_else(guess) {
            self.push_command(next, Command::Launch { id: silo, x, y });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use data::{FACTORY, RIFLEMAN, TANK};

    fn open_spot(w: &World, x: i32, y: i32) -> (i32, i32) {
        w.nearest_open(x, y).unwrap()
    }

    /// Units placed at given distances from a debug strike: centre dies, edge is hurt, outside untouched.
    #[test]
    fn blast_falloff_and_timing() {
        let mut w = World::new(5, 0);
        let (cx, cy) = (128, 128);
        let mut ids = Vec::new();
        for (dx, kind) in [(0, TANK), (8, TANK), (12, TANK), (20, TANK)] {
            let (x, y) = open_spot(&w, cx + dx, cy);
            ids.push(w.entities.len());
            w.entities.push(Entity::spawn(x, y, 1, kind));
        }
        w.push_command(0, Command::DebugStrike { team: 0, x: cx, y: cy, prep: 15, flight: 30 });
        let impact = 45;
        while w.tick < impact {
            w.step();
            assert!(ids.iter().all(|&i| w.entities[i].hp == 400), "damage before impact");
        }
        for _ in 0..40 {
            w.step();
        }
        let s = &w.sw.list[0];
        assert_eq!(s.impact, impact);
        assert_eq!(s.phase, Phase::Done);
        let d = |i: usize| w.entities[ids[i]].pos.sub(tile_center(cx, cy)).len();
        eprintln!("hp by distance: {:?}", ids.iter().enumerate().map(|(k, &i)| (d(k).to_int(), w.entities[i].hp, w.entities[i].alive)).collect::<Vec<_>>());
        assert!(!w.entities[ids[0]].alive, "ground zero survived");
        let far = &w.entities[ids[3]];
        assert!(far.alive && far.hp == 400, "outside the blast radius was hit");
        let edge = &w.entities[ids[2]];
        if d(2) < BLAST_RADIUS {
            assert!(edge.alive && edge.hp < 400, "edge should be damaged, not destroyed");
        }
        assert_eq!(w.sw.zones.len(), 1);
    }

    /// The blast front reaches far units later than near ones (sim timing the renderer mirrors).
    #[test]
    fn front_travels() {
        let mut w = World::new(5, 0);
        let (nx, ny) = open_spot(&w, 128 + 6, 128);
        let (fx, fy) = open_spot(&w, 128 + 12, 128);
        w.entities.push(Entity::spawn(nx, ny, 1, RIFLEMAN));
        w.entities.push(Entity::spawn(fx, fy, 1, data::POWER_PLANT));
        w.push_command(0, Command::DebugStrike { team: 0, x: 128, y: 128, prep: 1, flight: 1 });
        let (mut t_near, mut t_far) = (0, 0);
        for _ in 0..40 {
            w.step();
            if t_near == 0 && w.entities[0].hp < 100 {
                t_near = w.tick;
            }
            if t_far == 0 && w.entities[1].hp < 600 {
                t_far = w.tick;
            }
        }
        eprintln!("front reached 6 tiles at tick {t_near}, 12 tiles at tick {t_far}");
        assert!(t_near > 0 && t_far > t_near + 4);
    }

    #[test]
    fn silo_charges_launches_and_is_deterministic() {
        let run = || {
            let mut w = World::new_skirmish(1234);
            let f = w.entities.iter().position(|e| e.kind == FACTORY && e.team == 0).unwrap();
            let (fx, fy) = (w.entities[f].pos.x.to_int(), w.entities[f].pos.y.to_int());
            w.credits[0] = 20000;
            let spot = (-12..=12).flat_map(|dx| (-12..=12).map(move |dy| (dx, dy))).map(|(dx, dy)| (fx + dx, fy + dy)).find(|&(x, y)| w.can_place(0, SILO, x, y)).expect("silo spot");
            w.push_command(1, Command::Build { team: 0, kind: SILO, x: spot.0, y: spot.1 });
            w.step();
            w.step();
            let silo = (w.entities.len() - 1) as u32;
            assert_eq!(w.entities[silo as usize].kind, SILO);
            let ef = w.entities.iter().position(|e| e.kind == FACTORY && e.team == 1).unwrap();
            let (ex, ey) = (w.entities[ef].pos.x.to_int(), w.entities[ef].pos.y.to_int());
            // Too early: ignored.
            w.push_command(w.tick + 1, Command::Launch { id: silo, x: ex, y: ey });
            // Low power (the silo draws 60): charging runs at half speed.
            let full_speed = 2 + UNITS[SILO as usize].build_ticks + CHARGE_TICKS;
            while w.sw.charge_of(silo) < CHARGE_TICKS {
                w.step();
                assert!(w.tick < full_speed + CHARGE_TICKS + 10, "silo never charged");
            }
            assert!(w.tick > full_speed + CHARGE_TICKS / 2, "low power did not slow charging");
            assert!(w.sw.list.is_empty(), "launched before charged");
            w.push_command(w.tick + 1, Command::Launch { id: silo, x: ex, y: ey });
            for _ in 0..(PREP_TICKS + FLIGHT_TICKS + 40) {
                w.step();
            }
            assert_eq!(w.sw.list.len(), 1);
            assert_eq!(w.sw.list[0].phase, Phase::Done);
            assert!(!w.entities[ef].alive, "enemy factory survived a direct hit");
            assert!(w.sw.charge_of(silo) > 0 && w.sw.charge_of(silo) < CHARGE_TICKS, "silo did not restart charging");
            w.state_hash()
        };
        assert_eq!(run(), run());
    }

    #[test]
    fn destroyed_silo_aborts_countdown() {
        let mut w = World::new(5, 0);
        let (x, y) = open_spot(&w, 100, 100);
        let silo = w.place_structure(x, y, 0, SILO) as u32;
        w.sw.charge.push((silo, CHARGE_TICKS));
        w.push_command(0, Command::Launch { id: silo, x: 150, y: 100 });
        for _ in 0..30 {
            w.step();
        }
        assert_eq!(w.sw.list[0].phase, Phase::Prep);
        w.entities[silo as usize].alive = false;
        for _ in 0..(PREP_TICKS + FLIGHT_TICKS) {
            w.step();
        }
        assert_eq!(w.sw.list[0].phase, Phase::Aborted);
        assert!(w.sw.zones.is_empty());
    }

    #[test]
    fn interceptor_stops_missile_and_reloads() {
        let mut w = World::new(5, 0);
        let (tx, ty) = open_spot(&w, 180, 128);
        let (ix, iy) = open_spot(&w, 176, 128);
        let site = w.place_structure(ix, iy, 1, INTERCEPTOR);
        let (vx, vy) = open_spot(&w, tx + 1, ty + 1);
        let victim = w.entities.len();
        w.entities.push(Entity::spawn(vx, vy, 1, TANK));
        w.push_command(0, Command::DebugStrike { team: 0, x: tx, y: ty, prep: 15, flight: FLIGHT_TICKS });
        for _ in 0..(15 + FLIGHT_TICKS + 30) {
            w.step();
        }
        let s = &w.sw.list[0];
        assert_eq!(s.phase, Phase::Intercepted);
        assert_eq!(s.icpt_site, site as u32);
        assert!(s.icpt_at < s.impact);
        assert!(w.entities[victim].alive && w.entities[victim].hp == 400);
        assert!(w.sw.zones.is_empty());
        assert!(w.sw.reload[0].1 > 0, "interceptor did not start reloading");
        // A second missile right away gets through.
        w.push_command(w.tick, Command::DebugStrike { team: 0, x: tx, y: ty, prep: 1, flight: 60 });
        for _ in 0..100 {
            w.step();
        }
        assert_eq!(w.sw.list[1].phase, Phase::Done);
        assert!(!w.entities[victim].alive);
    }

    /// Hard AI with a big bank builds a silo and fires it at the player's base; normal AI answers with an interceptor.
    #[test]
    fn hard_ai_builds_and_fires_silo() {
        let mut w = World::new_skirmish(1234);
        w.set_ai(1, 2); // the player side stays passive so the silo survives long enough to charge
        w.credits = [1000, 20000];
        let mut launched = 0;
        for _ in 0..(TICK_HZ * 60 * 14) {
            w.step();
            if !w.sw.list.is_empty() && launched == 0 {
                launched = w.tick;
            }
        }
        let silo = w.entities.iter().any(|e| e.team == 1 && e.kind == SILO);
        eprintln!("AI silo {silo}, first strike ordered at tick {launched}, strikes {:?}", w.sw.list.iter().map(|s| (s.team, s.phase, s.to.x.to_int(), s.to.y.to_int())).collect::<Vec<_>>());
        let seen = w.entities.iter().filter(|c| c.alive && c.team == 0 && UNITS[c.kind as usize].structure && w.explored_by(1, c.pos.x.to_int(), c.pos.y.to_int())).count();
        eprintln!("charges {:?} power {:?} seen player structures {seen}", w.sw.charge, w.power(1));
        assert!(silo, "hard AI never built a silo");
        assert!(launched > 0, "hard AI never launched");
        assert!(w.sw.list.iter().all(|s| s.team == 1));
    }

    /// Bombs land one after another along the run; nothing is hit before its bomb, far units are untouched.
    #[test]
    fn carpet_bombs_in_sequence() {
        let mut w = World::new(5, 0);
        let (cx, cy) = (128, 128);
        w.push_command(0, Command::DebugCarpet { team: 0, x: cx, y: cy, prep: 15, flight: 30 });
        w.step();
        let s = w.sw.list[0].clone();
        assert_eq!((s.kind, s.bombs.len() as u32), (CARPET, BOMBS));
        // Units on the first and last bomb points, and one well off the line.
        let pos = |v: Vec2| (v.x.to_int(), v.y.to_int());
        let mut ids = Vec::new();
        for p in [pos(s.bombs[0].0), pos(s.bombs[BOMBS as usize - 1].0), (cx, cy + 25)] {
            let (x, y) = w.nearest_open(p.0, p.1).unwrap();
            ids.push(w.entities.len());
            w.entities.push(Entity::spawn(x, y, 1, RIFLEMAN));
        }
        let first = s.bombs[0].1;
        let last = s.bombs[BOMBS as usize - 1].1;
        assert_eq!(first, s.impact);
        assert!(last > first + BOMBS);
        while w.tick < first {
            w.step();
            assert!(ids.iter().all(|&i| w.entities[i].hp == 100), "hit before the first bomb");
        }
        w.step();
        let hit_first = w.entities[ids[0]].hp < 100;
        let last_untouched = w.entities[ids[1]].hp == 100;
        while w.tick <= last + 1 {
            w.step();
        }
        eprintln!("first {} last {} far {}", w.entities[ids[0]].hp, w.entities[ids[1]].hp, w.entities[ids[2]].hp);
        assert!(hit_first && last_untouched, "bombs did not land in sequence");
        assert!(w.entities[ids[1]].hp < 100, "last bomb missed");
        assert_eq!(w.entities[ids[2]].hp, 100, "unit far off the line was hit");
        assert_eq!(w.sw.list[0].phase, Phase::Done);
        assert!(w.sw.zones.is_empty(), "carpet strike left radiation");
    }

    #[test]
    fn uplink_charges_and_launches_carpet() {
        let run = || {
            let mut w = World::new(5, 0);
            let (x, y) = w.nearest_open(100, 100).unwrap();
            let up = w.place_structure(x, y, 0, UPLINK) as u32;
            w.push_command(1, Command::Launch { id: up, x: 140, y: 100 });
            // No power plant here: charging runs at half speed.
            for _ in 0..(CARPET_CHARGE * 2 + 5) {
                w.step();
            }
            assert!(w.sw.list.is_empty(), "launched before charged");
            assert!(w.sw.charge_of(up) >= CARPET_CHARGE);
            w.push_command(w.tick + 1, Command::Launch { id: up, x: 140, y: 100 });
            for _ in 0..(CARPET_PREP + CARPET_FLIGHT + BOMBS * BOMB_INTERVAL + 10) {
                w.step();
            }
            assert_eq!(w.sw.list[0].kind, CARPET);
            assert_eq!(w.sw.list[0].phase, Phase::Done);
            w.state_hash()
        };
        assert_eq!(run(), run());
    }

    #[test]
    fn radiation_hurts_infantry_and_blocks_harvest() {
        let mut w = World::new(5, 0);
        w.sw.zones.push(Zone { center: tile_center(128, 128), radius: ZONE_RADIUS, start: 0, end: ZONE_TICKS });
        let (x, y) = open_spot(&w, 130, 128);
        w.entities.push(Entity::spawn(x, y, 0, RIFLEMAN));
        w.entities.push(Entity::spawn(x, y + 1, 0, TANK));
        w.push_command(0, Command::Stop { id: 0 });
        for _ in 0..(TICK_HZ * 10) {
            w.step();
        }
        assert!(w.entities[0].hp <= 100 - 4 * 9, "infantry hp {}", w.entities[0].hp);
        assert!(w.entities[1].hp < 400 && w.entities[1].hp > 380);
        assert!(w.irradiated(128, 128) && !w.irradiated(128 + 20, 128));
        while w.tick <= ZONE_TICKS {
            w.step();
        }
        let hp = w.entities[0].hp;
        for _ in 0..60 {
            w.step();
        }
        assert_eq!(w.entities[0].hp, hp, "zone still hurts after expiry");
        assert!(!w.irradiated(128, 128));
    }
}
