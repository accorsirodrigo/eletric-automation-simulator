# ADR 0004 — Mapa Modbus do CLP no manifesto e bridge por imagem

**Status:** aceito · 2026-12-17 · complementa a ADR 0002

## Contexto
O software do usuário (próprio, ou um SCADA) precisa falar com o CLP simulado seguindo o que o mercado espera: Unit ID por equipamento, analógicas em inteiro escalado e/ou float, setpoints em holding registers. A simulação roda no navegador.

## Decisão
- **O mapa Modbus é declarado no manifesto do CLP** (`plc-runtime.modbus`), com o endereço inicial de cada área. Outro fabricante ou layout é só outro manifesto. A validação recusa sobreposição.
- **Um Unit ID por CLP** (1, 2… ou `modbus.plcUnits`). O mapa manual (`bindings`) ganha o próximo Unit ID livre. 0 e 255 respondem como o primeiro.
- **Analógicas nos dois formatos**: bruto 0–27648 (Siemens) com 32767 em falha, e float32 com NaN em falha. A ordem das words é configurável (ABCD padrão, CDAB).
- **Q somente leitura**; comandos por M, setpoints por MW (INT16). Escritas externas valem no próximo ciclo.
- **CLP sem alimentação → 0x0B**, como um gateway cujo equipamento não responde; Unit inexistente → 0x0A.
- **Bridge por imagem**: a aba envia, a cada mudança, todos os valores; o bridge responde leituras com ela e repassa escritas (com atualização otimista). O código de mapa e o modelo vivo são portáveis (`@quadrolab/modbus`) e rodam no Worker e no Node, idênticos nos modos bridge e headless.

## Consequências
- Leituras sem ida e volta ao navegador (rápidas); a latência de escrita é de 1–2 ciclos.
- Uma única fonte de verdade (a simulação no navegador); o bridge não tem regras.
- Página hospedada fora da máquina não alcança o bridge (CSP do navegador). Para Modbus, a interface roda localmente.
- Não há RTU. Se precisar, entra como outro transporte sobre o mesmo `ModbusDataModel`, via porta serial virtual.
