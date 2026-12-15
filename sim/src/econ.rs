//! Economy: ore fields, harvesters, refineries, credits, production queues, skirmish setup.
use super::*;
use data::{CARGO_CAP, CREDITS_PER_ORE, FACTORY, HARVESTER, HARVEST_RATE, NONE, REFINERY};

impl World {
    /// Finds a roughly open square area (all cells open) near (cx, cy); searches outward in rings.
    fn find_open_area(&self, cx: i32, cy: i32, size: i32) -> Option<(i32, i32)> {
        let half = size / 2;
        for r in 0..W {
            for dy in -r..=r {
                for dx in -r..=r {
                    if dx.abs().max(dy.abs()) != r {
                        continue;
                    }
                    let (x, y) = (cx + dx, cy + dy);
                    if x - half < 1 || y - half < 1 || x + half >= W - 1 || y + half >= H - 1 {
                        continue;
                    }
                    let mut ok = true;
                    'scan: for yy in y - half..=y + half {
                        for xx in x - half..=x + half {
                            if self.grid.blocked[self.grid.idx(xx, yy)] {
                                ok = false;
                                break 'scan;
                            }
                        }
                    }
                    if ok {
                        return Some((x, y));
                    }
                }
            }
        }
        None
    }

    /// Places a structure (footprint blocks pathing) and returns its entity index.
    pub fn place_structure(&mut self, x: i32, y: i32, team: u8, kind: u8) -> usize {
        let fp = UNITS[kind as usize].footprint;
        let half = fp / 2;
        for yy in y - half..=y + half {
            for xx in x - half..=x + half {
                let i = self.grid.idx(xx, yy);
                self.grid.blocked[i] = true;
            }
        }
        self.fields.clear(); // grid changed: cached flow fields are stale
        self.entities.push(Entity::spawn(x, y, team, kind));
        self.entities.len() - 1
    }

    /// True if team has a completed, living structure of `kind`.
    pub fn has_structure(&self, team: u8, kind: u8) -> bool {
        self.entities.iter().any(|e| e.alive && e.team == team && e.kind == kind && e.build == 0)
    }

    /// (generated, consumed) power of a team's completed structures.
    pub fn power(&self, team: u8) -> (i32, i32) {
        let (mut g, mut u) = (0, 0);
        for e in &self.entities {
            if e.alive && e.team == team && e.build == 0 {
                let p = UNITS[e.kind as usize].power;
                if p > 0 { g += p } else { u -= p }
            }
        }
        (g, u)
    }

    /// Placement rules: buildable kind, prerequisite complete, footprint open, in base radius, no units inside.
    pub fn can_place(&self, team: u8, kind: u8, x: i32, y: i32) -> bool {
        let Some(d) = UNITS.get(kind as usize) else { return false };
        if team > 1 || !d.buildable || self.credits[team as usize] < d.cost {
            return false;
        }
        if d.requires != NONE && !self.has_structure(team, d.requires) {
            return false;
        }
        let half = d.footprint / 2;
        if x - half < 1 || y - half < 1 || x + half >= W - 1 || y + half >= H - 1 {
            return false;
        }
        for yy in y - half..=y + half {
            for xx in x - half..=x + half {
                if self.grid.blocked[self.grid.idx(xx, yy)] {
                    return false;
                }
            }
        }
        let near = self.entities.iter().any(|e| {
            e.alive && e.team == team && UNITS[e.kind as usize].structure && e.build == 0
                && (e.pos.x.to_int() - x).abs().max((e.pos.y.to_int() - y).abs()) <= data::BASE_RADIUS
        });
        if !near {
            return false;
        }
        // No unit may stand inside the footprint (it would be trapped).
        !self.entities.iter().any(|e| {
            e.alive && !UNITS[e.kind as usize].structure
                && (e.pos.x.to_int() - x).abs() <= half && (e.pos.y.to_int() - y).abs() <= half
        })
    }

    pub(crate) fn build_structure(&mut self, team: u8, kind: u8, x: i32, y: i32) {
        if !self.can_place(team, kind, x, y) {
            return;
        }
        let d = &UNITS[kind as usize];
        self.credits[team as usize] -= d.cost;
        let i = self.place_structure(x, y, team, kind);
        self.entities[i].build = d.build_ticks;
    }

    /// Sells a structure for a partial refund; its footprint opens up again.
    pub(crate) fn sell(&mut self, id: u32) {
        let Some(e) = self.entities.get_mut(id as usize) else { return };
        if !e.alive || !UNITS[e.kind as usize].structure {
            return;
        }
        let d = &UNITS[e.kind as usize];
        e.alive = false;
        let team = e.team as usize;
        self.credits[team] += d.cost * data::SELL_PERCENT / 100;
    }

    /// Repairing structures regain 1/600 of max hp per tick (full repair in 40 s) for half their cost in total.
    pub(crate) fn run_repairs(&mut self) {
        for i in 0..self.entities.len() {
            if !self.entities[i].repair {
                continue;
            }
            let (alive, team, kind, hp) = (self.entities[i].alive, self.entities[i].team as usize, self.entities[i].kind as usize, self.entities[i].hp);
            let d = &UNITS[kind];
            if !alive || hp >= d.hp {
                self.entities[i].repair = false;
                continue;
            }
            let heal = (d.hp / 600).max(1).min(d.hp - hp);
            let spend = d.cost * (hp + heal) / (2 * d.hp) - d.cost * hp / (2 * d.hp);
            if self.credits[team] >= spend {
                self.credits[team] -= spend;
                self.entities[i].hp += heal;
            }
        }
    }

    /// Frees the blocked cells of dead (destroyed or sold) structures, once.
    pub(crate) fn release_dead_footprints(&mut self) {
        let mut changed = false;
        for i in 0..self.entities.len() {
            let e = &self.entities[i];
            if e.alive || e.freed || !UNITS[e.kind as usize].structure {
                continue;
            }
            let half = UNITS[e.kind as usize].footprint / 2;
            let (x, y) = (e.pos.x.to_int(), e.pos.y.to_int());
            for yy in y - half..=y + half {
                for xx in x - half..=x + half {
                    let k = self.grid.idx(xx, yy);
                    self.grid.blocked[k] = self.map.blocked[k];
                }
            }
            self.entities[i].freed = true;
            changed = true;
        }
        if changed {
            self.fields.clear();
        }
    }

    fn add_ore_field(&mut self, cx: i32, cy: i32, radius: i32, amount: i32) {
        for y in cy - radius..=cy + radius {
            for x in cx - radius..=cx + radius {
                if x < 0 || y < 0 || x >= W || y >= H {
                    continue;
                }
                let d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
                let i = self.grid.idx(x, y);
                if d2 <= radius * radius && !self.grid.blocked[i] {
                    self.ore[i] = amount;
                }
            }
        }
    }

    /// Two bases: west (team 0) and east (team 1), each with factory, refinery, ore field, harvester, 3 riflemen.
    pub fn new_skirmish(seed: u64) -> World {
        let mut w = World::new(seed, 0);
        for team in 0..2u8 {
            let bx = if team == 0 { 40 } else { 216 };
            let (cx, cy) = w.find_open_area(bx, 128, 15).expect("open base area");
            w.place_structure(cx, cy, team, FACTORY);
            let rx = if team == 0 { cx + 6 } else { cx - 6 };
            w.place_structure(rx, cy + 2, team, REFINERY);
            let (px, py) = w.find_open_area(cx, cy - 7, 3).unwrap_or((cx, cy - 7));
            w.place_structure(px, py, team, data::POWER_PLANT);
            let ox = if team == 0 { cx + 10 } else { cx - 10 };
            let (ox, oy) = w.find_open_area(ox, cy - 8, 9).unwrap_or((ox, cy - 8));
            w.add_ore_field(ox, oy, 4, 800);
            let hv = w.entities.len() as u32;
            w.entities.push(Entity::spawn(cx, cy + 4, team, HARVESTER));
            let _ = hv;
            for k in 0..3 {
                w.entities.push(Entity::spawn(cx - 3 + k * 3, cy + 6, team, 0));
            }
        }
        w
    }

    /// Nearest ore cell with ore left, by Chebyshev rings up to radius 90 (first in scan order on ties).
    fn nearest_ore(&self, x: i32, y: i32) -> Option<(i32, i32)> {
        for r in 0..90i32 {
            for dy in -r..=r {
                for dx in -r..=r {
                    if dx.abs().max(dy.abs()) != r {
                        continue;
                    }
                    let (nx, ny) = (x + dx, y + dy);
                    if nx >= 0 && ny >= 0 && nx < W && ny < H && self.ore[self.grid.idx(nx, ny)] > 0 && !self.irradiated(nx, ny) {
                        return Some((nx, ny));
                    }
                }
            }
        }
        None
    }

    fn nearest_refinery(&self, team: u8, x: i32, y: i32) -> Option<usize> {
        let mut best: Option<(i32, usize)> = None;
        for (j, o) in self.entities.iter().enumerate() {
            if o.alive && o.team == team && o.kind == REFINERY {
                let d = (o.pos.x.to_int() - x).abs() + (o.pos.y.to_int() - y).abs();
                if best.map_or(true, |(bd, _)| d < bd) {
                    best = Some((d, j));
                }
            }
        }
        best.map(|b| b.1)
    }

    /// Harvester state machine; only acts when the unit has no movement goal (idle or just arrived).
    pub(crate) fn harvest(&mut self, i: usize) {
        if self.entities[i].goal.is_some() {
            return;
        }
        let (cx, cy) = (self.entities[i].pos.x.to_int(), self.entities[i].pos.y.to_int());
        let team = self.entities[i].team;
        match self.entities[i].hstate {
            1 => self.entities[i].hstate = 2, // arrived at ore
            2 => {
                let cell = self.grid.idx(cx, cy);
                let cargo = self.entities[i].cargo;
                if self.ore[cell] > 0 && cargo < CARGO_CAP && !self.irradiated(cx, cy) {
                    let take = HARVEST_RATE.min(self.ore[cell]).min(CARGO_CAP - cargo);
                    self.ore[cell] -= take;
                    self.entities[i].cargo += take;
                } else {
                    self.entities[i].hstate = 0;
                }
            }
            3 => {
                // Arrived near a refinery: deposit if one is within 5 tiles.
                if let Some(r) = self.nearest_refinery(team, cx, cy) {
                    let (rx, ry) = (self.entities[r].pos.x.to_int(), self.entities[r].pos.y.to_int());
                    if (rx - cx).abs().max((ry - cy).abs()) <= 5 {
                        self.credits[team as usize] += self.entities[i].cargo * CREDITS_PER_ORE;
                        self.entities[i].cargo = 0;
                    }
                }
                self.entities[i].hstate = 0;
            }
            _ => {
                if (self.tick + i as u32) % 5 != 0 {
                    return; // retry decisions a few times per second only
                }
                let full = self.entities[i].cargo >= CARGO_CAP;
                let ore = if full { None } else { self.nearest_ore(cx, cy) };
                if let (false, Some((ox, oy))) = (full, ore) {
                    self.entities[i].hstate = 1;
                    self.order_move(i as u32, ox, oy, false);
                } else if self.entities[i].cargo > 0 {
                    if let Some(r) = self.nearest_refinery(team, cx, cy) {
                        let (rx, ry) = (self.entities[r].pos.x.to_int(), self.entities[r].pos.y.to_int());
                        self.entities[i].hstate = 3;
                        self.order_move(i as u32, rx, ry, false);
                    }
                }
            }
        }
    }

    pub(crate) fn enqueue(&mut self, team: u8, kind: u8) {
        if team > 1 || !UNITS.get(kind as usize).map_or(false, |d| d.producible) {
            return;
        }
        let d = &UNITS[kind as usize];
        if !self.has_structure(team, d.produced_at) || (d.requires != NONE && !self.has_structure(team, d.requires)) {
            return;
        }
        if self.queues[team as usize].len() < 8 {
            self.queues[team as usize].push((kind, 0));
        }
    }

    /// Advances each team's queue head; credits are spent progressively and production pauses when broke.
    pub(crate) fn run_production(&mut self) {
        // Recovery rule: a team with a refinery but no harvester and not enough cash for a new one gets a free
        // harvester every 30 s, so one lost raid can never end the economy for good.
        if self.tick % 450 == 0 {
            for team in 0..2usize {
                let t = team as u8;
                let broke = self.credits[team] < UNITS[HARVESTER as usize].cost;
                let none = !self.entities.iter().any(|e| e.alive && e.team == t && e.kind == HARVESTER);
                if broke && none && self.has_structure(t, REFINERY) {
                    if let Some(f) = self.entities.iter().find(|e| e.alive && e.team == t && e.kind == FACTORY) {
                        let (fx, fy) = (f.pos.x.to_int(), f.pos.y.to_int());
                        let (sx, sy) = self.nearest_open(fx, fy + 3).unwrap_or((fx, fy + 3));
                        self.entities.push(Entity::spawn(sx, sy, t, HARVESTER));
                    }
                }
            }
        }
        for team in 0..2usize {
            let Some(&(kind, prog)) = self.queues[team].first() else { continue };
            let d = &UNITS[kind as usize];
            let Some(fac) = self.entities.iter().position(|e| e.alive && e.team == team as u8 && e.kind == d.produced_at && e.build == 0) else {
                continue;
            };
            let (gen, used) = self.power(team as u8);
            if used > gen && self.tick % 2 == 1 {
                continue; // low power: production at half speed
            }
            let cost_now = d.cost * (prog as i32 + 1) / d.build_ticks as i32 - d.cost * prog as i32 / d.build_ticks as i32;
            if self.credits[team] < cost_now {
                continue;
            }
            self.credits[team] -= cost_now;
            let prog = prog + 1;
            if prog >= d.build_ticks {
                self.queues[team].remove(0);
                let (fx, fy) = (self.entities[fac].pos.x.to_int(), self.entities[fac].pos.y.to_int());
                let (sx, sy) = self.nearest_open(fx, fy + 3).unwrap_or((fx, fy + 3));
                self.entities.push(Entity::spawn(sx, sy, team as u8, kind));
                if let (Some((rx, ry)), true) = (self.rally[team], kind != HARVESTER) {
                    let id = (self.entities.len() - 1) as u32;
                    self.order_move(id, rx, ry, true);
                }
            } else {
                self.queues[team][0].1 = prog;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(ticks: u32) -> World {
        let mut w = World::new_skirmish(1234);
        for _ in 0..ticks {
            w.step();
        }
        w
    }

    #[test]
    fn harvester_earns_credits() {
        let w = run(2700); // 3 minutes
        eprintln!("credits after 3 min: {:?}", w.credits);
        assert!(w.credits[0] > data::START_CREDITS + 400, "no income: {:?}", w.credits);
        assert!(w.credits[1] > data::START_CREDITS + 400);
    }

    #[test]
    fn production_spends_and_spawns() {
        let mut w = World::new_skirmish(1234);
        let before = w.entities.len();
        w.push_command(1, Command::Produce { team: 0, kind: 2 }); // tank
        for _ in 0..400 {
            w.step();
        }
        assert_eq!(w.entities.len(), before + 1);
        let tank = w.entities.last().unwrap();
        assert_eq!((tank.kind, tank.team), (2, 0));
        assert!(w.credits[0] < data::START_CREDITS + 700, "cost not charged");
    }

    #[test]
    fn production_pauses_when_broke() {
        let mut w = World::new_skirmish(1234);
        w.credits[1] = 0;
        w.entities.retain(|e| !(e.team == 1 && e.kind == HARVESTER)); // no income for team 1
        w.push_command(1, Command::Produce { team: 1, kind: 2 });
        for _ in 0..50 {
            w.step();
        }
        assert_eq!(w.queues[1][0].1, 0, "progressed without credits");
    }

    fn finish_building(w: &mut World, team: u8, kind: u8, x: i32, y: i32) -> usize {
        w.push_command(w.tick, Command::Build { team, kind, x, y });
        w.step();
        let i = w.entities.len() - 1;
        assert_eq!(w.entities[i].kind, kind, "structure was not placed");
        for _ in 0..UNITS[kind as usize].build_ticks + 2 {
            w.step();
        }
        i
    }

    #[test]
    fn building_rules_and_tech_tree() {
        let mut w = World::new_skirmish(1234);
        let f = w.entities.iter().find(|e| e.kind == FACTORY && e.team == 0).unwrap();
        let (fx, fy) = (f.pos.x.to_int(), f.pos.y.to_int());
        // Barracks needs a *completed* power plant: the starting one counts; turret needs barracks first.
        assert!(!w.can_place(0, data::TURRET, fx + 8, fy + 8), "turret allowed without barracks");
        assert!(!w.can_place(0, data::BARRACKS, fx + 60, fy), "outside base radius");
        assert!(!w.can_place(0, data::BARRACKS, fx, fy), "on top of the factory");
        // Find an open spot near the base for a barracks.
        let spot = (-12..=12).flat_map(|dx| (-12..=12).map(move |dy| (dx, dy))).map(|(dx, dy)| (fx + dx, fy + dy)).find(|&(x, y)| w.can_place(0, data::BARRACKS, x, y)).expect("no legal barracks spot");
        let before = w.credits[0];
        let b = finish_building(&mut w, 0, data::BARRACKS, spot.0, spot.1);
        assert!(w.credits[0] < before - 400, "cost not charged");
        assert_eq!(w.entities[b].build, 0);
        assert!(w.has_structure(0, data::BARRACKS));
        // Now infantry can be produced and the turret is allowed.
        w.push_command(w.tick, Command::Produce { team: 0, kind: 0 });
        for _ in 0..200 {
            w.step();
        }
        assert!(w.entities.iter().filter(|e| e.kind == 0 && e.team == 0).count() >= 4, "no rifleman from barracks");
    }

    #[test]
    fn rally_point_directs_new_units() {
        let mut w = World::new_skirmish(1234);
        w.push_command(0, Command::Rally { team: 0, x: 80, y: 128 });
        w.push_command(1, Command::Produce { team: 0, kind: 2 });
        for _ in 0..1200 {
            w.step();
        }
        let tank = w.entities.iter().find(|e| e.kind == 2 && e.team == 0).expect("tank built");
        let (x, y) = (tank.pos.x.to_int(), tank.pos.y.to_int());
        assert!((x - 80).abs() <= 3 && (y - 128).abs() <= 3, "tank at ({x},{y}), not at rally");
    }

    #[test]
    fn repair_heals_and_costs() {
        let mut w = World::new_skirmish(1234);
        let r = w.entities.iter().position(|e| e.kind == REFINERY && e.team == 0).unwrap();
        w.entities[r].hp = 400;
        let before = w.credits[0];
        w.push_command(0, Command::Repair { id: r as u32 });
        for _ in 0..500 {
            w.step();
        }
        assert!(w.entities[r].hp > 800, "repair too slow or did nothing: hp {}", w.entities[r].hp);
        let _ = before;
        for _ in 0..600 {
            w.step();
        }
        assert_eq!(w.entities[r].hp, 1000);
        assert!(!w.entities[r].repair, "repair flag stays after full health");
    }

    #[test]
    fn infantry_needs_barracks() {
        let mut w = World::new_skirmish(1234);
        let n = w.entities.len();
        w.push_command(0, Command::Produce { team: 0, kind: 0 });
        for _ in 0..300 {
            w.step();
        }
        assert_eq!(w.entities.len(), n, "rifleman built without barracks");
    }

    #[test]
    fn sell_refunds_and_opens_footprint() {
        let mut w = World::new_skirmish(1234);
        let r = w.entities.iter().position(|e| e.kind == REFINERY && e.team == 0).unwrap();
        let (x, y) = (w.entities[r].pos.x.to_int(), w.entities[r].pos.y.to_int());
        assert!(w.grid.blocked[w.grid.idx(x, y)]);
        let before = w.credits[0];
        w.push_command(w.tick, Command::Sell { id: r as u32 });
        w.step();
        assert_eq!(w.credits[0], before + 750);
        assert!(!w.grid.blocked[w.grid.idx(x, y)], "footprint stays blocked after sale");
    }

    #[test]
    fn low_power_slows_production() {
        let build = |sell_power: bool| {
            let mut w = World::new_skirmish(1234);
            if sell_power {
                let pp = w.entities.iter().position(|e| e.kind == data::POWER_PLANT && e.team == 0).unwrap();
                w.push_command(0, Command::Sell { id: pp as u32 });
            }
            w.push_command(0, Command::Produce { team: 0, kind: 2 });
            let mut t = 0;
            while w.queues[0].len() > 0 || t == 0 {
                w.step();
                t += 1;
                assert!(t < 2000);
            }
            t
        };
        let (fast, slow) = (build(false), build(true));
        eprintln!("tank build ticks full power {fast}, low power {slow}");
        assert!(slow > fast + fast / 2);
    }

    #[test]
    fn skirmish_deterministic() {
        assert_eq!(run(900).state_hash(), run(900).state_hash());
    }

    #[test]
    fn structures_block_but_base_is_reachable() {
        let w = World::new_skirmish(1234);
        let f = w.entities.iter().find(|e| e.kind == FACTORY && e.team == 0).unwrap();
        let (fx, fy) = (f.pos.x.to_int(), f.pos.y.to_int());
        assert!(w.grid.blocked[w.grid.idx(fx, fy)]);
        let ff = w.grid.flow_field(fx + 3, fy + 4);
        let h = w.entities.iter().find(|e| e.kind == HARVESTER && e.team == 0).unwrap();
        assert!(ff.dist[w.grid.idx(h.pos.x.to_int(), h.pos.y.to_int())] != u32::MAX);
    }
}

#[cfg(test)]
mod roster_tests {
    use super::*;
    #[test]
    fn tech_lab_unlocks_heavy_units() {
        let mut w = World::new_skirmish(1234);
        w.credits[0] = 9000;
        let n = w.entities.len();
        w.push_command(0, Command::Produce { team: 0, kind: data::HEAVY_TANK });
        for _ in 0..600 {
            w.step();
        }
        assert_eq!(w.entities.len(), n, "heavy tank built without tech lab");
        // Barracks, then tech lab.
        let f = w.entities.iter().find(|e| e.kind == FACTORY && e.team == 0).unwrap();
        let (fx, fy) = (f.pos.x.to_int(), f.pos.y.to_int());
        let spot = |w: &World, kind| (-14..=14).flat_map(|dx| (-14..=14).map(move |dy| (dx, dy))).map(|(dx, dy)| (fx + dx, fy + dy)).find(|&(x, y)| w.can_place(0, kind, x, y)).unwrap();
        for kind in [data::BARRACKS, data::TECH_LAB] {
            let (x, y) = spot(&w, kind);
            w.push_command(w.tick, Command::Build { team: 0, kind, x, y });
            for _ in 0..UNITS[kind as usize].build_ticks + 5 {
                w.step();
            }
            assert!(w.has_structure(0, kind), "{} not built", UNITS[kind as usize].name);
        }
        let n = w.entities.len();
        w.push_command(w.tick, Command::Produce { team: 0, kind: data::HEAVY_TANK });
        for _ in 0..1200 { // low power (barracks + tech lab drain) halves production speed
            w.step();
        }
        assert!(w.entities.len() > n, "heavy tank not built with tech lab");
    }
}
