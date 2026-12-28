/**
 * Contratos centrais do QuadroLab.
 *
 * Regra de ouro: a UI e a engine NÃO conhecem tipos de componente ("relé", "contator").
 * Elas só conhecem manifestos, que descrevem terminais, estados e uma composição de
 * comportamentos primitivos (behaviors) implementados na engine.
 */

export const MANIFEST_SCHEMA_VERSION = 1 as const;
export const PROJECT_FORMAT_VERSION = 1 as const;

/** Terminal (borne) físico do componente. */
export interface TerminalDef {
  /** Identificador do borne, ex.: "A1", "13", "L+". Único no componente. */
  id: string;
  /** Texto curto exibido na UI (padrão: id). */
  label?: string;
  /** Papel do borne — usado só para documentação/ícones na UI. */
  role?: 'power' | 'coil' | 'contact' | 'load' | 'passthrough' | 'signal';
  /** Descrição para a ficha ⓘ. */
  description?: string;
  /** Posição relativa (0..1) no desenho do componente, usada pela UI genérica. */
  position?: { x: number; y: number };
}

/** Variável de estado do componente (botão pressionado, bobina energizada...). */
export interface StateDef {
  id: string;
  type: 'boolean' | 'number';
  default: boolean | number;
  label?: string;
  /**
   * Como o usuário (ou um mestre Modbus) pode mudar o estado.
   * Ausente = estado somente leitura, calculado pela engine.
   */
  control?: {
    /**
     * momentary: botão (volta ao repouso) · toggle: chave mantida (boolean)
     * selector: posições discretas (number, ver options) · slider: valor contínuo (number)
     */
    kind: 'momentary' | 'toggle' | 'selector' | 'slider';
    /** Posições de uma seletora: value numérico + rótulo (ex.: 0 "0", 1 "I", 2 "II"). */
    options?: { value: number; label: string }[];
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
    /** Texto do botão (momentary/toggle) na face, ex.: "RESET". Ausente = texto padrão. */
    text?: string;
  };
}

/** Fonte de alimentação: define potenciais nos bornes positivo/negativo. */
export interface PowerSourceBehavior {
  type: 'power-source';
  positive: string;
  negative: string;
  voltage: number;
  kind: 'dc' | 'ac';
  /**
   * Capacidade declarada da fonte, em mA. Se a soma de `currentMa` das cargas energizadas
   * por ela passar disso, a engine gera a falha `overload` (só aviso; nada é desligado).
   * Ausente = sem limite.
   */
  maxCurrentMa?: number;
}

/** Carga (bobina, lâmpada): energiza quando os dois bornes fecham circuito na mesma fonte. */
export interface LoadBehavior {
  type: 'load';
  terminals: [string, string];
  /** Estado booleano escrito pela engine (ex.: "energized", "lit"). */
  state: string;
  /** Se definido, só energiza com fonte desta tensão (gera aviso caso contrário). */
  ratedVoltage?: number;
  /**
   * Carga com polaridade (LED, entrada de optoacoplador): só energiza com o + no 1º borne
   * e o − no 2º. Invertida não energiza e gera a falha `reverse-polarity`. Ausente = sem polaridade.
   */
  polarized?: boolean;
  /** Consumo declarado quando energizada, em mA (orçamento de corrente; ver `maxCurrentMa`). */
  currentMa?: number;
  /**
   * Consumo lido de um estado number em ampères (ex.: slider de corrente de uma bomba),
   * no lugar de `currentMa` fixo. Usar um OU outro.
   */
  currentState?: string;
}

/**
 * Sensor de corrente em série (relé de sobrecarga): escreve num estado number, em ampères,
 * a soma do consumo declarado das cargas cujo circuito passa por um dos caminhos. Cada
 * caminho é um par de bornes ligado por um `contact` ou `bridge` do próprio componente.
 * Com vários caminhos (polos), vale o maior.
 */
