/**
 * Leitura e validação de Intel HEX (firmware de microcontrolador como DADO — ADR 0011).
 * Nada é "consertado": qualquer linha fora do formato é recusada com o número da linha.
 */

export class HexError extends Error {
  constructor(
    message: string,
    /** Linha (1-based) onde o problema foi encontrado; 0 = arquivo inteiro. */
    readonly line: number,
  ) {
    super(line > 0 ? `Linha ${line}: ${message}` : message);
    this.name = 'HexError';
  }
}

export interface HexImage {
  /** Memória de programa (bytes), preenchida com 0xFF onde o HEX não escreve. */
  bytes: Uint8Array;
  /** Maior endereço escrito + 1 (tamanho útil do programa em bytes). */
  used: number;
}

/** Tamanho máximo do HEX em texto (proteção contra arquivos absurdos). 32 KB de flash ≈ 90 KB de texto. */
export const MAX_HEX_TEXT = 256 * 1024;

/**
 * Converte Intel HEX em imagem da flash. Aceita registros 00 (dados), 01 (fim),
 * 02 (endereço de segmento estendido), 03 (início de segmento, ignorado),
 * 04 (endereço linear estendido) e 05 (início linear, ignorado).
 */
export function parseIntelHex(text: string, flashBytes = 32 * 1024): HexImage {
  if (typeof text !== 'string' || !text.trim()) throw new HexError('Arquivo vazio: esperado um firmware Intel HEX (.hex).', 0);
  if (text.length > MAX_HEX_TEXT) throw new HexError(`Arquivo grande demais para um Intel HEX de ${flashBytes / 1024} KB.`, 0);
  const bytes = new Uint8Array(flashBytes).fill(0xff);
  let used = 0;
  let base = 0;
  let ended = false;
  let records = 0;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    const line = lines[i]!.trim();
    if (!line) continue;
    if (ended) throw new HexError('conteúdo depois do registro de fim (:00000001FF).', n);
    if (line[0] !== ':') throw new HexError('registro deve começar com ":" — isto não parece um Intel HEX.', n);
    const hex = line.slice(1);
    if (hex.length < 10 || hex.length % 2 !== 0 || !/^[0-9A-Fa-f]+$/.test(hex)) throw new HexError('registro com caracteres ou tamanho inválidos.', n);
    const rec = new Uint8Array(hex.length / 2);
    for (let k = 0; k < rec.length; k++) rec[k] = parseInt(hex.slice(k * 2, k * 2 + 2), 16);
    const len = rec[0]!;
    if (rec.length !== len + 5) throw new HexError(`tamanho declarado (${len}) não confere com o registro.`, n);
    let sum = 0;
    for (const b of rec) sum = (sum + b) & 0xff;
    if (sum !== 0) throw new HexError('checksum inválido (arquivo corrompido ou editado).', n);
    const addr = (rec[1]! << 8) | rec[2]!;
    const type = rec[3]!;
    const data = rec.subarray(4, 4 + len);
    records++;
    switch (type) {
      case 0x00: {
        const start = base + addr;
        if (start + len > flashBytes) {
          throw new HexError(`dados no endereço 0x${start.toString(16)} passam do fim da flash (${flashBytes / 1024} KB).`, n);
        }
        bytes.set(data, start);
        used = Math.max(used, start + len);
        break;
      }
      case 0x01:
        ended = true;
        break;
      case 0x02:
        if (len !== 2) throw new HexError('registro de segmento estendido deve ter 2 bytes.', n);
        base = ((data[0]! << 8) | data[1]!) * 16;
        break;
      case 0x04:
        if (len !== 2) throw new HexError('registro de endereço linear deve ter 2 bytes.', n);
        base = ((data[0]! << 8) | data[1]!) << 16;
        break;
      case 0x03:
      case 0x05:
        break;
      default:
        throw new HexError(`tipo de registro 0x${type.toString(16).padStart(2, '0')} não suportado.`, n);
    }
  }
  if (!records) throw new HexError('nenhum registro encontrado.', 0);
  if (!ended) throw new HexError('falta o registro de fim (:00000001FF) — arquivo incompleto?', 0);
  if (!used) throw new HexError('o HEX não tem dados de programa.', 0);
  return { bytes, used };
}

/** Gera Intel HEX (16 bytes por linha) — usado em testes e para exportar. */
export function toIntelHex(bytes: Uint8Array, length = bytes.length): string {
  const out: string[] = [];
  const rec = (addr: number, type: number, data: ArrayLike<number>) => {
    const r = [data.length, (addr >> 8) & 0xff, addr & 0xff, type, ...Array.from(data)];
    const sum = (0x100 - (r.reduce((a, b) => a + b, 0) & 0xff)) & 0xff;
    out.push(':' + [...r, sum].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(''));
  };
  let upper = 0;
  for (let a = 0; a < length; a += 16) {
    if (a >> 16 !== upper) {
      upper = a >> 16;
      rec(0, 0x04, [(upper >> 8) & 0xff, upper & 0xff]);
    }
    rec(a & 0xffff, 0x00, bytes.subarray(a, Math.min(length, a + 16)));
  }
  rec(0, 0x01, []);
  return out.join('\n') + '\n';
}
