//! SCADA de exemplo em Rust (egui) para o CLP do QuadroLab via Modbus TCP.
//!
//!   1. No QuadroLab: `npm run bridge`, Modbus → Conectar, ▶ Simular
//!      (ou, sem navegador: `npm run modbus -- run examples/clp-st-partida-alarme.project.json`)
//!   2. Aqui: `cargo run --release`  → Conectar em 127.0.0.1:5020, Unit ID 1
//!      ou já conectando: `cargo run --release -- 127.0.0.1 5020 1`
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")] // sem console no Windows (release)

use std::time::Instant;

use eframe::egui::{self, Color32, RichText, Sense, Stroke, Vec2};
use quadrolab_scada::{Command, Config, LinkState, Poller, Snapshot};

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([980.0, 640.0])
            .with_min_inner_size([640.0, 420.0])
            .with_title("QuadroLab SCADA"),
        ..Default::default()
    };
    eframe::run_native(
        "QuadroLab SCADA",
        options,
        Box::new(|cc| Ok(Box::new(ScadaApp::new(cc)))),
    )
}

#[derive(Clone, Copy, PartialEq)]
enum Area {
    I,
    Q,
    M,
}

impl Area {
    fn name(self) -> &'static str {
        match self {
            Area::I => "I",
            Area::Q => "Q",
            Area::M => "M",
        }
    }
}

/// Sinaleiro de painel: acende com um bit do CLP.
struct Lamp {
    label: String,
    area: Area,
    index: usize,
    color: Color32,
    /// Pisca quando aceso (alarme).
    blink: bool,
}

/// Faixa para a barra de cada analógica (o Modbus só entrega o valor).
struct Analog {
    label: String,
    unit: String,
    min: f32,
    max: f32,
}

struct ScadaApp {
    poller: Poller,
    cfg: Config,
    lamps: Vec<Lamp>,
    analogs: Vec<Analog>,
    started: Instant,
}

const GREEN: Color32 = Color32::from_rgb(34, 197, 94);
const RED: Color32 = Color32::from_rgb(239, 68, 68);
const AMBER: Color32 = Color32::from_rgb(245, 158, 11);
const OFF: Color32 = Color32::from_rgb(45, 55, 72);

