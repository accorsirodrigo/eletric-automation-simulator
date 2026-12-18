//! Lado Modbus do SCADA de exemplo: uma thread com runtime tokio faz o polling do CLP
//! e publica um `Snapshot`; a interface só lê o snapshot e envia `Command`s.
//!
//! Mapa padrão do CLP do QuadroLab (docs/MODBUS.md), endereços base 0:
//! - I  → discrete inputs 0..
//! - Q  → coils 0.. (somente leitura; escrever devolve exceção 02)
//! - M  → coils 100.. (leitura/escrita: comandos do SCADA)
//! - AI → input registers 100.. em float32 (2 registradores, ordem ABCD)

pub mod poller;

pub use poller::{Command, Config, LinkState, Poller, Snapshot};
