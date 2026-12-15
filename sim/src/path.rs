//! Deterministic grid A*. Ties are broken by node index so results never depend on heap/hash order.
use std::collections::BinaryHeap;
use core::cmp::Reverse;

pub struct Grid {
    pub w: i32,
    pub h: i32,
    pub blocked: Vec<bool>,
}

impl Grid {
    pub fn new(w: i32, h: i32) -> Grid {
        Grid { w, h, blocked: vec![false; (w * h) as usize] }
    }
    pub fn idx(&self, x: i32, y: i32) -> usize {
        (y * self.w + x) as usize
    }
    fn open(&self, x: i32, y: i32) -> bool {
        x >= 0 && y >= 0 && x < self.w && y < self.h && !self.blocked[self.idx(x, y)]
    }

    /// 8-way A*; costs 10 (straight) and 14 (diagonal, no corner cutting). Returns cells start..=goal.
    pub fn find(&self, sx: i32, sy: i32, gx: i32, gy: i32) -> Option<Vec<(i32, i32)>> {
        if !self.open(sx, sy) || !self.open(gx, gy) {
            return None;
        }
        let n = (self.w * self.h) as usize;
        let mut g = vec![u32::MAX; n];
        let mut from = vec![u32::MAX; n];
        let mut heap = BinaryHeap::new();
        let h = |x: i32, y: i32| -> u32 {
            let dx = (x - gx).unsigned_abs();
            let dy = (y - gy).unsigned_abs();
            10 * (dx + dy) - 6 * dx.min(dy)
        };
        let s = self.idx(sx, sy);
        g[s] = 0;
        heap.push(Reverse((h(sx, sy), s as u32)));
        const DIRS: [(i32, i32); 8] = [(0, -1), (1, 0), (0, 1), (-1, 0), (1, -1), (1, 1), (-1, 1), (-1, -1)];
        while let Some(Reverse((_, cur))) = heap.pop() {
            let cx = cur as i32 % self.w;
            let cy = cur as i32 / self.w;
            if cx == gx && cy == gy {
                let mut path = vec![(gx, gy)];
                let mut c = cur;
                while from[c as usize] != u32::MAX {
                    c = from[c as usize];
                    path.push((c as i32 % self.w, c as i32 / self.w));
                }
                path.reverse();
                return Some(path);
            }
            for (dx, dy) in DIRS {
                let (nx, ny) = (cx + dx, cy + dy);
                if !self.open(nx, ny) {
                    continue;
                }
                let diag = dx != 0 && dy != 0;
                if diag && (!self.open(cx + dx, cy) || !self.open(cx, cy + dy)) {
                    continue;
                }
                let ni = self.idx(nx, ny);
                let ng = g[cur as usize] + if diag { 14 } else { 10 };
                if ng < g[ni] {
                    g[ni] = ng;
                    from[ni] = cur;
                    heap.push(Reverse((ng + h(nx, ny), ni as u32)));
                }
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn routes_around_wall() {
        let mut gr = Grid::new(32, 32);
        for y in 0..30 {
            let i = gr.idx(16, y);
            gr.blocked[i] = true;
        }
        let p = gr.find(2, 2, 30, 2).unwrap();
        assert!(p.iter().all(|&(x, y)| !gr.blocked[gr.idx(x, y)]));
        assert_eq!(*p.last().unwrap(), (30, 2));
        assert_eq!(p, gr.find(2, 2, 30, 2).unwrap());
    }
    #[test]
    fn unreachable() {
        let mut gr = Grid::new(8, 8);
        for y in 0..8 {
            let i = gr.idx(4, y);
            gr.blocked[i] = true;
        }
        assert!(gr.find(0, 0, 7, 7).is_none());
    }
    #[test]
    fn perf_256_many_paths() {
        let mut gr = Grid::new(256, 256);
        for i in 0..200 {
            let x = (i * 37) % 256;
            let y = (i * 91) % 256;
            if (x, y) != (1, 1) && (x, y) != (250, 250) {
                let k = gr.idx(x, y);
                gr.blocked[k] = true;
            }
        }
        let t = std::time::Instant::now();
        for _ in 0..100 {
            assert!(gr.find(1, 1, 250, 250).is_some());
        }
        let per = t.elapsed().as_micros() / 100;
        eprintln!("A* 256x256 corner-to-corner: {per} us");
        assert!(per < 20_000);
    }
}

/// Flow field: one Dijkstra pass from the goal gives every cell its distance, so any number of units
/// can follow it with an O(1) lookup each. Deterministic: BFS-style order with index tie-breaks.
pub struct FlowField {
    pub w: i32,
    pub h: i32,
    pub dist: Vec<u32>, // u32::MAX = unreachable
}

impl Grid {
    pub fn flow_field(&self, gx: i32, gy: i32) -> FlowField {
        let n = (self.w * self.h) as usize;
        let mut dist = vec![u32::MAX; n];
        let mut heap = BinaryHeap::new();
        if self.open(gx, gy) {
            let s = self.idx(gx, gy);
            dist[s] = 0;
            heap.push(Reverse((0u32, s as u32)));
        }
        const DIRS: [(i32, i32); 8] = [(0, -1), (1, 0), (0, 1), (-1, 0), (1, -1), (1, 1), (-1, 1), (-1, -1)];
        while let Some(Reverse((d, cur))) = heap.pop() {
            if d > dist[cur as usize] {
                continue;
            }
            let cx = cur as i32 % self.w;
            let cy = cur as i32 / self.w;
            for (dx, dy) in DIRS {
                let (nx, ny) = (cx + dx, cy + dy);
                if !self.open(nx, ny) {
                    continue;
                }
                let diag = dx != 0 && dy != 0;
                if diag && (!self.open(cx + dx, cy) || !self.open(cx, cy + dy)) {
                    continue;
                }
                let ni = self.idx(nx, ny);
                let nd = d + if diag { 14 } else { 10 };
                if nd < dist[ni] {
                    dist[ni] = nd;
                    heap.push(Reverse((nd, ni as u32)));
                }
            }
        }
        FlowField { w: self.w, h: self.h, dist }
    }
}

impl FlowField {
    /// Next cell to step to from (x,y): the neighbour with the lowest distance (first in DIRS order on ties).
    pub fn next(&self, grid: &Grid, x: i32, y: i32) -> Option<(i32, i32)> {
        let here = self.dist[(y * self.w + x) as usize];
        if here == u32::MAX || here == 0 {
            return None;
        }
        const DIRS: [(i32, i32); 8] = [(0, -1), (1, 0), (0, 1), (-1, 0), (1, -1), (1, 1), (-1, 1), (-1, -1)];
        let mut best = (here, x, y);
        for (dx, dy) in DIRS {
            let (nx, ny) = (x + dx, y + dy);
            if nx < 0 || ny < 0 || nx >= self.w || ny >= self.h || grid.blocked[(ny * self.w + nx) as usize] {
                continue;
            }
            if dx != 0 && dy != 0 && (grid.blocked[(y * self.w + nx) as usize] || grid.blocked[(ny * self.w + x) as usize]) {
                continue;
            }
            let d = self.dist[(ny * self.w + nx) as usize];
            if d < best.0 {
                best = (d, nx, ny);
            }
        }
        if best.0 < here { Some((best.1, best.2)) } else { None }
    }
}

#[cfg(test)]
mod flow_tests {
    use super::*;
    fn maze() -> Grid {
        let mut gr = Grid::new(256, 256);
        for i in 0..200 {
            let k = gr.idx((i * 37) % 255 + 1, (i * 91) % 255 + 1);
            gr.blocked[k] = true;
        }
        for y in 0..200 {
            let k = gr.idx(128, y);
            gr.blocked[k] = true;
        }
        let a = gr.idx(250, 250);
        let b = gr.idx(5, 5);
        gr.blocked[a] = false;
        gr.blocked[b] = false;
        gr
    }
    #[test]
    fn all_units_reach_goal() {
        let gr = maze();
        let ff = gr.flow_field(250, 250);
        let mut reached = 0;
        for i in 0..200 {
            let (mut x, mut y) = ((i * 13) % 100 + 2, (i * 7) % 100 + 2);
            if gr.blocked[gr.idx(x, y)] || ff.dist[gr.idx(x, y)] == u32::MAX {
                continue;
            }
            let mut steps = 0;
            while let Some((nx, ny)) = ff.next(&gr, x, y) {
                assert!(!gr.blocked[gr.idx(nx, ny)]);
                x = nx;
                y = ny;
                steps += 1;
                assert!(steps < 5000);
            }
            assert_eq!((x, y), (250, 250));
            reached += 1;
        }
        assert!(reached > 100);
    }
    #[test]
    fn flow_field_perf_and_determinism() {
        let gr = maze();
        let t = std::time::Instant::now();
        let a = gr.flow_field(250, 250);
        let us = t.elapsed().as_micros();
        eprintln!("flow field 256x256: {us} us");
        assert_eq!(a.dist, gr.flow_field(250, 250).dist);
        assert!(us < 20_000);
    }
}