impl ScadaApp {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        cc.egui_ctx.set_visuals(egui::Visuals::dark());
        let ctx = cc.egui_ctx.clone();
        // a thread Modbus pede repaint a cada ciclo de leitura
        let poller = Poller::spawn(move || ctx.request_repaint());
        // argumentos opcionais: host porta unit → conecta ao abrir
        let args: Vec<String> = std::env::args().skip(1).collect();
        let mut cfg = Config::default();
        if let Some(h) = args.first() {
            cfg.host = h.clone();
            if let Some(p) = args.get(1).and_then(|p| p.parse().ok()) {
                cfg.port = p;
            }
            if let Some(u) = args.get(2).and_then(|u| u.parse().ok()) {
                cfg.unit = u;
            }
            poller.send(Command::Connect(cfg.clone()));
        }
        Self {
            poller,
            cfg,
            // padrão: exemplo "clp-st-partida-alarme" do QuadroLab
            lamps: vec![
                Lamp {
                    label: "Parada liberada".into(),
                    area: Area::I,
                    index: 0,
                    color: GREEN,
                    blink: false,
                },
                Lamp {
                    label: "Em marcha".into(),
                    area: Area::Q,
                    index: 0,
                    color: GREEN,
                    blink: false,
                },
                Lamp {
                    label: "Alarme".into(),
                    area: Area::Q,
                    index: 1,
                    color: RED,
                    blink: true,
                },
                Lamp {
                    label: "Nível alto".into(),
                    area: Area::M,
                    index: 0,
                    color: AMBER,
                    blink: false,
                },
            ],
            analogs: vec![
                Analog {
                    label: "AI0".into(),
                    unit: "V".into(),
                    min: 0.0,
                    max: 10.0,
                },
                Analog {
                    label: "AI1".into(),
                    unit: "mA".into(),
                    min: 4.0,
                    max: 20.0,
                },
            ],
            started: Instant::now(),
        }
    }

    fn bit(s: &Snapshot, area: Area, i: usize) -> Option<bool> {
        let v = match area {
            Area::I => &s.inputs,
            Area::Q => &s.outputs,
            Area::M => &s.memories,
        };
        v.get(i).copied()
    }

    fn toolbar(&mut self, ui: &mut egui::Ui, snap: &Snapshot) {
        ui.horizontal_wrapped(|ui| {
            ui.heading(RichText::new("QuadroLab SCADA").strong());
            ui.separator();
            let editing = matches!(snap.state, LinkState::Disconnected);
            ui.add_enabled_ui(editing, |ui| {
                ui.label("Host");
                ui.add(egui::TextEdit::singleline(&mut self.cfg.host).desired_width(120.0));
                ui.label("Porta");
                ui.add(egui::DragValue::new(&mut self.cfg.port).range(1..=65535));
                ui.label("Unit ID");
                ui.add(egui::DragValue::new(&mut self.cfg.unit).range(0..=255));
                ui.label("Ciclo");
                ui.add(
                    egui::DragValue::new(&mut self.cfg.poll_ms)
                        .range(50..=5000)
                        .suffix(" ms"),
                );
            });
            if editing {
                if ui.button("▶ Conectar").clicked() {
                    self.poller.send(Command::Connect(self.cfg.clone()));
                }
            } else if ui.button("■ Desconectar").clicked() {
                self.poller.send(Command::Disconnect);
            }
            ui.separator();
            let (color, text) = match &snap.state {
                LinkState::Disconnected => (Color32::GRAY, "desconectado".to_string()),
                LinkState::Connecting => (AMBER, "conectando…".to_string()),
                LinkState::Online => (GREEN, format!("online · {} ciclos", snap.cycles)),
                LinkState::Fault(e) => (AMBER, e.clone()),
                LinkState::Error(e) => (RED, format!("{e} — tentando de novo")),
            };
            ui.colored_label(color, format!("● {text}"));
        });
    }

    fn lamps(&self, ui: &mut egui::Ui, snap: &Snapshot) {
        let blink_on = (self.started.elapsed().as_millis() / 500).is_multiple_of(2);
        ui.horizontal_wrapped(|ui| {
            for l in &self.lamps {
                let on = Self::bit(snap, l.area, l.index).unwrap_or(false);
                let lit = on && (!l.blink || blink_on);
                ui.vertical(|ui| {
                    ui.set_width(120.0);
                    let (rect, _) = ui.allocate_exact_size(Vec2::splat(64.0), Sense::hover());
                    let p = ui.painter();
                    let c = rect.center();
                    if lit {
                        p.circle_filled(c, 34.0, l.color.gamma_multiply(0.25)); // brilho
                    }
                    p.circle(
                        c,
                        26.0,
                        if lit { l.color } else { OFF },
                        Stroke::new(3.0, Color32::from_gray(20)),
                    );
                    ui.label(RichText::new(&l.label).strong());
                    ui.small(format!(
                        "%{}{} · {}",
                        l.area.name(),
                        l.index,
                        if on { "ligado" } else { "desligado" }
                    ));
                });
            }
        });
        if self
            .lamps
            .iter()
            .any(|l| l.blink && Self::bit(snap, l.area, l.index) == Some(true))
        {
            ui.ctx()
                .request_repaint_after(std::time::Duration::from_millis(250)); // mantém o pisca
        }
    }

    fn leds(ui: &mut egui::Ui, title: &str, prefix: &str, bits: &[bool], color: Color32) {
        ui.label(RichText::new(title).strong());
        if bits.is_empty() {
            ui.weak("—");
            return;
        }
        ui.horizontal_wrapped(|ui| {
            for (i, b) in bits.iter().enumerate() {
                let (rect, resp) = ui.allocate_exact_size(Vec2::new(46.0, 26.0), Sense::hover());
                let p = ui.painter();
                p.rect_filled(rect, 5.0, if *b { color } else { OFF });
                p.text(
                    rect.center(),
                    egui::Align2::CENTER_CENTER,
                    format!("{prefix}{i}"),
                    egui::FontId::monospace(12.0),
                    if *b {
                        Color32::BLACK
                    } else {
                        Color32::from_gray(170)
                    },
                );
                resp.on_hover_text(format!("%{prefix}{i} = {}", u8::from(*b)));
            }
        });
    }

    fn analogs(&self, ui: &mut egui::Ui, snap: &Snapshot) {
        ui.label(RichText::new("Analógicas").strong());
        if snap.analogs.is_empty() {
            ui.weak("—");
        }
        egui::Grid::new("ai")
            .num_columns(3)
            .spacing([12.0, 8.0])
            .show(ui, |ui| {
                for (i, v) in snap.analogs.iter().enumerate() {
                    let a = self.analogs.get(i);
                    let label = a
                        .map(|a| a.label.clone())
                        .unwrap_or_else(|| format!("AI{i}"));
                    let unit = a.map(|a| a.unit.as_str()).unwrap_or("");
                    ui.label(RichText::new(label).monospace());
                    if v.is_nan() {
                        // o CLP publica NaN quando o sinal é inválido (fio rompido, fora de 3,6–21 mA)
                        ui.colored_label(RED, "falha de sinal");
                        ui.label("");
                    } else {
                        ui.label(
                            RichText::new(format!("{v:7.2} {unit}"))
                                .monospace()
                                .size(18.0)
                                .color(Color32::from_rgb(125, 211, 252)),
                        );
                        let frac = a
                            .map(|a| ((v - a.min) / (a.max - a.min)).clamp(0.0, 1.0))
                            .unwrap_or(0.0);
                        ui.add(egui::ProgressBar::new(frac).desired_width(220.0));
                    }
                    ui.end_row();
                }
            });
    }

    fn commands(&self, ui: &mut egui::Ui, snap: &Snapshot) {
        ui.label(RichText::new("Comandos (memórias M)").strong());
        ui.small("O SCADA comanda o CLP escrevendo em M (coil 100+n); escrever em Q é recusado pelo CLP.");
        let online = snap.state == LinkState::Online;
        ui.horizontal_wrapped(|ui| {
            for (i, on) in snap.memories.iter().enumerate() {
                let text =
                    RichText::new(format!("M{i}  {}", if *on { "ON" } else { "off" })).monospace();
                let btn = egui::Button::new(text)
                    .fill(if *on { GREEN.gamma_multiply(0.6) } else { OFF })
                    .min_size(Vec2::new(78.0, 30.0));
                if ui
                    .add_enabled(online, btn)
                    .on_hover_text(format!("inverte %M{i} (coil {})", 100 + i))
                    .clicked()
                {
                    self.poller.send(Command::WriteMemory(i as u16, !on));
                }
            }
        });
        if let Some(w) = &snap.last_write {
            ui.small(format!("última escrita: {w}"));
        }
    }
}

