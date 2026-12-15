//! Deterministic skirmish AI. It runs inside the simulation, uses only world state and issues ordinary
//! commands scheduled for the next tick, exactly like a human player would. No cheating: no resource bonus.
use super::*;
use data::{BARRACKS, FACTORY, HARVESTER, POWER_PLANT, TECH_LAB, TURRET};

/// Difficulty: 0 easy, 1 normal, 2 hard.
const THINK_TICKS: [u32; 3] = [45, 30, 15];
const WAVE_SIZE: [usize; 3] = [14, 10, 8];
const MAX_TURRETS: [usize; 3] = [0, 2, 4];

/// Mobile units that can fight (everything except structures and harvesters).
fn is_army(kind: u8) -> bool {
    let d = &UNITS[kind as usize];
    !d.structure && d.damage > 0
}

impl World {
    pub fn set_ai(&mut self, team: u8, level: u8) {
        self.ai[team as usize & 1] = Some(level.min(2));
    }

    fn count(&self, team: u8, kind: u8) -> usize {
        self.entities.iter().filter(|e| e.alive && e.team == team && e.kind == kind).count()
    }

    /// First legal spot for `kind` near the factory, scanning rings on a 4-tile lattice so lanes stay open.
    pub(crate) fn ai_find_spot(&self, team: u8, kind: u8) -> Option<(i32, i32)> {
        let f = self.entities.iter().find(|e| e.alive && e.team == team && e.kind == FACTORY)?;
        let (fx, fy) = (f.pos.x.to_int(), f.pos.y.to_int());
        for r in 1..=4i32 {
            for dy in -r..=r {
                for dx in -r..=r {
                    if dx.abs().max(dy.abs()) != r {
                        continue;
                    }
                    let (x, y) = (fx + dx * 4, fy + dy * 4);
                    if self.can_place(team, kind, x, y) {
                        return Some((x, y));
                    }
                }
            }
        }
        None
    }

    pub(crate) fn run_ai(&mut self) {
        for team in 0..2u8 {
            let Some(level) = self.ai[team as usize] else { continue };
            let lv = level as usize;
            if (self.tick + team as u32 * 7) % THINK_TICKS[lv] != 0 {
                continue;
            }
            let next = self.tick + 1;
            let credits = self.credits[team as usize];
            let (gen, used) = self.power(team);
            let constructing = self.entities.iter().any(|e| e.alive && e.team == team && e.build > 0);

            // 1. Buildings: one at a time.
            if !constructing {
                let want = if used + 30 > gen && self.count(team, POWER_PLANT) < 4 {
                    Some(POWER_PLANT)
                } else if self.count(team, BARRACKS) == 0 {
                    Some(BARRACKS)
                } else if self.count(team, TURRET) < MAX_TURRETS[lv] {
                    Some(TURRET)
                } else if lv >= 1 && self.count(team, TECH_LAB) == 0 && credits >= 1500 {
                    Some(TECH_LAB)
                } else {
                    None
                };
                if let Some(kind) = want {
                    if credits >= UNITS[kind as usize].cost {
                        if let Some((x, y)) = self.ai_find_spot(team, kind) {
                            self.push_command(next, Command::Build { team, kind, x, y });
                        }
                    }
                }
            }

            // 2. Production: two harvesters first, then a rotating army mix.
            if self.queues[team as usize].len() < 2 {
                let kind = if self.count(team, HARVESTER) + self.queues[team as usize].iter().filter(|q| q.0 == HARVESTER).count() < 2 {
                    HARVESTER
                } else {
                    let tech = self.has_structure(team, TECH_LAB);
                    let seq: [u8; 7] = if tech { [0, 1, 2, data::ARTILLERY, data::HEAVY_TANK, 2, 1] } else { [0, 1, 2, 2, 1, 0, 2] };
                    let k = seq[(self.ai_cycle[team as usize] % 7) as usize];
                    self.ai_cycle[team as usize] += 1;
                    if k < 2 && !self.has_structure(team, BARRACKS) { 2 } else { k }
                };
                self.push_command(next, Command::Produce { team, kind });
            }

            // 3. Attack waves: when enough idle army units exist, send them all at the nearest enemy structure.
            let army: Vec<u32> = (0..self.entities.len() as u32)
                .filter(|&i| {
                    let e = &self.entities[i as usize];
                    e.alive && e.team == team && is_army(e.kind) && e.goal.is_none() && e.target.is_none()
                })
                .collect();
            if army.len() >= WAVE_SIZE[lv] {
                let me = self.entities[army[0] as usize].pos;
                let mut best: Option<(i64, usize)> = None;
                for (j, o) in self.entities.iter().enumerate() {
                    if o.alive && o.team != team && UNITS[o.kind as usize].structure && self.explored_by(team, o.pos.x.to_int(), o.pos.y.to_int()) {
                        let d = o.pos.sub(me).len2_raw();
                        if best.map_or(true, |(bd, _)| d < bd) {
                            best = Some((d, j));
                        }
                    }
                }
                // Only structures the AI has already seen are known; otherwise scout the mirrored start area.
                let target = match best {
                    Some((_, j)) => Some((self.entities[j].pos.x.to_int(), self.entities[j].pos.y.to_int())),
                    None => self.entities.iter().find(|e| e.alive && e.team == team && e.kind == FACTORY).map(|f| (W - 1 - f.pos.x.to_int(), f.pos.y.to_int())),
                };
                if let Some((tx, ty)) = target {
                    for id in army {
                        let (ox, oy) = ((id as i32 % 5) - 2, ((id as i32 / 5) % 5) - 2);
                        self.push_command(next, Command::AttackMove { id, x: tx + ox * 2, y: ty + oy * 2 });
                    }
                }
            }

            // 4. Superweapons (strike.rs): hard AI builds and fires a silo; normal and hard answer an enemy silo with an interceptor.
            self.ai_strikes(team, lv, next);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ai_builds_economy_and_attacks_deterministically() {
        let run = || {
            let mut w = World::new_skirmish(1234);
            w.set_ai(1, 1);
            for _ in 0..6000 {
                w.step();
            }
            w
        };
        let w = run();
        let n = |k| w.entities.iter().filter(|e| e.alive && e.team == 1 && e.kind == k).count();
        eprintln!("AI after 6 min: harvesters {}, barracks {}, turrets {}, army {}, credits {}", n(HARVESTER), n(BARRACKS), n(TURRET), n(0) + n(1) + n(2), w.credits[1]);
        assert!(n(BARRACKS) >= 1, "AI never built barracks");
        assert!(n(HARVESTER) >= 2);
        assert!(w.entities.iter().filter(|e| e.team == 1 && e.kind <= 2).count() > 6, "AI built no army");
        assert_eq!(w.state_hash(), run().state_hash());
    }

    #[test]
    fn ai_vs_ai_ends() {
        let mut w = World::new_skirmish(77);
        w.set_ai(0, 1);
        w.set_ai(1, 1);
        let mut winner = None;
        for _ in 0..30000 {
            w.step();
            let alive = |t: u8| w.entities.iter().any(|e| e.alive && e.team == t && e.kind == FACTORY);
            if !alive(0) || !alive(1) {
                winner = Some(if alive(0) { 0 } else { 1 });
                break;
            }
        }
        eprintln!("AI vs AI: winner {:?} at tick {}", winner, w.tick);
    }
}