export interface CurrentSensorBehavior {
  type: 'current-sensor';
  paths: [string, string][];
  state: string;
}

/** Saída de fluido (recalque de bomba): há vazão enquanto `activeState` é verdadeiro. */
export interface FlowSourceBehavior {
  type: 'flow-source';
  terminal: string;
  activeState: string;
}

/** Entrada de fluido (tanque): `state` = há vazão chegando de um `flow-source` ligado ao borne. */
export interface FlowSinkBehavior {
  type: 'flow-sink';
  terminal: string;
  state: string;
}

/** Fonte trifásica: três potenciais de fase distintos (sequência L1→L2→L3). */
export interface ThreePhaseSourceBehavior {
  type: 'three-phase-source';
  /** Bornes das fases, na ordem da sequência de fases. */
  phases: [string, string, string];
  voltage: number;
  frequency?: number;
}

/** Carga trifásica (motor): energiza com três fases distintas da mesma fonte. */
export interface ThreePhaseLoadBehavior {
  type: 'three-phase-load';
  /** Bornes U, V, W. */
  terminals: [string, string, string];
  /** Estado booleano escrito pela engine (ex.: "running"). */
  state: string;
  /** Estado booleano opcional: true quando a sequência está invertida (giro anti-horário). */
  reverseState?: string;
}

/**
 * Contato: conduz entre dois bornes conforme um estado do próprio componente.
 * - estado boolean: "atuado" = true
 * - estado number (seletora): "atuado" = estado === activeWhen
 */
export interface ContactBehavior {
  type: 'contact';
  terminals: [string, string];
  normallyClosed: boolean;
  controlledBy: string;
  activeWhen?: number;
}

/** Ligação interna fixa entre bornes (borne passante, barramento). */
export interface BridgeBehavior {
  type: 'bridge';
  terminals: string[];
}

/**
 * Fonte de sinal analógico (simulador de sensor). O valor vem de um estado numérico
 * (slider). Não cria potencial elétrico: é lido por entradas analógicas ligadas ao SIG
 * com o COM na referência do controlador.
 */
export interface AnalogSourceBehavior {
  type: 'analog-source';
  signal: 'voltage' | 'current';
  /** [SIG, COM] */
  terminals: [string, string];
  /** Estado numérico com o valor do sinal (V ou mA). */
  state: string;
}

export interface PlcDigitalIo {
  terminal: string;
  /** Endereço no programa, ex.: "I0", "Q3". */
  address: string;
}

export interface PlcAnalogInput {
  terminal: string;
  /** Endereço no programa, ex.: "AI0". */
  address: string;
  signal: 'voltage' | 'current';
  min: number;
  max: number;
  unit: string;
}

/** Saída analógica: o programa escreve o valor em unidade de engenharia (ex.: V, mA). */
export interface PlcAnalogOutput {
  terminal: string;
  /** Endereço no programa, ex.: "AQ0". */
  address: string;
  signal: 'voltage' | 'current';
  min: number;
  max: number;
  unit: string;
}

/**
 * Controlador programável. A engine alimenta pelo par supply, lê entradas (+ da mesma
 * fonte = 1), lê analógicas e, a cada ciclo de varredura, executa o programa da instância.
 * Saídas digitais do tipo "fonte" (PNP): Q ligado = borne Q conectado ao supply.positive.
 */
