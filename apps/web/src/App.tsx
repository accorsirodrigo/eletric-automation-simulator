import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  copyComponents,
  encodeDxf,
  generateSchematicDxf,
  generateSchematicSheetsSvg,
  moveComponents,
  pasteComponents,
  plcExpansionOf,
  plcRuntimeOf,
  removeFromProject,
  resolvePlcSystems,
  validateProject,
  type BoardClipboard,
  type McuBehavior,
  type McuFirmware,
  type PlcProgram,
  type Project,
  type RoutePoint,
  type TerminalRef,
  type WireRoute,
} from '@quadrolab/core';
import type { StateValue } from '@quadrolab/engine';
import { examples, manifestOf, registry } from './catalog';
import { layoutOf } from './geometry';
import { downloadDxf, downloadJson, downloadSvgSheets, parseProjectFile, printSvgSheets } from './io';
import { useSimulation } from './sim/useSimulation';
import { emptyProject, nextTag, uid, useProjectStore } from './store';
import type { ProjectRepository } from './persistence/repository';
import { applyUpdate, promptInstall, usePwa } from './pwa';
import { ProjectsDialog } from './components/ProjectsDialog';
import { Board } from './components/Board';
import { makeSelection, selectedComponents, selectedWires, type Selection } from './selection';
import { InfoDialog } from './components/InfoDialog';
import { Inspector } from './components/Inspector';
import { Library } from './components/Library';
import { PlcEditor } from './components/PlcEditor';
import { McuDialog } from './components/McuDialog';
import { ModbusPanel } from './components/ModbusPanel';
import { isShareHash, readShareHash, shareLink } from './share';
import { CHANNEL, plcDraftKey, type ChannelMsg } from './sync';

type Drawer = 'library' | 'inspector' | undefined;

/** Opções do esquema elétrico: data de hoje no carimbo. */
const schematicOptions = () => ({ date: new Date().toISOString().slice(0, 10) });

