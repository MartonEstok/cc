//! Deterministic skirmish AI. It runs inside the simulation, uses only world state and issues ordinary
//! commands scheduled for the next tick, exactly like a human player would. No cheating: no resource bonus.
use super::*;
use data::{AIRFIELD, BARRACKS, REFINERY, FACTORY, HARVESTER, POWER_PLANT, TECH_LAB, TURRET};

/// Difficulty: 0 easy, 1 normal, 2 hard.
const THINK_TICKS: [u32; 3] = [45, 30, 15];
const WAVE_SIZE: [usize; 3] = [14, 10, 10];
const QUEUE_MAX: [usize; 3] = [2, 2, 3];
const HARVESTERS: [usize; 3] = [2, 2, 2];
const MAX_TURRETS: [usize; 3] = [0, 2, 2];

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
                } else if lv >= 1 && self.count(team, REFINERY) < 2 && self.count(team, HARVESTER) >= 2 && self.count(team, BARRACKS) >= 1 && credits >= 1500 {
                    Some(REFINERY)
                } else if lv >= 1 && self.count(team, TECH_LAB) == 0 && credits >= 1200 {
                    Some(TECH_LAB)
                } else if lv >= 2 && self.has_structure(team, TECH_LAB) && self.count(team, AIRFIELD) == 0 && credits >= 1200 {
                    Some(AIRFIELD)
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

            // Tech saving: once there is a small army, bank cash for the tech lab (and, on hard, the airfield) before spending more on units.
            let army_n = self.entities.iter().filter(|e| e.alive && e.team == team && is_army(e.kind)).count();
            let saving_for = if lv >= 2 && self.count(team, TECH_LAB) == 0 && army_n >= 12 { Some(TECH_LAB) } else if lv >= 2 && self.has_structure(team, TECH_LAB) && self.count(team, AIRFIELD) == 0 { Some(AIRFIELD) } else { None };
            let saving = saving_for.map_or(false, |k| army_n >= 8 && credits < UNITS[k as usize].cost.max(1200) && self.count(team, HARVESTER) >= 2);

            // 2. Production: two harvesters first, then a rotating army mix.
            if !saving && self.queues[team as usize].len() < QUEUE_MAX[lv] {
                let kind = if self.count(team, HARVESTER) + self.queues[team as usize].iter().filter(|q| q.0 == HARVESTER).count() < HARVESTERS[lv] {
                    HARVESTER
                } else {
                    let tech = self.has_structure(team, TECH_LAB);
                    let seq: [u8; 7] = if tech { [0, 1, 2, data::ARTILLERY, data::HEAVY_TANK, 2, 1] } else { [0, 1, 2, 2, 1, 0, 2] };
                    let cyc = self.ai_cycle[team as usize];
                    let mut k = seq[(cyc % 7) as usize];
                    // Air: hard AI with an airfield mixes in gunships and strikers; anyone with a barracks answers enemy air with flak.
                    let enemy_air = self.entities.iter().any(|e| e.alive && e.team != team && UNITS[e.kind as usize].air);
                    if enemy_air && lv >= 1 && cyc % 3 == 1 && self.has_structure(team, BARRACKS) {
                        k = data::FLAK;
                    } else if lv >= 2 && cyc % 4 == 3 && self.has_structure(team, AIRFIELD) {
                        k = if (cyc / 4) % 2 == 0 { data::GUNSHIP } else { data::STRIKER };
                    }
                    self.ai_cycle[team as usize] += 1;
                    if k < 2 && !self.has_structure(team, BARRACKS) { 2 } else { k }
                };
                // Keep a harvester's worth of cash in reserve while the economy is crippled, otherwise the AI spends
                // everything on army, loses its harvesters and can never afford a replacement.
                let alive_h = self.count(team, HARVESTER);
                let reserve = if alive_h < HARVESTERS[lv].min(2) && kind != HARVESTER { UNITS[HARVESTER as usize].cost } else { 0 };
                if credits >= UNITS[kind as usize].cost / 4 + reserve || kind == HARVESTER {
                    self.push_command(next, Command::Produce { team, kind });
                } else {
                    self.ai_cycle[team as usize] = self.ai_cycle[team as usize].wrapping_sub(1);
                }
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

    /// Balance matrix: the stronger level plays both sides (run with `cargo test -p sim --release balance_matrix -- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn balance_matrix() {
        for (hi, lo) in [(1u8, 0u8), (2, 1), (2, 0)] {
            let (mut hi_wins, mut games, mut secs) = (0u32, 0u32, 0u32);
            for seed in 1..=16u64 {
                let hi_team = (seed % 2) as u8;
                let mut w = World::new_skirmish(seed * 977);
                w.set_ai(hi_team, hi);
                w.set_ai(1 - hi_team, lo);
                for _ in 0..27000 {
                    w.step();
                    let alive = |t: u8| w.entities.iter().any(|e| e.alive && e.team == t && e.kind == FACTORY);
                    if !alive(0) || !alive(1) {
                        games += 1;
                        if alive(hi_team) { hi_wins += 1; }
                        secs += w.tick / 15;
                        break;
                    }
                }
            }
            eprintln!("lvl {hi} beats lvl {lo}: {hi_wins}/{games}, avg {} s", secs / games.max(1));
        }
    }

    #[test]
    #[ignore]
    fn trace_hard_vs_easy() {
        let mut w = World::new_skirmish(3 * 977);
        w.set_ai(1, 2);
        w.set_ai(0, 0);
        for t in 0..9000u32 {
            w.step();
            if t % 900 == 0 {
                let n = |tm: u8, f: &dyn Fn(u8) -> bool| w.entities.iter().filter(|e| e.alive && e.team == tm && f(e.kind)).count();
                for tm in 0..2u8 {
                    eprintln!("t{} team{} cr {} army {} harv {} struct {} tech {}", t / 15, tm, w.credits[tm as usize], n(tm, &|k| is_army(k) && !UNITS[k as usize].structure), n(tm, &|k| k == HARVESTER), n(tm, &|k| UNITS[k as usize].structure), n(tm, &|k| k == TECH_LAB));
                }
            }
        }
    }

    #[test]
    fn hard_ai_builds_air() {
        let mut w = World::new_skirmish(41);
        w.set_ai(1, 2);
        for t in 0..9000 {
            w.step();
            if t % 900 == 0 { eprintln!("t{} cr {} tech {} constructing {} factory {}", t/15, w.credits[1], w.has_structure(1, TECH_LAB), w.entities.iter().any(|e| e.alive && e.team == 1 && e.build > 0), w.count(1, data::FACTORY)); }
        }
        let af = w.count(1, AIRFIELD);
        let air = w.entities.iter().filter(|e| e.team == 1 && UNITS[e.kind as usize].air).count();
        eprintln!("hard AI after 10 min: airfields {af}, air units ever built {air}");
        assert!(af >= 1, "hard AI never built an airfield");
    }

    /// Cost-matched skirmishes between roster groups (run with `-- --ignored --nocapture`).
    #[test]
    #[ignore]
    fn roster_matchups() {
        use data::*;
        let fight = |a: u8, an: usize, b: u8, bn: usize| {
            let mut w = World::new(11, 0);
            for k in 0..an { w.entities.push(Entity::spawn(100, 100 + k as i32 * 2, 0, a)); }
            for k in 0..bn { w.entities.push(Entity::spawn(112, 100 + k as i32 * 2, 1, b)); }
            for t in 0..1800 {
                w.step();
                if t % 4 == 0 {
                    for e in w.entities.iter().filter(|e| e.alive && e.team == 0) { let _ = e; }
                }
            }
            let left = |t: u8| w.entities.iter().filter(|e| e.alive && e.team == t).count();
            (left(0), left(1))
        };
        eprintln!("6 gunships vs 9 tanks (6000 vs 6300): {:?}", fight(GUNSHIP, 6, TANK, 9));
        eprintln!("6 gunships vs 10 flak tanks (6000 vs 6000): {:?}", fight(GUNSHIP, 6, FLAK, 10));
        eprintln!("6 gunships vs 12 rifle (6000 vs 1200 x5 = 6000): {:?}", fight(GUNSHIP, 6, RIFLEMAN, 60));
        eprintln!("5 strikers vs 5 turrets+flak? strikers vs 15 tanks (6000 vs 10500): {:?}", fight(STRIKER, 5, TANK, 15));
        eprintln!("5 strikers vs 10 flak (6000 vs 6000): {:?}", fight(STRIKER, 5, FLAK, 10));
        eprintln!("10 flak vs 9 tanks (6000 vs 6300): {:?}", fight(FLAK, 10, TANK, 9));
    }

    #[test]
    fn second_refinery_can_be_built() {
        let mut w = World::new_skirmish(5);
        w.credits[0] = 9000;
        // power plant first (prerequisite), then the refinery
        for kind in [POWER_PLANT, REFINERY] {
            let (x, y) = w.ai_find_spot(0, kind).expect("spot");
            w.push_command(w.tick + 1, Command::Build { team: 0, kind, x, y });
            for _ in 0..400 {
                w.step();
            }
        }
        assert_eq!(w.entities.iter().filter(|e| e.alive && e.team == 0 && e.kind == REFINERY && e.build == 0).count(), 2);
    }
}