export interface PlcRuntimeBehavior {
  type: 'plc-runtime';
  supply: { positive: string; negative: string; voltage: number };
  /** Estado boolean calculado: CLP alimentado. */
  poweredState: string;
  /** Estado boolean controlável (toggle): RUN (true) / STOP (false). */
  runState: string;
  digitalInputs: PlcDigitalIo[];
  digitalOutputs: PlcDigitalIo[];
  analogInputs?: PlcAnalogInput[];
  analogOutputs?: PlcAnalogOutput[];
  /** Aceita módulos de expansão no barramento (ver plc-expansion). Ausente = sem expansão. */
  expansion?: { maxModules: number };
  /**
   * Tensão nominal das entradas digitais (V). O + de uma fonte de tensão maior gera a falha
   * `input-overvoltage` e a entrada lê 0. Ausente = aceita qualquer tensão CC (comportamento antigo).
   */
  inputVoltage?: number;
  /**
   * Corrente máxima de cada saída digital (mA). Cargas energizadas pela saída (com `currentMa`)
   * acima disso geram a falha `overload`. Ausente = sem limite.
   */
  outputMaxCurrentMa?: number;
  /** Quantidade de memórias M0..Mn-1. */
  memoryBits: number;
  /** Quantidade de words INT16 MW0..MWn-1 (setpoints, valores calculados). */
  memoryWords?: number;
  /** Quantidade de memórias REAL (float32) MD0..MDn-1 (ganhos, setpoints com casas decimais). Ausente = 0. */
  memoryReals?: number;
  /** Quantidade de temporizadores T0..Tn-1 (TON, TOF, TP). */
  timers: number;
  /** Quantidade de contadores C0..Cn-1 (CTU, CTD, CTUD). Ausente = 0. */
  counters?: number;
  /** Quantidade de malhas PID PID0..PIDn-1. Ausente = 0. */
  pidLoops?: number;
  scanTimeMs: number;
  languages: PlcLanguage[];
  /** Mapa Modbus do controlador (endereços base 0). Ausente = CLP não exposto no Modbus. */
  modbus?: PlcModbusMap;
}

/**
 * Onde cada área do CLP aparece no Modbus. Cada campo é o endereço inicial (base 0);
 * as áreas são contíguas a partir dele, na ordem das listas do manifesto.
 */
export interface PlcModbusMap {
  /** Entradas digitais I → discrete inputs (leitura). */
  inputs: number;
  /** Saídas Q → coils (leitura; escrita recusada, o programa é dono das saídas). */
  outputs: number;
  /** Memórias M → coils (leitura/escrita). */
  memory: number;
  /** Words MW → holding registers INT16 (leitura/escrita). */
  words: number;
  /** Analógicas escaladas para inteiro 0..analogRawFullScale → input registers (falha = 32767). */
  analogRaw: number;
  /** Analógicas em unidade de engenharia, float32 em 2 registradores → input registers (falha = NaN). */
  analogFloat: number;
  /** Tempo decorrido dos temporizadores em ms, UINT32 em 2 registradores → input registers. */
  timerElapsed: number;
  /** Fundo de escala do valor bruto (27648 = padrão Siemens S7). */
  analogRawFullScale: number;
  /** Saídas analógicas AQ em unidade de engenharia, float32 → input registers (leitura). */
  analogOutFloat?: number;
  /** Valor atual (CV) dos contadores, INT16 → input registers (leitura). */
  counterValue?: number;
  /** Malhas PID: SP, PV e saída em float32 (6 registradores por malha) → input registers (leitura). */
  pidFloat?: number;
  /** Memórias REAL MD → holding registers float32 em 2 registradores (leitura/escrita). */
  reals?: number;
}

/**
 * Módulo de expansão de I/O. Acopla-se a uma CPU (instância com expansionOf) e estende
 * as áreas I/Q/AI/AQ dela com endereços contínuos, na ordem dos slots. É alimentado e
 * comandado pelo barramento da CPU; os endereços do manifesto são locais (I0 = 1º ponto
 * do módulo). Saídas digitais tipo fonte (PNP): Q ligado conecta outputSupply ao borne.
 */
