//! Economy: ore fields, harvesters, refineries, credits, production queues, skirmish setup.
use super::*;
use data::{CARGO_CAP, CREDITS_PER_ORE, FACTORY, HARVESTER, HARVEST_RATE, REFINERY};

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
                    if nx >= 0 && ny >= 0 && nx < W && ny < H && self.ore[self.grid.idx(nx, ny)] > 0 {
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
                if self.ore[cell] > 0 && cargo < CARGO_CAP {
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
        if self.queues[team as usize].len() < 8 {
            self.queues[team as usize].push((kind, 0));
        }
    }

    /// Advances each team's queue head; credits are spent progressively and production pauses when broke.
    pub(crate) fn run_production(&mut self) {
        for team in 0..2usize {
            let Some(&(kind, prog)) = self.queues[team].first() else { continue };
            let d = &UNITS[kind as usize];
            let Some(fac) = self.entities.iter().position(|e| e.alive && e.team == team as u8 && e.kind == FACTORY) else {
                continue;
            };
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