export function App({ repo, initial }: { repo: ProjectRepository; initial: { id?: string; project: Project } }) {
  const store = useProjectStore(repo, initial);
  const pwa = usePwa();
  const [projectsOpen, setProjectsOpen] = useState(false);
  const { project, update } = store;
  const sim = useSimulation();
  const [selection, setSelection] = useState<Selection>();
  const [info, setInfo] = useState<{ type: string; id?: string }>();
  const [programFor, setProgramFor] = useState<string>();
  const [mcuFor, setMcuFor] = useState<string>();
  /** Serial recebida de cada microcontrolador nesta simulação (monitor serial). */
  const [serialLogs, setSerialLogs] = useState<Record<string, string>>({});
  const [drawer, setDrawer] = useState<Drawer>();
  const [toast, setToast] = useState<{ text: string; kind: 'ok' | 'warn' | 'error' }>();
  const [fitSignal, setFitSignal] = useState(0);
  const [modbusOpen, setModbusOpen] = useState(false);
  // menu de componentes recolhido (desktop), guardado neste navegador
  const [libCollapsed, setLibCollapsed] = useState(() => {
    try {
      return localStorage.getItem('quadrolab:library:collapsed') === '1';
    } catch {
      return false;
    }
  });
  // desenho dos fios (curvo/ortogonal), preferência deste navegador; cada fio pode sobrescrever
  const [wireStyle, setWireStyle] = useState<WireRoute>(() => {
    try {
      return localStorage.getItem('quadrolab:wires:style') === 'ortho' ? 'ortho' : 'curve';
    } catch {
      return 'curve';
    }
  });
  const changeWireStyle = (v: WireRoute) => {
    setWireStyle(v);
    try {
      localStorage.setItem('quadrolab:wires:style', v);
    } catch {
      /* sem armazenamento */
    }
  };
  // área de transferência da bancada (em memória) e quantas vezes já foi colada (deslocamento)
  const [clipboard, setClipboard] = useState<BoardClipboard>();
  const pasteCount = useRef(0);
  const collapseLibrary = (v: boolean) => {
    setLibCollapsed(v);
    try {
      localStorage.setItem('quadrolab:library:collapsed', v ? '1' : '0');
    } catch {
      /* sem armazenamento */
    }
  };

  // janelas auxiliares (IHM e editor do CLP): projeto, memória ao vivo e programas aplicados
  const channel = useRef<BroadcastChannel>(undefined);
  const simRef = useRef(sim);
  simRef.current = sim;
  useEffect(() => {
    const ch = new BroadcastChannel(CHANNEL);
    channel.current = ch;
    ch.onmessage = (e: MessageEvent<ChannelMsg>) => {
      const m = e.data;
      if (m.t === 'hmi') {
        update((d) => { d.hmi = m.hmi; });
      } else if (m.t === 'hello-hmi' || m.t === 'hello-plc') {
        ch.postMessage({ t: 'project', project: projectRef.current, id: projectIdRef.current } satisfies ChannelMsg);
        const s = simRef.current;
        ch.postMessage({ t: 'plc-live', running: s.running, plc: s.frame?.plc ?? {} } satisfies ChannelMsg);
      } else if (m.t === 'plc-apply') {
        // programa aplicado no editor em janela própria
        const s = simRef.current;
        if (!projectRef.current.components.some((c) => c.id === m.tag)) return;
        update((d) => { d.components.find((c) => c.id === m.tag)!.program = m.program; });
        if (s.running) s.program(m.tag, m.program);
        notifyRef.current(s.running ? `Programa do ${m.tag} carregado no CLP (online).` : `Programa do ${m.tag} salvo.`);
        ch.postMessage({ t: 'plc-applied', tag: m.tag, nonce: m.nonce, online: s.running } satisfies ChannelMsg);
      }
    };
    return () => ch.close();
  }, [update]);
  // memória dos CLPs para os editores em janela própria (~5 Hz)
  const liveAt = useRef(0);
  useEffect(() => {
    const now = performance.now();
    if (sim.running && now - liveAt.current < 200) return;
    liveAt.current = now;
    channel.current?.postMessage({ t: 'plc-live', running: sim.running, plc: sim.frame?.plc ?? {} } satisfies ChannelMsg);
  }, [sim.frame, sim.running]);
  const projectRef = useRef(project);
  const projectIdRef = useRef(store.projectId);
  useEffect(() => {
    projectRef.current = project;
    projectIdRef.current = store.projectId;
    channel.current?.postMessage({ t: 'project', project, id: store.projectId } satisfies ChannelMsg);
  }, [project, store.projectId]);

  const openHmi = () => {
    const url = `${location.pathname}${location.search}#hmi`;
    const w = window.open(url, 'quadrolab-hmi', 'popup,width=1100,height=720');
    if (!w) notify('O navegador bloqueou a janela. Permita pop-ups ou abra manualmente o endereço com #hmi.', 'warn');
  };
  const fileInput = useRef<HTMLInputElement>(null);
  const running = sim.running;

  const notify = useCallback((text: string, kind: 'ok' | 'warn' | 'error' = 'ok') => {
    setToast({ text, kind });
  }, []);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  // editor do CLP numa janela própria (#plc=<tag>), levando o rascunho do modal
  const openPlcWindow = (tag: string, draft?: PlcProgram) => {
    try {
      if (draft) localStorage.setItem(plcDraftKey(tag), JSON.stringify(draft));
    } catch {
      /* sem armazenamento: abre com o programa salvo */
    }
    const url = `${location.pathname}${location.search}#plc=${encodeURIComponent(tag)}`;
    const w = window.open(url, `quadrolab-plc-${tag}`, 'popup,width=1280,height=860');
    if (!w) {
      notify('O navegador bloqueou a janela. Permita pop-ups para este site.', 'warn');
      return;
    }
    setProgramFor(undefined);
  };
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(undefined), toast.kind === 'error' ? 7000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  /** Estados exibidos: ao vivo na simulação; senão, padrão do manifesto + valores iniciais do projeto. */
  const designStates = useMemo(() => {
    const out: Record<string, Record<string, StateValue>> = {};
    for (const c of project.components) {
      const m = manifestOf(c.type);
      out[c.id] = { ...Object.fromEntries((m.states ?? []).map((s) => [s.id, s.default])), ...(c.states ?? {}) };
    }
    return out;
  }, [project.components]);
  const states = running && sim.frame ? sim.frame.states : designStates;
  const faultComponents = useMemo(() => new Set((sim.frame?.faults ?? []).flatMap((f) => f.components)), [sim.frame?.faults]);

  /* ------------------------------ ações ------------------------------ */

  // CPU + módulos de expansão (endereços globais), derivado do projeto
  const plcSystems = useMemo(() => resolvePlcSystems(project, registry), [project]);

  const addComponent = (type: string) => {
    const m = manifestOf(type);
    const L = layoutOf(m);
    const board = project.board ?? { widthMm: 1300, heightMm: 820 };
    const id = nextTag(project, m.prefix);
    // procura um espaço livre em grade
    let pos = { x: 40, y: 60 };
    search: for (let y = 60; y < board.heightMm - L.h; y += 40) {
      for (let x = 40; x < board.widthMm - L.w; x += 40) {
        const free = project.components.every((c) => {
          const o = layoutOf(manifestOf(c.type));
          const p = c.position ?? { x: 0, y: 0 };
          return x + L.w + 20 < p.x || p.x + o.w + 20 < x || y + L.h + 40 < p.y || p.y + o.h + 40 < y;
        });
        if (free) {
          pos = { x, y };
          break search;
        }
      }
    }
    // módulo de expansão: acopla na primeira CPU compatível com vaga, no próximo slot
    let attach: { expansionOf: string; slot: number } | undefined;
    if (plcExpansionOf(registry, type)) {
      for (const c of project.components) {
        const max = plcRuntimeOf(registry, c.type)?.expansion?.maxModules;
        if (!max) continue;
        const mods = plcSystems.systems.get(c.id)?.modules ?? [];
        if (mods.length >= max) continue;
        attach = { expansionOf: c.id, slot: Math.max(0, ...mods.map((x) => x.slot)) + 1 };
        break;
      }
    }
    update((d) => {
      d.components.push({ id, type, position: pos, ...(m.behaviors.some((b) => b.type === 'plc-runtime') ? { program: { language: 'st', source: '' } as PlcProgram } : {}), ...attach });
    });
    setSelection({ kind: 'component', id });
    setDrawer(undefined);
    notify(attach ? `${id} adicionado — ${m.name}, acoplado ao ${attach.expansionOf} (slot ${attach.slot})` : `${id} adicionado — ${m.name}`);
  };

  const connect = (a: TerminalRef, b: TerminalRef) => {
    const same = (x: TerminalRef, y: TerminalRef) => x.component === y.component && x.terminal === y.terminal;
    if (project.wires.some((w) => (same(w.from, a) && same(w.to, b)) || (same(w.from, b) && same(w.to, a)))) {
      notify('Esses bornes já estão ligados.', 'warn');
      return;
    }
    const id = uid();
    update((d) => {
      d.wires.push({ id, from: a, to: b, color: '#8295aa' });
    });
    setSelection({ kind: 'wire', id });
  };

  const control = (component: string, state: string, value: StateValue) => {
    if (running) return sim.set(component, state, value);
    const def = manifestOf(project.components.find((c) => c.id === component)!.type).states?.find((s) => s.id === state);
    if (!def?.control || def.control.kind === 'momentary') return;
    update((d) => {
      const c = d.components.find((x) => x.id === component)!;
      const next = { ...(c.states ?? {}), [state]: value };
      if (next[state] === def.default) delete next[state];
      c.states = Object.keys(next).length ? next : undefined;
    });
  };

  const rename = (from: string, to: string): string | undefined => {
    if (!/^[A-Za-z0-9_-]+$/.test(to)) return 'Use letras, números, _ ou -.';
    if (project.components.some((c) => c.id === to)) return `Já existe ${to}.`;
    update((d) => {
      d.components.find((c) => c.id === from)!.id = to;
      for (const w of d.wires) {
        if (w.from.component === from) w.from.component = to;
        if (w.to.component === from) w.to.component = to;
      }
      for (const b of d.modbus?.bindings ?? []) if (b.ref.startsWith(`${from}.`)) b.ref = `${to}.${b.ref.slice(from.length + 1)}`;
      for (const c of d.components) if (c.expansionOf === from) c.expansionOf = to;
      if (d.modbus?.plcUnits?.[from] !== undefined) {
        d.modbus.plcUnits[to] = d.modbus.plcUnits[from]!;
        delete d.modbus.plcUnits[from];
      }
    });
    setSelection({ kind: 'component', id: to });
    return undefined;
  };

  const removeSelection = useCallback(() => {
    if (running || !selection) return;
    const comps = selectedComponents(selection);
    const wires = selectedWires(selection);
    update((d) => removeFromProject(d, comps, wires));
    setSelection(undefined);
  }, [running, selection, update]);

  /** Cola componentes (com fios internos), dando novas tags e deslocando; seleciona o resultado. */
  const pasteClip = useCallback(
    (clip: BoardClipboard, step: number) => {
      if (running || !clip.components.length) return;
      const r = pasteComponents(project, clip, {
        prefixOf: (type) => (registry.has(type) ? manifestOf(type).prefix : undefined),
        newWireId: uid,
        offset: { dx: 20 * step, dy: 20 * step },
      });
      const board = project.board ?? { widthMm: 1300, heightMm: 820 };
      for (const c of r.components) {
        // mantém dentro da placa
        if (!c.position || !registry.has(c.type)) continue;
        const L = layoutOf(manifestOf(c.type));
        c.position = { x: Math.min(c.position.x, Math.max(0, board.widthMm - L.w)), y: Math.min(c.position.y, Math.max(0, board.heightMm - L.h)) };
      }
      const reattached: string[] = [];
      update((d) => {
        d.components.push(...r.components);
        d.wires.push(...r.wires);
        // módulo colado sem a CPU: acopla na mesma CPU se houver vaga, no próximo slot
        for (const [id, cpu] of r.detached) {
          const cpuInst = d.components.find((c) => c.id === cpu);
          const max = cpuInst ? plcRuntimeOf(registry, cpuInst.type)?.expansion?.maxModules : undefined;
          if (!max) continue;
          const mods = resolvePlcSystems(d, registry).systems.get(cpu)?.modules ?? [];
          if (mods.length >= max) continue;
          const mod = d.components.find((c) => c.id === id)!;
          mod.expansionOf = cpu;
          mod.slot = Math.max(0, ...mods.map((m) => m.slot)) + 1;
          reattached.push(`${id} → ${cpu} (slot ${mod.slot})`);
        }
      });
      setSelection(makeSelection(r.components.map((c) => c.id), r.wires.map((w) => w.id)));
      const n = r.components.length;
      notify(`${n} componente${n > 1 ? 's' : ''} colado${n > 1 ? 's' : ''}: ${r.components.map((c) => c.id).join(', ')}${reattached.length ? ` · acoplado: ${reattached.join(', ')}` : ''}`);
    },
    [running, project, update, notify],
  );

  const copySelection = useCallback(() => {
    const ids = selectedComponents(selection);
    if (!ids.length) return notify('Selecione componentes para copiar (fios vão junto quando ligam componentes copiados).', 'warn');
    const clip = copyComponents(project, ids);
    setClipboard(clip);
    pasteCount.current = 0;
    notify(`Copiado: ${ids.length} componente(s) e ${clip.wires.length} fio(s).`);
  }, [selection, project, notify]);

  const paste = useCallback(() => {
    if (!clipboard) return;
    pasteCount.current += 1;
    pasteClip(clipboard, pasteCount.current);
  }, [clipboard, pasteClip]);

  const duplicateSelection = useCallback(() => {
    const ids = selectedComponents(selection);
    if (!ids.length) return;
    pasteClip(copyComponents(project, ids), 1);
  }, [selection, project, pasteClip]);

  const toggleRun = () => {
    if (running) return sim.stop();
    const issues = validateProject(project, registry);
    if (issues.length) return notify(`Projeto inválido: ${issues[0]}`, 'error');
    setProgramFor(undefined);
    sim.start(project);
  };

  const applyFirmware = (id: string, firmware: McuFirmware | null) => {
    update((d) => {
      const c = d.components.find((x) => x.id === id)!;
      if (firmware) c.firmware = firmware;
      else delete c.firmware;
    });
    if (running) sim.firmware(id, firmware);
    notify(firmware ? `Firmware ${firmware.name} gravado no ${id}${running ? ' (reiniciado)' : ''}.` : `Firmware removido do ${id}.`);
  };

  /** "Programa" na face/inspetor: editor do CLP ou janela do microcontrolador, conforme o behavior. */
  const openProgram = (id: string) => {
    const c = project.components.find((x) => x.id === id);
    if (c && manifestOf(c.type).behaviors.some((b) => b.type === 'mcu')) setMcuFor(id);
    else setProgramFor(id);
  };

  const applyProgram = (id: string, program: PlcProgram) => {
    update((d) => { d.components.find((c) => c.id === id)!.program = program; });
    if (running) sim.program(id, program);
    notify(running ? 'Programa carregado no CLP (online).' : 'Programa salvo.');
    setProgramFor(undefined);
  };

  /** Troca o projeto aberto. `id` = projeto salvo; sem id, entra na lista ao ser alterado (ou já, com `persist`). */
  const openProject = (p: Project, msg?: string, opts?: { id?: string; persist?: boolean }) => {
    if (running) sim.stop();
    store.load(opts?.id, p, opts);
    setSelection(undefined);
    setFitSignal((x) => x + 1);
    if (msg) notify(msg);
  };

  const copyShareLink = async () => {
    try {
      const link = await shareLink(`${location.origin}${location.pathname}`, project);
      try {
        await navigator.clipboard.writeText(link);
        notify(link.length > 8000 ? `Link copiado (${Math.ceil(link.length / 1000)} mil caracteres; alguns apps de mensagem cortam links longos).` : 'Link copiado. Ele guarda o projeto como está agora.');
      } catch {
        window.prompt('Copie o link do projeto:', link);
      }
    } catch (e) {
      notify(`Não foi possível gerar o link: ${(e as Error).message}`, 'error');
    }
  };

  /** Abre o projeto do link (#p=...). Reaproveita um projeto salvo idêntico para não duplicar. */
  const openFromLink = async () => {
    const hash = location.hash;
    if (!isShareHash(hash)) return;
    // limpa já: recarregar a página não reabre o link por cima das alterações
    history.replaceState(null, '', `${location.pathname}${location.search}`);
    try {
      const r = parseProjectFile(await readShareHash(hash));
      if (!r.project) return notify(`Link inválido: ${r.errors[0]}`, 'error');
      const json = JSON.stringify(r.project);
      let id: string | undefined;
      for (const s of await repo.list()) {
        if (s.name !== r.project.name) continue;
        if (JSON.stringify(await repo.load(s.id)) === json) {
          id = s.id;
          break;
        }
      }
      openRef.current(r.project, `Projeto "${r.project.name}" aberto pelo link.`, id ? { id } : { persist: true });
    } catch (e) {
      notify((e as Error).message, 'error');
    }
  };
  const openRef = useRef(openProject);
  openRef.current = openProject;
  const linkRef = useRef(openFromLink);
  linkRef.current = openFromLink;
  useEffect(() => {
    const onHash = () => void linkRef.current();
    onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const r = parseProjectFile(await f.text());
    if (!r.project) return notify(r.errors.join(' · '), 'error');
    openProject(r.project, [`"${r.project.name}" aberto e salvo na lista de projetos.`, ...r.warnings].join(' '), { persist: true });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]');
      if (typing) return;
      const mod = e.ctrlKey || e.metaKey;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
        e.preventDefault();
        removeSelection();
      } else if (e.key === 'Escape' && selection) {
        setSelection(undefined);
      } else if (mod && e.key.toLowerCase() === 'c' && !running) {
        if (!window.getSelection()?.toString()) {
          e.preventDefault();
          copySelection();
        }
      } else if (mod && e.key.toLowerCase() === 'v' && !running && clipboard) {
        e.preventDefault();
        paste();
      } else if (mod && e.key.toLowerCase() === 'd' && !running) {
        e.preventDefault();
        duplicateSelection();
      } else if (mod && e.key.toLowerCase() === 'a' && !running) {
        e.preventDefault();
        setSelection(makeSelection(project.components.map((c) => c.id), project.wires.map((w) => w.id)));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !running) {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !running) {
        e.preventDefault();
        store.redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection, removeSelection, running, store, copySelection, paste, duplicateSelection, clipboard, project]);

  useEffect(() => {
    if (sim.error) notify(sim.error, 'error');
  }, [sim.error, notify]);

  // monitor serial: acumula o texto novo de cada frame (limite por microcontrolador)
  useEffect(() => {
    const serial = sim.frame?.serial;
    if (!serial || !Object.keys(serial).length) return;
    setSerialLogs((prev) => {
      const next = { ...prev };
      for (const [id, text] of Object.entries(serial)) next[id] = ((next[id] ?? '') + text).slice(-32 * 1024);
      return next;
    });
  }, [sim.frame]);
  useEffect(() => {
    if (running) setSerialLogs({});
  }, [running]);

  // CLPs do projeto: no celular a face do CLP (com o botão Programa) costuma ficar fora da tela
  const plcIds = [...plcSystems.systems.keys()];
  const programComponent = programFor ? project.components.find((c) => c.id === programFor) : undefined;
  const programBehavior = programComponent ? plcSystems.systems.get(programComponent.id)?.behavior : undefined;
  const faults = sim.frame?.faults ?? [];
  const mcuComponent = mcuFor ? project.components.find((c) => c.id === mcuFor) : undefined;
  const mcuBehavior = mcuComponent ? manifestOf(mcuComponent.type).behaviors.find((b): b is McuBehavior => b.type === 'mcu') : undefined;

  return (
    <div className={`app ${drawer ? `drawer-${drawer}` : ''} ${libCollapsed ? 'lib-collapsed' : ''}`}>
      <header className="toolbar">
        <div className="brand">
          <span className="logo">▣</span>
          <span>QuadroLab</span>
        </div>
        <input
          className="project-name"
          value={project.name}
          disabled={running}
          onChange={(e) => update((d) => { d.name = e.target.value; })}
          aria-label="Nome do projeto"
        />
        <div className="tool-group">
          <select
            className="examples"
            value=""
            disabled={running}
            onChange={(e) => {
              const ex = examples.find((x) => x.file === e.target.value);
              if (ex) openProject(ex.project, `Exemplo "${ex.project.name}" aberto.`);
            }}
          >
            <option value="">Exemplos…</option>
            {examples.map((e) => <option key={e.file} value={e.file}>{e.project.name}</option>)}
          </select>
          <button title="Projetos salvos neste navegador: abrir, renomear, duplicar, excluir" onClick={() => setProjectsOpen(true)}>Projetos</button>
          <button disabled={running} onClick={() => openProject(emptyProject(), 'Quadro vazio.')}>Novo</button>
          <button disabled={running} title="Abrir um arquivo .project.json (entra na lista de projetos)" onClick={() => fileInput.current?.click()}>Abrir</button>
          <button onClick={() => downloadJson(project.name, project)}>Exportar</button>
          <button title="Copiar um link que guarda o projeto inteiro (sem servidor)" onClick={() => void copyShareLink()}>Compartilhar</button>
          <button
            title="Exportar o esquema elétrico em SVG (uma folha A3 por arquivo)"
            onClick={() => {
              const sheets = generateSchematicSheetsSvg(project, registry, schematicOptions());
              downloadSvgSheets(project.name, sheets);
              notify(sheets.length > 1 ? `Esquema elétrico exportado (SVG, ${sheets.length} folhas).` : 'Esquema elétrico exportado (SVG).');
            }}
          >
            Esquema
          </button>
          <button
            title="Imprimir o esquema elétrico / salvar como PDF (todas as folhas, A3)"
            onClick={() => {
              const sheets = generateSchematicSheetsSvg(project, registry, schematicOptions());
              if (!printSvgSheets(project.name, sheets)) notify('O navegador bloqueou a janela de impressão. Permita pop-ups e tente de novo.', 'warn');
            }}
          >
            PDF
          </button>
          <button
            title="Exportar o esquema elétrico em DXF (AutoCAD 2000, mm; folhas lado a lado)"
            onClick={() => {
              downloadDxf(project.name, encodeDxf(generateSchematicDxf(project, registry, schematicOptions())));
              notify('Esquema elétrico exportado (DXF).');
            }}
          >
            DXF
          </button>
          <button className="icon-btn" title="Desfazer (Ctrl+Z)" disabled={running || !store.canUndo} onClick={store.undo}>↶</button>
          <button className="icon-btn" title="Refazer (Ctrl+Y)" disabled={running || !store.canRedo} onClick={store.redo}>↷</button>
        </div>
        <button onClick={openHmi} title="Abrir a IHM em outra janela (comunica por Modbus via bridge)">
          ▤ IHM
        </button>
        <button className={`modbus-btn ${sim.bridge.state}`} onClick={() => setModbusOpen(true)} title="Modbus TCP">
          <span className="dot" /> Modbus{sim.bridge.state === 'connected' && sim.bridge.clients ? ` · ${sim.bridge.clients}` : ''}
        </button>
        {pwa.canInstall && (
          <button title="Instalar o QuadroLab como app (funciona offline)" onClick={() => void promptInstall()}>⤓ Instalar</button>
        )}
        <span className="grow" />
        <div className="tool-group run-group">
          {running && (
            <>
              <span className={`sim-status ${faults.length ? 'bad' : ''}`}>
                {faults.length ? `⚠ ${faults.length} falha(s)` : '● simulando'} · {((sim.frame?.time ?? 0) / 1000).toFixed(1)} s
              </span>
              <select value={sim.speed} onChange={(e) => sim.setSpeed(Number(e.target.value))} title="Velocidade do tempo">
                {[0.1, 0.5, 1, 2, 5].map((s) => <option key={s} value={s}>{s}×</option>)}
              </select>
            </>
          )}
          <button className={running ? 'stop' : 'primary run'} onClick={toggleRun}>
            {running ? '■ Parar' : '▶ Simular'}
          </button>
        </div>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </header>

      <aside className="panel left">
        {libCollapsed && (
          // faixa estreita no desktop: clicar reabre o menu (no celular o menu é uma gaveta e ignora isto)
          <button className="library-rail" onClick={() => collapseLibrary(false)} title="Mostrar o menu de componentes" aria-label="Mostrar o menu de componentes">
            <span aria-hidden>»</span>
            <span className="library-rail-label">Componentes</span>
          </button>
        )}
        <Library disabled={running} onAdd={addComponent} onInfo={(type) => setInfo({ type })} onCollapse={() => collapseLibrary(true)} />
      </aside>

      <main className="stage">
        <Board
          project={project}
          states={states}
          potentials={sim.frame?.potentials}
          plc={sim.frame?.plc}
          mcu={sim.frame?.mcu}
          plcSystems={plcSystems}
          faultComponents={faultComponents}
          running={running}
          selection={selection}
          onSelect={(s) => { setSelection(s); }}
          onMove={(moves) => update((d) => moveComponents(d, moves))}
          onRouteWire={(id: string, points: RoutePoint[]) =>
            update((d) => {
              const w = d.wires.find((x) => x.id === id);
              if (!w) return;
              w.points = points;
              w.route = 'ortho';
            })
          }
          wireStyle={wireStyle}
          onWireStyle={changeWireStyle}
          onConnect={connect}
          onControl={control}
          onInfo={(type, id) => setInfo({ type, id })}
          onProgram={openProgram}
          fitSignal={fitSignal}
        />
        {running && faults.length > 0 && (
          <div className="fault-banner">
            {faults.slice(0, 3).map((f, i) => <div key={i}>⚠ {f.message}</div>)}
          </div>
        )}
      </main>

      <aside className="panel right">
        <Inspector
          project={project}
          selection={selection}
          running={running}
          states={states}
          plc={sim.frame?.plc}
          plcSystems={plcSystems}
          faults={faults}
          time={sim.frame?.time}
          update={update}
          onRename={rename}
          onDelete={removeSelection}
          onCopy={copySelection}
          onPaste={clipboard ? paste : undefined}
          onDuplicate={duplicateSelection}
          onSelect={setSelection}
          wireStyle={wireStyle}
          onInfo={(type, id) => setInfo({ type, id })}
          onProgram={openProgram}
          onControl={control}
        />
        <p className="muted small save-status">{store.saveStatus}</p>
      </aside>

      <nav className="mobile-bar">
        <button className={drawer === 'library' ? 'active' : ''} onClick={() => setDrawer(drawer === 'library' ? undefined : 'library')}>＋ Componentes</button>
        <button className={drawer === 'inspector' ? 'active' : ''} onClick={() => setDrawer(drawer === 'inspector' ? undefined : 'inspector')}>
          {selection ? 'Propriedades' : 'Projeto'}
        </button>
        {plcIds.length === 1 && (
          <button className={`mobile-bar-plc ${programFor ? 'active' : ''}`} onClick={() => setProgramFor(plcIds[0])} title={`Programa do ${plcIds[0]}`}>
            CLP
          </button>
        )}
        {plcIds.length > 1 && (
          // vários CLPs: lista nativa (seletor do sistema no celular)
          <select className="mobile-bar-select" aria-label="Programa do CLP" value="" onChange={(e) => {
              if (e.target.value) setProgramFor(e.target.value);
              e.target.blur();
            }}>
            <option value="">CLP ▾</option>
            {plcIds.map((id) => <option key={id} value={id}>Programa do {id}</option>)}
          </select>
        )}
        <button className={running ? 'stop' : 'primary'} onClick={toggleRun}>{running ? '■ Parar' : '▶ Simular'}</button>
      </nav>
      {drawer && <div className="drawer-shade" onClick={() => setDrawer(undefined)} />}

      {info && <InfoDialog type={info.type} tag={info.id} onClose={() => setInfo(undefined)} />}
      {programComponent && programBehavior && (
        <PlcEditor
          key={programComponent.id}
          tag={programComponent.id}
          behavior={programBehavior}
          program={programComponent.program}
          running={running}
          mem={sim.frame?.plc[programComponent.id]}
          onApply={(p) => applyProgram(programComponent.id, p)}
          onClose={() => setProgramFor(undefined)}
          onPopout={(draft) => openPlcWindow(programComponent.id, draft)}
        />
      )}
      {mcuComponent && mcuBehavior && (
        <McuDialog
          key={mcuComponent.id}
          tag={mcuComponent.id}
          behavior={mcuBehavior}
          firmware={mcuComponent.firmware}
          running={running}
          status={sim.frame?.mcu[mcuComponent.id]}
          serialLog={serialLogs[mcuComponent.id] ?? ''}
          onFirmware={(fw) => applyFirmware(mcuComponent.id, fw)}
          onSend={(t) => sim.serialWrite(mcuComponent.id, t)}
          onClearLog={() => setSerialLogs((prev) => ({ ...prev, [mcuComponent.id]: '' }))}
          onClose={() => setMcuFor(undefined)}
        />
      )}
      {modbusOpen && (
        <ModbusPanel project={project} running={running} status={sim.bridge} onConnect={sim.setBridge} update={update} onClose={() => setModbusOpen(false)} />
      )}
      {projectsOpen && (
        <ProjectsDialog
          repo={repo}
          currentId={store.projectId}
          currentName={project.name}
          disabled={running}
          onOpen={(id, p) => {
            openProject(p, `"${p.name}" aberto.`, { id });
            setProjectsOpen(false);
          }}
          onRenameCurrent={(name) => update((d) => { d.name = name; })}
          onDeletedCurrent={(next) => {
            if (next) openProject(next.project, `Projeto excluído. "${next.project.name}" aberto.`, { id: next.id });
            else openProject(emptyProject(), 'Projeto excluído.');
          }}
          onError={(m) => notify(m, 'error')}
          onClose={() => setProjectsOpen(false)}
        />
      )}
      {pwa.updateAvailable && (
        <div className="update-banner" role="status">
          Nova versão do QuadroLab disponível.
          <button className="primary" onClick={applyUpdate}>Recarregar</button>
        </div>
      )}
      {toast && <div className={`toast ${toast.kind}`} onClick={() => setToast(undefined)}>{toast.text}</div>}
    </div>
  );
}