export interface PlcExpansionBehavior {
  type: 'plc-expansion';
  /** Estado boolean calculado: módulo acoplado a uma CPU alimentada. */
  poweredState: string;
  /** Borne de alimentação das saídas digitais (ex.: "L+"); obrigatório se houver saídas digitais. */
  outputSupply?: string;
  /** Borne de referência das saídas analógicas (ex.: "M"); obrigatório se houver saídas analógicas. */
  analogCommon?: string;
  /** Tensão nominal das entradas digitais do módulo (V); ver PlcRuntimeBehavior.inputVoltage. */
  inputVoltage?: number;
  /** Corrente máxima de cada saída digital do módulo (mA); ver PlcRuntimeBehavior.outputMaxCurrentMa. */
  outputMaxCurrentMa?: number;
  digitalInputs?: PlcDigitalIo[];
  digitalOutputs?: PlcDigitalIo[];
  analogInputs?: PlcAnalogInput[];
  analogOutputs?: PlcAnalogOutput[];
}

/**
 * Indicador analógico (medidor de painel, entrada de referência de um inversor...): lê o
 * sinal de uma saída analógica ou simulador ligado em [SIG, COM] e escreve o valor num
 * estado number calculado (NaN = sem sinal válido).
 */
export interface AnalogMeterBehavior {
  type: 'analog-meter';
  signal: 'voltage' | 'current';
  /** [SIG, COM] */
  terminals: [string, string];
  /** Estado number calculado com o valor lido. */
  state: string;
  min: number;
  max: number;
  unit: string;
}

/**
 * Temporizador declarativo dirigido pelo tempo virtual da engine (`advance(ms)`).
 * A condição de entrada é o E (AND) dos estados boolean de `inputs`; o resultado vai para `output`.
 * - on-delay (TON): output liga após o preset com a condição verdadeira; cai junto com a condição.
 * - off-delay (TOF): output liga junto com a condição; desliga o preset depois que ela cai.
 * - pulse (TP): na borda de subida da condição, output fica ligado pelo preset (não redisparável).
 * - cycle (pisca-pisca): com a condição verdadeira, output alterna — ligado pelo preset, desligado pelo
 *   preset — começando ligado; cai junto com a condição.
 * `latch` (só on-delay): ao completar, escreve true em output e não limpa; o usuário rearma
 * desligando o estado (que então precisa de control toggle). Ex.: relé térmico.
 */
export interface TimerBehavior {
  type: 'timer';
  mode: 'on-delay' | 'off-delay' | 'pulse' | 'cycle';
  /** Estados boolean do componente; condição = todos verdadeiros. */
  inputs: string[];
  /** Estado boolean escrito pelo temporizador. */
  output: string;
  /** Tempo fixo em ms (use presetMs OU presetState). */
  presetMs?: number;
  /** Estado number com o tempo ajustável por instância (slider/selector). */
  presetState?: string;
  /** Unidade de presetState (padrão "s"). */
  presetUnit?: 'ms' | 's' | 'min';
  /** Estado number calculado com o tempo decorrido em ms (para a UI e o Modbus). */
  elapsed?: string;
  /** Só on-delay: ao completar, liga output e mantém até o rearme manual. */
  latch?: boolean;
}

/**
 * Entrada de um processo simulado. A fração de acionamento f (0..1) vem de um estado do
 * próprio componente: boolean (bomba ligada = 1), number escalado de min..max (válvula
 * proporcional lida por um analog-meter, válvula manual em slider; NaN = 0) ou, sem
 * `state`, constante 1 (perda fixa, vazão de consumo).
 */
export interface ProcessInput {
  /** Estado do próprio componente (boolean ou number). Ausente = sempre 1. */
  state?: string;
  /** Faixa do estado number que corresponde a f = 0..1 (padrão: min/max do control, ou 0..1). */
  min?: number;
  max?: number;
  /**
   * integrator: taxa em unidade/s com f = 1 (positivo enche/aquece, negativo esvazia).
   * first-order: deslocamento do valor de equilíbrio com f = 1 (ex.: +300 °C com a resistência ligada).
   */
  gain: number;
  /** Rótulo para a ficha/face (ex.: "Bomba", "Saída"). */
  label?: string;
}

