use std::collections::VecDeque;
use std::net::{SocketAddr, ToSocketAddrs};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tokio::sync::mpsc;
use tokio_modbus::client::{tcp, Context};
use tokio_modbus::prelude::*;

/// Endereços base 0 do mapa padrão do CLP do QuadroLab.
pub const M_BASE: u16 = 100;
pub const AI_FLOAT_BASE: u16 = 100;

#[derive(Clone, Debug)]
pub struct Config {
    pub host: String,
    pub port: u16,
    pub unit: u8,
    pub poll_ms: u64,
    /// Quantidades lidas a cada ciclo (com módulos de expansão, aumente).
    pub inputs: u16,
    pub outputs: u16,
    pub memories: u16,
    pub analogs: u16,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            host: "127.0.0.1".into(),
            port: 5020,
            unit: 1,
            poll_ms: 200,
            inputs: 8,
            outputs: 8,
            memories: 8,
            analogs: 2,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum LinkState {
    Disconnected,
    Connecting,
    Online,
    /// Conexão TCP aberta, mas o equipamento responde com exceção (ex.: simulação parada).
    Fault(String),
    Error(String),
}

#[derive(Clone, Debug)]
pub struct Snapshot {
    pub state: LinkState,
    pub inputs: Vec<bool>,
    pub outputs: Vec<bool>,
    pub memories: Vec<bool>,
    /// Valor em unidade de engenharia (V / mA); NaN = sinal inválido.
    pub analogs: Vec<f32>,
    pub cycles: u64,
    pub last_ok: Option<Instant>,
    /// Última mensagem de escrita (sucesso ou exceção).
    pub last_write: Option<String>,
}

impl Default for Snapshot {
    fn default() -> Self {
        Self {
            state: LinkState::Disconnected,
            inputs: vec![],
            outputs: vec![],
            memories: vec![],
            analogs: vec![],
            cycles: 0,
            last_ok: None,
            last_write: None,
        }
    }
}

#[derive(Debug)]
pub enum Command {
    Connect(Config),
    Disconnect,
    /// Escreve uma memória M (coil 100 + n).
    WriteMemory(u16, bool),
}

/// Thread de comunicação. Drop do `Poller` encerra a thread.
pub struct Poller {
    pub snapshot: Arc<Mutex<Snapshot>>,
    tx: mpsc::UnboundedSender<Command>,
}

impl Poller {
    /// `on_update` é chamado a cada ciclo (a UI usa para pedir repaint).
    pub fn spawn(on_update: impl Fn() + Send + 'static) -> Self {
        let snapshot = Arc::new(Mutex::new(Snapshot::default()));
        let (tx, rx) = mpsc::unbounded_channel();
        let snap = snapshot.clone();
        std::thread::Builder::new()
            .name("modbus".into())
            .spawn(move || {
                let rt = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build()
                    .expect("runtime tokio");
                rt.block_on(run(rx, snap, on_update));
            })
            .expect("thread modbus");
        Self { snapshot, tx }
    }

