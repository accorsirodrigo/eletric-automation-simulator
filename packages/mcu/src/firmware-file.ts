/**
 * Arquivos de firmware aceitos (ADR 0011): Intel HEX (.hex), imagem crua (.bin) e ELF do avr-gcc (.elf).
 * Tudo vira Intel HEX antes de ir para o projeto, então o formato salvo continua `ihex`.
 */
import { HexError, parseIntelHex, toIntelHex } from './ihex';

const FLASH = 32 * 1024;

/** Converte o conteúdo de um arquivo de firmware em Intel HEX validado. */
export function firmwareToHex(name: string, data: Uint8Array): string {
  if (!data.length) throw new HexError('Arquivo vazio.', 0);
  const ext = name.toLowerCase().split('.').pop() ?? '';
  const elf = data[0] === 0x7f && data[1] === 0x45 && data[2] === 0x4c && data[3] === 0x46;
  if (elf) return imageToHex(elfImage(data));
  if (ext === 'bin') return imageToHex(binImage(data));
  const text = new TextDecoder().decode(data);
  parseIntelHex(text, FLASH); // valida (lança HexError com a linha)
  return text;
}

function imageToHex(img: { bytes: Uint8Array; used: number }): string {
  return toIntelHex(img.bytes, img.used);
}

/** .bin: a imagem da flash a partir do endereço 0. Exige a tabela de vetores do AVR (JMP/RJMP no início). */
function binImage(data: Uint8Array): { bytes: Uint8Array; used: number } {
  if (data.length > FLASH) throw new HexError(`Arquivo .bin maior que a flash (${FLASH / 1024} KB).`, 0);
  const w = data[0]! | ((data[1] ?? 0) << 8);
  const jmp = (w & 0xfe0e) === 0x940c;
  const rjmp = (w & 0xf000) === 0xc000;
  if (!jmp && !rjmp) throw new HexError('Isto não parece um firmware AVR: o .bin deve começar pela tabela de vetores (JMP/RJMP).', 0);
  return { bytes: data, used: data.length };
}

/** .elf (32 bits, little-endian, AVR): copia os segmentos PT_LOAD que ficam na flash (endereço físico < 0x800000). */
function elfImage(data: Uint8Array): { bytes: Uint8Array; used: number } {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data[4] !== 1 || data[5] !== 1) throw new HexError('ELF não suportado: esperado 32 bits little-endian (avr-gcc).', 0);
  if (v.getUint16(18, true) !== 83) throw new HexError('ELF de outra arquitetura: o emulador só roda AVR (ATmega328P).', 0);
  const phoff = v.getUint32(28, true);
  const phentsize = v.getUint16(42, true);
  const phnum = v.getUint16(44, true);
  const bytes = new Uint8Array(FLASH).fill(0xff);
  let used = 0;
  for (let i = 0; i < phnum; i++) {
    const at = phoff + i * phentsize;
    if (at + 32 > data.length) throw new HexError('ELF truncado (cabeçalho de programa).', 0);
    const type = v.getUint32(at, true);
    const offset = v.getUint32(at + 4, true);
    const paddr = v.getUint32(at + 12, true);
    const filesz = v.getUint32(at + 16, true);
    if (type !== 1 || filesz === 0 || paddr >= 0x800000) continue; // só PT_LOAD da flash (.text e valores iniciais de .data)
    if (paddr + filesz > FLASH) throw new HexError(`ELF passa do fim da flash (${FLASH / 1024} KB).`, 0);
    if (offset + filesz > data.length) throw new HexError('ELF truncado (segmento).', 0);
    bytes.set(data.subarray(offset, offset + filesz), paddr);
    used = Math.max(used, paddr + filesz);
  }
  if (!used) throw new HexError('ELF sem código para a flash.', 0);
  return { bytes, used };
}