/**
 * Processo simulado (tanque, forno, pressão...) integrado no tempo virtual pela engine,
 * em subpassos fixos dentro de advance(ms). Escreve o valor num estado number calculado.
 * - integrator: dx/dt = Σ gain·f — nível de tanque (limitado a min..max).
 * - first-order: τ·dx/dt = (base + Σ gain·f) − x — temperatura com perda para o ambiente.
 */
export interface ProcessBehavior {
  type: 'process';
  model: 'integrator' | 'first-order';
  /** Estado number calculado com a variável de processo; o default é o valor inicial. */
  state: string;
  min: number;
  max: number;
  unit: string;
  inputs: ProcessInput[];
  /** A variável aceita ajuste por slider (ex.: nível da caixa); o processo continua do novo valor. */
  adjustable?: boolean;
  /** first-order: constante de tempo em segundos. */
  timeConstantS?: number;
  /** first-order: valor de equilíbrio sem entradas (ex.: temperatura ambiente). Padrão: min. */
  base?: number;
  /** Rótulo da variável (ex.: "Nível", "Temperatura"). */
  label?: string;
}

/**
 * Transmissor analógico: converte um estado number (ex.: nível de um process) em sinal
 * 0–10 V / 4–20 mA no par [SIG, COM], lido por entradas AI ou indicadores. Linear de
 * rangeMin..rangeMax para outMin..outMax, limitado à faixa de saída.
 */
export interface AnalogTransmitterBehavior {
  type: 'analog-transmitter';
  signal: 'voltage' | 'current';
  /** [SIG, COM] */
  terminals: [string, string];
  /** Estado number lido (qualquer estado do componente). */
  state: string;
  rangeMin: number;
  rangeMax: number;
  outMin: number;
  outMax: number;
}

/**
 * Chave de limiar com histerese (chave de nível, termostato, pressostato): escreve um estado
 * boolean a partir de um estado number. `above`: liga com valor ≥ at e desliga abaixo de
 * at − hysteresis. `below`: liga com valor ≤ at e desliga acima de at + hysteresis.
 * Combine com `contact` para gerar o contato elétrico.
 */
export interface ThresholdBehavior {
  type: 'threshold';
  /** Estado number observado. */
  input: string;
  /** Estado boolean calculado. */
  state: string;
  /** `over`: como `above`, mas estritamente maior que o limiar (ex.: corrente acima do ajuste). */
  mode: 'above' | 'below' | 'over';
  /** Limiar: constante ou id de um estado number (ex.: ajuste do termostato em slider). */
  at: number | string;
  hysteresis?: number;
}

/** Pino de microcontrolador ligado a um borne da placa. */
export interface McuPinDef {
  /** Borne da placa (ex.: "D13", "A0"). */
  terminal: string;
  /** Porta e bit do chip (ATmega328P: B, C ou D; bit 0–7). */
  port: 'B' | 'C' | 'D';
  bit: number;
  /** Canal do ADC quando o pino também é entrada analógica (A0–A5 → 0–5). */
  adc?: number;
  /** Estado boolean calculado: pino em saída alta (ou PWM ativo). Ex.: LED "L" da placa no D13. */
  levelState?: string;
}

/**
 * Microcontrolador emulado (F7.1, ADR 0011). O firmware (Intel HEX) vem da instância
 * (`ComponentInstance.firmware`) e roda num emulador isolado em tempo virtual.
 * Modelo elétrico lógico dos pinos: saída HIGH une o borne a `supply.positive`, LOW a `supply.negative`;
 * entrada lê o potencial da rede (pull-up interno sem potencial = 1); ADC lê fontes analógicas de tensão.
 */
export interface McuBehavior {
  type: 'mcu';
  /** Chip emulado. */
  chip: 'atmega328p';
  clockHz: number;
  /** Alimentação da lógica (ex.: 5V/GND a 5 V). */
  supply: { positive: string; negative: string; voltage: number };
  /** Estado boolean calculado: placa alimentada. */
  poweredState: string;
  /** Estado boolean momentary (botão RESET): enquanto true, o chip fica em reset. */
  resetState?: string;
  pins: McuPinDef[];
  /** Corrente máxima por pino em saída (mA) para o orçamento de corrente. Ausente = sem limite. */
  pinMaxCurrentMa?: number;
}

