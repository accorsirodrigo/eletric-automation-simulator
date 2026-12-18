export * from './ir';
export { compileLadder } from './ladder';
export { compileSt } from './st';
export { ladderToSt } from './ladder-to-st';
export { PlcRuntime, compileProgram, toReal, type PlcMemorySnapshot, type PlcPidSnapshot } from './runtime';

import type { PlcRuntimeBehavior } from '@quadrolab/core';
import type { PlcAddressSpace } from './ir';

/** Espaço de endereços a partir do behavior plc-runtime do manifesto. */
export function addressSpaceOf(b: PlcRuntimeBehavior): PlcAddressSpace {
  return {
    inputs: b.digitalInputs.map((x) => x.address),
    outputs: b.digitalOutputs.map((x) => x.address),
    analog: (b.analogInputs ?? []).map((x) => x.address),
    memory: Array.from({ length: b.memoryBits }, (_, i) => `M${i}`),
    timers: Array.from({ length: b.timers }, (_, i) => `T${i}`),
    words: Array.from({ length: b.memoryWords ?? 0 }, (_, i) => `MW${i}`),
    reals: Array.from({ length: b.memoryReals ?? 0 }, (_, i) => `MD${i}`),
    analogOut: (b.analogOutputs ?? []).map((x) => x.address),
    counters: Array.from({ length: b.counters ?? 0 }, (_, i) => `C${i}`),
    pids: Array.from({ length: b.pidLoops ?? 0 }, (_, i) => `PID${i}`),
  };
}
