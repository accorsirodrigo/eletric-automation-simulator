# Arquitetura

```
                 ┌───────────────────────────────┐
                 │ apps/web (Vite+React) [futuro]│  desenha a partir dos manifestos
                 └──────────────┬────────────────┘
                                │ mensagens (postMessage)
                 ┌──────────────▼────────────────┐
 components/*.json ─▶ core: registry + validação  │
                 │  engine: Simulation (Worker)   │
                 └──────────────┬────────────────┘
                                │ WebSocket (futuro)            Node (hoje)
                 ┌──────────────▼────────────────┐       ┌─────────────────────┐
                 │ bridge local Modbus TCP :5020 │◀─────▶│ seu software / SCADA│
                 └───────────────────────────────┘       └─────────────────────┘
```

## Pacotes

| Pacote | Responsabilidade | Pode depender de |
|---|---|---|
| `@quadrolab/core` | tipos, JSON Schema, `ComponentRegistry`, `validateProject`, formato de projeto | ajv |
| `@quadrolab/engine` | `Simulation`: estados, solver lógico, falhas, eventos, tempo virtual, I/O de CLP | core, plc |
| `@quadrolab/plc` | IR, compiladores Ladder/ST, `PlcRuntime` | core |
| `@quadrolab/modbus` | `ModbusTcpServer`, `SimulationModbusAdapter`, CLI | core, engine, `node:net` |
| `apps/web` | bancada SVG genérica, editor de CLP, import/export, mobile | core, engine e plc (engine no Worker) |

## Engine elétrica (modelo lógico)

1. Cada borne vira um nó `componente.borne`.
2. Fios, `bridge` e `contact` fechados unem nós em redes (union-find, raiz determinística).
3. Cada fonte marca suas redes com rótulos de potencial: CC `G1+`/`G1-`, trifásica `G2~L1`/`G2~L2`/`G2~L3`.
4. Uma `load` energiza se um borne está na rede `X+` e o outro na `X-` da **mesma** fonte (e tensão nominal compatível). Uma `three-phase-load` energiza com três fases distintas da mesma fonte; a ordem define o sentido de giro.
5. As cargas são atualizadas de forma síncrona e o passo se repete até estabilizar (selo, intertravamento).
6. Temporizadores (`timer`) são avaliados junto com as cargas, a partir do tempo virtual atual. `advance(ms)` percorre os eventos em ordem: vencimentos de temporizador e varreduras de CLP, cada um no instante exato (no mesmo instante, o temporizador vem antes da varredura). Ver [ADR 0007](adr/0007-temporizadores-declarativos.md).
7. Falhas: `short-circuit` (potenciais de classes diferentes na mesma rede — +/−, fase/fase, CC/fase; as fontes envolvidas param de energizar), `oscillation` (estado repetido sem convergir, ex.: cigarra), `voltage-mismatch`.

Limitações conhecidas: sem corrente, sem queda de tensão, sobrecarga térmica como comando do usuário (tempo fixo, sem curva de disparo), sem cargas monofásicas CA (ex.: bobina 220 Vca entre fase e neutro) — virá com neutro/fase-neutro.

## Próximos domínios

- **Tempo virtual** (já existe para o CLP): estender a componentes temporizados (relé de tempo, disparo térmico por tempo).
- **Analógico**: estados numéricos (0–10 V, 4–20 mA) + behaviors `analog-source` / `analog-input` com escalonamento.
- **CLP**: implementado (ver [PLC.md](PLC.md) e ADR 0003). Próximo: expor a imagem de I/O no Modbus (ADR 0002).