/** Firmware de uma instância de microcontrolador (dado, nunca executado no host — ADR 0011). */
export interface McuFirmware {
  format: 'ihex';
  /** Nome do arquivo de origem (ex.: "blink.ino.hex"). */
  name: string;
  /** Conteúdo Intel HEX. */
  hex: string;
}

export type BehaviorDef =
  | PowerSourceBehavior
  | McuBehavior
  | TimerBehavior
  | ProcessBehavior
  | AnalogTransmitterBehavior
  | ThresholdBehavior
  | AnalogSourceBehavior
  | PlcRuntimeBehavior
  | PlcExpansionBehavior
  | AnalogMeterBehavior
  | ThreePhaseSourceBehavior
  | LoadBehavior
  | CurrentSensorBehavior
  | FlowSourceBehavior
  | FlowSinkBehavior
  | ThreePhaseLoadBehavior
  | ContactBehavior
  | BridgeBehavior;
export type BehaviorType = BehaviorDef['type'];

export interface ComponentManifest {
  schemaVersion: typeof MANIFEST_SCHEMA_VERSION;
  /** Id estável do tipo, ex.: "relay-24vdc-1no1nc". */
  id: string;
  name: string;
  /** SemVer do manifesto. */
  version: string;
  category: string;
  /** Prefixo de identificação (K, S, H, X, G...). */
  prefix: string;
  description?: string;
  terminals: TerminalDef[];
  states?: StateDef[];
  behaviors: BehaviorDef[];
  /** Dicas visuais para a UI genérica. Nenhuma lógica aqui. */
  appearance?: {
    widthMm?: number;
    heightMm?: number;
    mount?: 'din-rail' | 'panel-door' | 'free';
    bodyColor?: string;
    /** Estado booleano que acende o indicador visual (ex.: "lit"). */
    indicatorState?: string;
    indicatorColor?: string;
    svg?: string;
  };
  /** Markdown da ficha ⓘ (ou caminho relativo, ex.: "./docs.md"). */
  documentation?: string;
  /** Dicas do símbolo no esquema elétrico exportado (ver docs/COMPONENT-SDK.md). Só apresentação. */
  schematic?: SchematicHints;
}

/**
 * Símbolo (IEC 60617) escolhido para o componente no esquema. O resto vem dos behaviors:
 * `load` → bobina (padrão), lâmpada ou carga genérica; `contact` → NA/NF + atuador.
 */
export interface SchematicHints {
  load?: 'coil' | 'lamp' | 'generic';
  actuator?: 'push' | 'estop' | 'switch' | 'selector' | 'breaker' | 'thermal';
}

/* ------------------------------ Projeto ------------------------------ */

export interface TerminalRef {
  component: string;
  terminal: string;
}

export interface ComponentInstance {
  /** Tag única no projeto, ex.: "K1". */
  id: string;
  /** Id do manifesto. */
  type: string;
  label?: string;
  position?: { x: number; y: number };
  /** Valores iniciais de estados controláveis (ex.: disjuntor desligado: { "on": false }). */
  states?: Record<string, boolean | number>;
  /** Programa do controlador (somente para componentes com behavior plc-runtime). */
  program?: PlcProgram;
  /** Firmware do microcontrolador (somente para componentes com behavior mcu). */
  firmware?: McuFirmware;
  /** Módulo de expansão: tag da CPU onde está acoplado (ex.: "PLC1"). */
  expansionOf?: string;
  /** Posição no barramento (1 = logo após a CPU). Ausente = ordem no projeto. */
  slot?: number;
}

/* ------------------------------ Programas de CLP ------------------------------ */

export type PlcLanguage = 'ladder' | 'st';
export type CompareOp = '>' | '>=' | '<' | '<=' | '==' | '<>';

