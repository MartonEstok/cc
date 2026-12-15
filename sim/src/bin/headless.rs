//! Headless replay runner. Usage: headless <replay.txt> [--verify]
//! Format (text, one item per line): `seed N`, `entities N`, `ticks N`, `cmd TICK ID X Y` (X,Y raw Q16.16),
//! and, written by this tool, `hash TICK HEX` lines. With --verify the stored hashes must match.
//! Optional: `scenario skirmish` (two bases), `ai TEAM LEVEL`, `strike TICK TEAM X Y PREP FLIGHT` (debug nuke), `carpet ...` (same fields, carpet strike).
use sim::{replay::{Replay, Setup}, Command};
use std::{env, fs, process};

fn main() {
    let args: Vec<String> = env::args().collect();
    let path = args.get(1).expect("usage: headless <replay.txt> [--verify]");
    let verify = args.iter().any(|a| a == "--verify");
    let text = fs::read_to_string(path).expect("read replay");
    let (mut seed, mut ents, mut ticks) = (0u64, 0u32, 0u32);
    let mut cmds = Vec::new();
    let mut expected: Vec<(u32, u64)> = Vec::new();
    let mut setup = Setup::default();
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')) {
        let p: Vec<&str> = line.split_whitespace().collect();
        match p[0] {
            "seed" => seed = p[1].parse().unwrap(),
            "entities" => ents = p[1].parse().unwrap(),
            "ticks" => ticks = p[1].parse().unwrap(),
            "cmd" => cmds.push((p[1].parse().unwrap(), Command::Move { id: p[2].parse().unwrap(), x: p[3].parse().unwrap(), y: p[4].parse().unwrap() })),
            "scenario" => setup.skirmish = p[1] == "skirmish",
            "ai" => setup.ai.push((p[1].parse().unwrap(), p[2].parse().unwrap())),
            "strike" => cmds.push((p[1].parse().unwrap(), Command::DebugStrike { team: p[2].parse().unwrap(), x: p[3].parse().unwrap(), y: p[4].parse().unwrap(), prep: p[5].parse().unwrap(), flight: p[6].parse().unwrap() })),
            "carpet" => cmds.push((p[1].parse().unwrap(), Command::DebugCarpet { team: p[2].parse().unwrap(), x: p[3].parse().unwrap(), y: p[4].parse().unwrap(), prep: p[5].parse().unwrap(), flight: p[6].parse().unwrap() })),
            "hash" => expected.push((p[1].parse().unwrap(), u64::from_str_radix(p[2], 16).unwrap())),
            other => panic!("unknown line: {other}"),
        }
    }
    let r = Replay { seed, entities: ents, commands: cmds };
    let hashes = r.hashes_with(&setup, ticks, 15);
    if verify {
        if expected.len() != hashes.len() {
            eprintln!("FAIL: {} stored hashes, {} computed", expected.len(), hashes.len());
            process::exit(1);
        }
        for (i, h) in hashes.iter().enumerate() {
            if expected[i] != ((i as u32 + 1) * 15, *h) {
                eprintln!("FAIL: first mismatch at tick {}", (i as u32 + 1) * 15);
                process::exit(1);
            }
        }
        println!("OK: {} checkpoints match ({path})", hashes.len());
    } else {
        for (i, h) in hashes.iter().enumerate() {
            println!("hash {} {:016x}", (i as u32 + 1) * 15, h);
        }
    }
}