    pub fn send(&self, cmd: Command) {
        let _ = self.tx.send(cmd);
    }
}

/// Texto em português para as exceções que o bridge do QuadroLab usa.
pub fn exception_text(code: ExceptionCode) -> String {
    let n = u8::from(code);
    let what = match n {
        0x01 => "função não suportada",
        0x02 => "endereço inválido ou somente leitura",
        0x03 => "valor inválido",
        0x04 => "falha no equipamento",
        0x0A => "Unit ID não existe",
        0x0B => "equipamento não responde (simulação parada ou sem alimentação?)",
        _ => "exceção Modbus",
    };
    format!("exceção 0x{n:02X}: {what}")
}

fn resolve(cfg: &Config) -> Result<SocketAddr, String> {
    (cfg.host.as_str(), cfg.port)
        .to_socket_addrs()
        .map_err(|e| format!("endereço {}:{} inválido: {e}", cfg.host, cfg.port))?
        .next()
        .ok_or_else(|| format!("endereço {}:{} não resolvido", cfg.host, cfg.port))
}

/// Junta dois registradores (ordem ABCD: word alta primeiro) num f32.
pub fn regs_to_f32(hi: u16, lo: u16) -> f32 {
    f32::from_bits(((hi as u32) << 16) | lo as u32)
}

enum CycleError {
    /// Conexão caiu: reconectar.
    Link(String),
    /// O equipamento respondeu com exceção: conexão continua.
    Exception(String),
}

type Read<T> = Result<Result<T, ExceptionCode>, tokio_modbus::Error>;

fn check<T>(r: Read<T>) -> Result<T, CycleError> {
    match r {
        Ok(Ok(v)) => Ok(v),
        Ok(Err(code)) => Err(CycleError::Exception(exception_text(code))),
        Err(e) => Err(CycleError::Link(format!("comunicação: {e}"))),
    }
}

async fn cycle(
    ctx: &mut Context,
    cfg: &Config,
) -> Result<(Vec<bool>, Vec<bool>, Vec<bool>, Vec<f32>), CycleError> {
    let take = |mut v: Vec<bool>, n: u16| {
        v.truncate(n as usize);
        v
    };
    let inputs = if cfg.inputs > 0 {
        take(
            check(ctx.read_discrete_inputs(0, cfg.inputs).await)?,
            cfg.inputs,
        )
    } else {
        vec![]
    };
    let outputs = if cfg.outputs > 0 {
        take(check(ctx.read_coils(0, cfg.outputs).await)?, cfg.outputs)
    } else {
        vec![]
    };
    let memories = if cfg.memories > 0 {
        take(
            check(ctx.read_coils(M_BASE, cfg.memories).await)?,
            cfg.memories,
        )
    } else {
        vec![]
    };
    let analogs = if cfg.analogs > 0 {
        let regs = check(
            ctx.read_input_registers(AI_FLOAT_BASE, cfg.analogs * 2)
                .await,
        )?;
        regs.chunks_exact(2)
            .map(|w| regs_to_f32(w[0], w[1]))
            .collect()
    } else {
        vec![]
    };
    Ok((inputs, outputs, memories, analogs))
}

async fn run(
    mut rx: mpsc::UnboundedReceiver<Command>,
    snap: Arc<Mutex<Snapshot>>,
    on_update: impl Fn(),
) {
    let set = |f: &dyn Fn(&mut Snapshot)| {
        f(&mut snap.lock().unwrap());
        on_update();
    };
    let mut pending: VecDeque<Command> = VecDeque::new();
    let mut cfg: Option<Config> = None;
    let mut ctx: Option<Context> = None;
    let mut next_retry = Instant::now();

    loop {
        while let Ok(cmd) = rx.try_recv() {
            pending.push_back(cmd);
        }
        while let Some(cmd) = pending.pop_front() {
            match cmd {
                Command::Connect(c) => {
                    if let Some(mut old) = ctx.take() {
                        let _ = old.disconnect().await;
                    }
                    cfg = Some(c);
                    next_retry = Instant::now();
                }
                Command::Disconnect => {
                    cfg = None;
                    if let Some(mut old) = ctx.take() {
                        let _ = old.disconnect().await;
                    }
                    set(&|s| *s = Snapshot::default());
                }
                Command::WriteMemory(n, v) => {
                    let msg = match ctx.as_mut() {
                        Some(c) => match c.write_single_coil(M_BASE + n, v).await {
                            Ok(Ok(())) => format!("M{n} := {}", u8::from(v)),
                            Ok(Err(code)) => format!("M{n}: {}", exception_text(code)),
                            Err(e) => format!("M{n}: comunicação: {e}"),
                        },
                        None => "sem conexão".into(),
                    };
                    set(&|s| s.last_write = Some(msg.clone()));
                }
            }
        }

        // desconectado: dorme até chegar um comando
        let Some(c) = cfg.clone() else {
            match rx.recv().await {
                Some(cmd) => {
                    pending.push_back(cmd);
                    continue;
                }
                None => return, // a interface fechou
            }
        };

        if ctx.is_none()
            && Instant::now() >= next_retry {
                set(&|s| s.state = LinkState::Connecting);
                match connect(&c).await {
                    Ok(x) => ctx = Some(x),
                    Err(e) => {
                        set(&|s| s.state = LinkState::Error(e.clone()));
                        next_retry = Instant::now() + Duration::from_secs(2); // reconexão automática
                    }
                }
            }

        let started = Instant::now();
        if let Some(conn) = ctx.as_mut() {
            let res = match tokio::time::timeout(Duration::from_secs(3), cycle(conn, &c)).await {
                Ok(r) => r,
                Err(_) => Err(CycleError::Link("tempo esgotado na leitura".into())),
            };
            match res {
                Ok((i, q, m, ai)) => set(&|s| {
                    s.state = LinkState::Online;
                    s.inputs = i.clone();
                    s.outputs = q.clone();
                    s.memories = m.clone();
                    s.analogs = ai.clone();
                    s.cycles += 1;
                    s.last_ok = Some(Instant::now());
                }),
                // o equipamento respondeu, mas recusou: mantém a conexão
                Err(CycleError::Exception(e)) => set(&|s| s.state = LinkState::Fault(e.clone())),
                // conexão perdida: reconecta em 2 s
                Err(CycleError::Link(e)) => {
                    ctx = None;
                    next_retry = Instant::now() + Duration::from_secs(2);
                    set(&|s| s.state = LinkState::Error(e.clone()));
                }
            }
        }

        // espera o próximo ciclo, mas acorda na hora se chegar um comando
        let wait = Duration::from_millis(c.poll_ms.max(50)).saturating_sub(started.elapsed());
        tokio::select! {
            _ = tokio::time::sleep(wait) => {}
            cmd = rx.recv() => match cmd {
                Some(cmd) => pending.push_back(cmd),
                None => return,
            },
        }
    }
}

async fn connect(c: &Config) -> Result<Context, String> {
    let addr = resolve(c)?;
    match tokio::time::timeout(
        Duration::from_secs(3),
        tcp::connect_slave(addr, Slave(c.unit)),
    )
    .await
    {
        Ok(Ok(ctx)) => Ok(ctx),
        Ok(Err(e)) => Err(format!("não conectou em {}:{}: {e}", c.host, c.port)),
        Err(_) => Err(format!(
            "tempo esgotado ao conectar em {}:{}",
            c.host, c.port
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn float32_abcd() {
        // 5.0 = 0x40A00000 → word alta primeiro
        assert_eq!(regs_to_f32(0x40A0, 0x0000), 5.0);
        assert_eq!(regs_to_f32(0x4148, 0x0000), 12.5);
        // NaN publicado pelo CLP para sinal inválido
        assert!(regs_to_f32(0x7FC0, 0x0000).is_nan());
    }

    #[test]
    fn excecoes_em_portugues() {
        assert!(exception_text(ExceptionCode::GatewayTargetDevice).contains("0x0B"));
        assert!(exception_text(ExceptionCode::IllegalDataAddress).contains("somente leitura"));
    }
}
