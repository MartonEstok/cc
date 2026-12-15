//! Q16.16 fixed-point arithmetic. No floats are used anywhere in simulation code.
use core::ops::{Add, Div, Mul, Neg, Sub};

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug, Default)]
pub struct Fx(pub i32);

pub const FRAC_BITS: u32 = 16;

impl Fx {
    pub const ZERO: Fx = Fx(0);
    pub const ONE: Fx = Fx(1 << FRAC_BITS);

    pub const fn from_int(v: i32) -> Fx {
        Fx(v << FRAC_BITS)
    }
    /// Build from a ratio, e.g. `Fx::ratio(3, 2)` = 1.5.
    pub const fn ratio(n: i32, d: i32) -> Fx {
        Fx((((n as i64) << FRAC_BITS) / d as i64) as i32)
    }
    pub const fn to_int(self) -> i32 {
        self.0 >> FRAC_BITS
    }
    pub fn abs(self) -> Fx {
        Fx(self.0.wrapping_abs())
    }
    /// Integer square root of a non-negative value (bitwise, deterministic).
    pub fn sqrt(self) -> Fx {
        if self.0 <= 0 {
            return Fx::ZERO;
        }
        let mut n = (self.0 as u64) << FRAC_BITS;
        let mut res: u64 = 0;
        let mut bit: u64 = 1 << 46;
        while bit > n {
            bit >>= 2;
        }
        while bit != 0 {
            if n >= res + bit {
                n -= res + bit;
                res = (res >> 1) + bit;
            } else {
                res >>= 1;
            }
            bit >>= 2;
        }
        Fx(res as i32)
    }
}

impl Add for Fx {
    type Output = Fx;
    fn add(self, o: Fx) -> Fx {
        Fx(self.0.wrapping_add(o.0))
    }
}
impl Sub for Fx {
    type Output = Fx;
    fn sub(self, o: Fx) -> Fx {
        Fx(self.0.wrapping_sub(o.0))
    }
}
impl Neg for Fx {
    type Output = Fx;
    fn neg(self) -> Fx {
        Fx(self.0.wrapping_neg())
    }
}
impl Mul for Fx {
    type Output = Fx;
    fn mul(self, o: Fx) -> Fx {
        Fx((((self.0 as i64) * (o.0 as i64)) >> FRAC_BITS) as i32)
    }
}
impl Div for Fx {
    type Output = Fx;
    fn div(self, o: Fx) -> Fx {
        Fx((((self.0 as i64) << FRAC_BITS) / (o.0 as i64)) as i32)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Vec2 {
    pub x: Fx,
    pub y: Fx,
}

impl Vec2 {
    pub const fn new(x: Fx, y: Fx) -> Vec2 {
        Vec2 { x, y }
    }
    pub fn add(self, o: Vec2) -> Vec2 {
        Vec2::new(self.x + o.x, self.y + o.y)
    }
    pub fn sub(self, o: Vec2) -> Vec2 {
        Vec2::new(self.x - o.x, self.y - o.y)
    }
    pub fn scale(self, k: Fx) -> Vec2 {
        Vec2::new(self.x * k, self.y * k)
    }
    /// Squared length computed in i64 to avoid overflow, returned as raw Q32.32-ish i64.
    pub fn len2_raw(self) -> i64 {
        (self.x.0 as i64) * (self.x.0 as i64) + (self.y.0 as i64) * (self.y.0 as i64)
    }
    pub fn len(self) -> Fx {
        // len2_raw is Q32.32; shift to Q16.16 then sqrt.
        let q = (self.len2_raw() >> FRAC_BITS) as i32;
        Fx(q).sqrt()
    }
    pub fn normalized(self) -> Vec2 {
        let l = self.len();
        if l.0 == 0 {
            Vec2::default()
        } else {
            Vec2::new(self.x / l, self.y / l)
        }
    }
}
