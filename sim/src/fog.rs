//! Fog of war: per team grid, 0 = unexplored, 1 = explored, 2 = visible now. Recomputed every few ticks.
use super::*;

const FOG_EVERY: u32 = 3;

impl World {
    pub(crate) fn update_fog(&mut self) {
        if self.tick % FOG_EVERY != 0 {
            return;
        }
        for team in 0..2usize {
            let fog = &mut self.fog[team];
            for c in fog.iter_mut() {
                if *c == 2 {
                    *c = 1;
                }
            }
        }
        for i in 0..self.entities.len() {
            let e = &self.entities[i];
            if !e.alive || e.build > 0 {
                continue;
            }
            let r = UNITS[e.kind as usize].vision.to_int();
            let (cx, cy) = (e.pos.x.to_int(), e.pos.y.to_int());
            let fog = &mut self.fog[e.team as usize & 1];
            for y in (cy - r).max(0)..=(cy + r).min(H - 1) {
                let dy = y - cy;
                for x in (cx - r).max(0)..=(cx + r).min(W - 1) {
                    let dx = x - cx;
                    if dx * dx + dy * dy <= r * r {
                        fog[(y * W + x) as usize] = 2;
                    }
                }
            }
        }
    }

    pub fn visible_to(&self, team: u8, x: i32, y: i32) -> bool {
        x >= 0 && y >= 0 && x < W && y < H && self.fog[team as usize & 1][(y * W + x) as usize] == 2
    }

    pub fn explored_by(&self, team: u8, x: i32, y: i32) -> bool {
        x >= 0 && y >= 0 && x < W && y < H && self.fog[team as usize & 1][(y * W + x) as usize] >= 1
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vision_follows_units_and_remembers() {
        let mut w = World::new(5, 0);
        w.entities.push(Entity::spawn(60, 60, 0, 0));
        w.step();
        assert!(w.visible_to(0, 60, 60) && w.visible_to(0, 66, 60));
        assert!(!w.visible_to(0, 100, 100) && !w.explored_by(0, 100, 100));
        assert!(!w.visible_to(1, 60, 60), "other team must not see it");
        w.entities[0].pos = Vec2::new(Fx::from_int(150), Fx::from_int(150));
        for _ in 0..4 {
            w.step();
        }
        assert!(!w.visible_to(0, 60, 60) && w.explored_by(0, 60, 60), "old area should be explored, not visible");
        assert!(w.visible_to(0, 150, 150));
    }
}