impl eframe::App for ScadaApp {
    // eframe 0.38: a janela inteira é um `Ui`; painéis usam Panel::top / CentralPanel com show(ui, ...)
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let snap = self.poller.snapshot.lock().unwrap().clone();

        egui::Panel::top("toolbar").show(ui, |ui| {
            ui.add_space(4.0);
            self.toolbar(ui, &snap);
            ui.add_space(4.0);
        });

        egui::CentralPanel::default().show(ui, |ui| {
            egui::ScrollArea::vertical().show(ui, |ui| {
                ui.group(|ui| {
                    ui.set_width(ui.available_width());
                    ui.label(RichText::new("Sinaleiros").strong());
                    self.lamps(ui, &snap);
                });
                ui.add_space(8.0);
                ui.columns(2, |cols| {
                    cols[0].group(|ui| {
                        ui.set_width(ui.available_width());
                        Self::leds(ui, "Entradas digitais", "I", &snap.inputs, GREEN);
                        ui.add_space(8.0);
                        Self::leds(ui, "Saídas digitais", "Q", &snap.outputs, AMBER);
                    });
                    cols[1].group(|ui| {
                        ui.set_width(ui.available_width());
                        self.analogs(ui, &snap);
                    });
                });
                ui.add_space(8.0);
                ui.group(|ui| {
                    ui.set_width(ui.available_width());
                    self.commands(ui, &snap);
                });
            });
        });
    }
}
