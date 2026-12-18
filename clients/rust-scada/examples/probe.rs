//! Teste sem interface: conecta, lê alguns ciclos e imprime o estado do CLP.
//!   cargo run --example probe -- 127.0.0.1 5020 1
use std::time::Duration;

use quadrolab_scada::{Command, Config, Poller};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cfg = Config {
        host: args.first().cloned().unwrap_or_else(|| "127.0.0.1".into()),
        port: args.get(1).and_then(|p| p.parse().ok()).unwrap_or(5020),
        unit: args.get(2).and_then(|u| u.parse().ok()).unwrap_or(1),
        ..Config::default()
    };
    let poller = Poller::spawn(|| {});
    poller.send(Command::Connect(cfg));
    std::thread::sleep(Duration::from_millis(800));
    poller.send(Command::WriteMemory(1, true));
    std::thread::sleep(Duration::from_millis(600));
    let s = poller.snapshot.lock().unwrap().clone();
    let bits = |v: &[bool]| {
        v.iter()
            .map(|b| if *b { '1' } else { '0' })
            .collect::<String>()
    };
    println!("estado:   {:?}", s.state);
    println!("ciclos:   {}", s.cycles);
    println!("I0..:     {}", bits(&s.inputs));
    println!("Q0..:     {}", bits(&s.outputs));
    println!("M0..:     {}", bits(&s.memories));
    println!("AI:       {:?}", s.analogs);
    println!("escrita:  {:?}", s.last_write);
}
