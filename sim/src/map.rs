//! Deterministic integer terrain. The renderer reads this data; it never generates its own.
//! Heights are in 1/1000 tile units. Cells below 0 are water; steep cells are cliffs. Both are blocked.
pub const W: i32 = 256;
pub const H: i32 = 256;
pub const CLIFF: i32 = 1500; // max height difference to a 4-neighbour before a cell counts as a cliff

pub struct Map {
    pub height: Vec<i32>,
    pub blocked: Vec<bool>,
}

fn hash2(seed: u64, x: i32, y: i32) -> u32 {
    let mut h = seed ^ ((x as u64).wrapping_mul(0x9E37_79B1) << 32) ^ (y as u64).wrapping_mul(0x85EB_CA6B);
    h = (h ^ (h >> 33)).wrapping_mul(0xFF51_AFD7_ED55_8CCD);
    h = (h ^ (h >> 33)).wrapping_mul(0xC4CE_B9FE_1A85_EC53);
    ((h ^ (h >> 33)) >> 32) as u32
}

/// Value noise in 0..=1023 at lattice spacing `cell` using integer smoothstep.
fn vnoise(seed: u64, x: i32, y: i32, cell: i32) -> i32 {
    let (xi, yi) = (x.div_euclid(cell), y.div_euclid(cell));
    let fx = ((x.rem_euclid(cell)) * 1024) / cell;
    let fy = ((y.rem_euclid(cell)) * 1024) / cell;
    let sm = |t: i32| (t * t * (3 * 1024 - 2 * t)) >> 20; // 0..1024
    let (u, v) = (sm(fx), sm(fy));
    let g = |dx: i32, dy: i32| (hash2(seed, xi + dx, yi + dy) >> 22) as i32; // 0..1023
    let top = g(0, 0) + (((g(1, 0) - g(0, 0)) * u) >> 10);
    let bot = g(0, 1) + (((g(1, 1) - g(0, 1)) * u) >> 10);
    top + (((bot - top) * v) >> 10)
}

impl Map {
    pub fn generate(seed: u64) -> Map {
        let mut height = vec![0i32; (W * H) as usize];
        for y in 0..H {
            for x in 0..W {
                // octaves: cells 64,32,16,8,4 with weights 16,8,4,2,1 (sum 31)
                let mut acc = 0;
                let mut cell = 64;
                let mut wgt = 16;
                while wgt > 0 {
                    acc += vnoise(seed.wrapping_add(cell as u64), x, y, cell) * wgt;
                    cell /= 2;
                    wgt /= 2;
                }
                let n = acc / 31; // 0..1023
                // Emphasise highs: square, then scale to about -4000..24000.
                let sq = (n * n) >> 10; // 0..1023
                height[(y * W + x) as usize] = sq * 28 - 4000;
            }
        }
        let mut blocked = vec![false; (W * H) as usize];
        for y in 0..H {
            for x in 0..W {
                let i = (y * W + x) as usize;
                let hh = height[i];
                let mut b = hh < 0;
                for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                    let (nx, ny) = (x + dx, y + dy);
                    if nx >= 0 && ny >= 0 && nx < W && ny < H && (hh - height[(ny * W + nx) as usize]).abs() > CLIFF {
                        b = true;
                    }
                }
                blocked[i] = b;
            }
        }
        Map { height, blocked }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn deterministic_and_mixed() {
        let a = Map::generate(1234);
        let b = Map::generate(1234);
        assert_eq!(a.height, b.height);
        let open = a.blocked.iter().filter(|b| !**b).count() as f32 / (W * H) as f32;
        eprintln!("open fraction {open}");
        assert!(open > 0.5 && open < 0.97);
        assert_ne!(Map::generate(1).height, Map::generate(2).height);
    }
}