/**
 * Operando numérico de um bloco Ladder: constante (número) ou endereço legível —
 * AIx, MWx, MDx (REAL), AQx, Tx.ET (tempo decorrido em ms), Cx.CV (valor do contador) ou PIDx.OUT.
 */
export type LadderOperand = number | string;

/**
 * Elemento de uma rede Ladder: contato NA/NF de um bit, contato de borda (P = subida,
 * N = descida) de um bit, ou comparação de um valor numérico com uma constante ou outro valor.
 */
export type LadderContact =
  | { kind: 'no' | 'nc'; address: string }
  | { kind: 'p' | 'n'; address: string }
  | { kind: 'compare'; address: string; op: CompareOp; value: number; against?: string };

/**
 * Saída de uma rede. A condição da rede (contatos) é a entrada IN/CU/CD do bloco ou o
 * EN (habilita) das caixas de dados, matemática e PID. Ver docs/PLC.md.
 */
export type LadderOutput =
  | { kind: 'coil' | 'set' | 'reset'; address: string }
  /** Temporizador: presetMs (obrigatório) em ms, constante ou endereço (ex.: "MW3" com o tempo em ms). */
  | { kind: 'ton' | 'tof' | 'tp'; address: string; presetMs?: LadderOperand }
  /**
   * Contador Cx. A rede é CU (CTU, CTUD) ou CD (CTD), contada na borda de subida.
   * reset (R), load (LD) e down (CD do CTUD) são bits opcionais lidos como contato NA.
   */
  | { kind: 'ctu' | 'ctd' | 'ctud'; address: string; preset: LadderOperand; reset?: string; load?: string; down?: string }
  /** MOVE: copia `source` (AIx/MWx/MDx/AQx/Tx.ET/Cx.CV) ou a constante `value` para MWx/MDx/AQx. */
  | { kind: 'move'; address: string; source?: string; value?: number }
  /** address := in1 (op) in2. Divisão por zero não escreve. */
  | { kind: 'add' | 'sub' | 'mul' | 'div'; address: string; in1: LadderOperand; in2: LadderOperand }
  /** address := min(max(in, min), max). */
  | { kind: 'limit'; address: string; in: LadderOperand; min: LadderOperand; max: LadderOperand }
  /** Escala linear inMin..inMax → outMin..outMax; clamp (padrão true) limita à faixa de saída. */
  | {
      kind: 'scale';
      address: string;
      in: LadderOperand;
      inMin: number;
      inMax: number;
      outMin: number;
      outMax: number;
      clamp?: boolean;
    }
  | LadderPid;

/**
 * PID (estilo PID_Compact simplificado) na malha PIDx, escrevendo em `output` (AQx, MDx ou MWx).
 * Ganhos e setpoint podem vir de constantes ou endereços (ex.: setpoint em MW escrito via Modbus).
 */
export interface LadderPid {
  kind: 'pid';
  /** Instância PIDx (estado interno: integral, PV anterior, saída). */
  address: string;
  output: string;
  sp: LadderOperand;
  pv: LadderOperand;
  /** Ganho proporcional. */
  kp: LadderOperand;
  /** Tempo integral em segundos (0 = sem ação integral). */
  ti: LadderOperand;
  /** Tempo derivativo em segundos (0 = sem ação derivativa). */
  td: LadderOperand;
  /** Tempo de amostragem em ms (padrão: a cada varredura). */
  sampleMs?: number;
  outMin: number;
  outMax: number;
  /** Bit que coloca a malha em manual (saída = manualValue). */
  manual?: string;
  manualValue?: LadderOperand;
  /** true = ação direta (saída sobe quando PV > SP); padrão: ação reversa (saída sobe quando PV < SP). */
  invert?: boolean;
}

/** Uma rede: OU entre ramos; cada ramo é um E entre contatos em série. */
export interface LadderRung {
  comment?: string;
  branches: LadderContact[][];
  output: LadderOutput;
}

export type PlcProgram =
  | { language: 'ladder'; rungs: LadderRung[] }
  | { language: 'st'; source: string };

export interface Wire {
  id: string;
  from: TerminalRef;
  to: TerminalRef;
  color?: string;
  label?: string;
  /**
   * Desenho do fio na bancada: curva ou ortogonal (segmentos horizontais/verticais).
   * Ausente = preferência global da interface. Só apresentação: não afeta a simulação.
   */
  route?: WireRoute;
  /**
   * Pontos de dobra de uma rota ortogonal ajustada à mão (mm da placa). Cada ponto é um canto
   * em que o fio chega na vertical e sai na horizontal. Ausente = rota automática.
   */
  points?: { x: number; y: number }[];
}

export type WireRoute = 'curve' | 'ortho';

export type ModbusTable = 'coil' | 'discrete-input' | 'holding-register' | 'input-register';

/** Liga um endereço Modbus a um estado "componente.estado" da simulação. */
export interface ModbusBinding {
  table: ModbusTable;
  address: number;
  /** Ex.: "S1.pressed", "K1.energized". */
  ref: string;
  description?: string;
}

export interface ModbusConfig {
  /** Unit ID dos bindings manuais. Padrão: 1 sem CLP; senão o primeiro após os CLPs. */
  unitId?: number;
  bindings: ModbusBinding[];
  /** Unit ID de cada CLP (tag → id). Padrão: 1, 2, 3… na ordem do projeto. */
  plcUnits?: Record<string, number>;
  /** Ordem das words em valores de 32 bits (float/uint32). Padrão ABCD (big-endian, mais comum). */
  wordOrder?: 'ABCD' | 'CDAB';
}

export interface Project {
  formatVersion: typeof PROJECT_FORMAT_VERSION;
  name: string;
  board?: {
    widthMm: number;
    heightMm: number;
    rails?: { id?: string; x: number; y: number; length: number; orientation: 'h' | 'v' }[];
  };
  components: ComponentInstance[];
  wires: Wire[];
  modbus?: ModbusConfig;
  /** Telas de IHM (operação via Modbus). */
  hmi?: HmiConfig;
}

/* ------------------------------ IHM ------------------------------ */

export type HmiValueType = 'bool' | 'int16' | 'uint16' | 'float32' | 'uint32';

/** Endereço Modbus lido/escrito por um widget. */
export interface HmiTag {
  /** Unit ID; padrão = connection.unitId. */
  unit?: number;
  table: ModbusTable;
  /** Base 0. */
  address: number;
  type: HmiValueType;
  /** Escala linear bruto → engenharia (ex.: 0..27648 → 0..10 bar). */
  scale?: { rawMin: number; rawMax: number; engMin: number; engMax: number };
}

export type HmiWidgetType = 'button' | 'switch' | 'lamp' | 'value' | 'setpoint' | 'bar' | 'label' | 'alarm';

export interface HmiWidget {
  id: string;
  type: HmiWidgetType;
  /** Posição e tamanho na tela lógica (1024 × 600). */
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  tag?: HmiTag;
  /** value/setpoint/bar: unidade exibida e casas decimais. */
  unit?: string;
  decimals?: number;
  /** bar/setpoint: limites. */
  min?: number;
  max?: number;
  /** lamp/alarm/button: cor quando ativo. */
  color?: string;
  /** alarm: mensagem; label: texto. */
  text?: string;
  /** alarm com tag numérica: ativo quando valor ≥ threshold (bool: ativo quando verdadeiro). */
  threshold?: number;
}

export interface HmiScreen {
  id: string;
  title: string;
  widgets: HmiWidget[];
}

export interface HmiConfig {
  connection: {
    /** Destino Modbus TCP. Padrão: o próprio bridge (127.0.0.1:5020). */
    host?: string;
    port?: number;
    unitId: number;
    pollMs?: number;
    wordOrder?: 'ABCD' | 'CDAB';
  };
  screens: HmiScreen[];
}
