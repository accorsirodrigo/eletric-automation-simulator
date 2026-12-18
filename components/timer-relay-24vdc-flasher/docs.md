# Relé pisca-pisca 24 Vcc (temporizador cíclico)

Relé temporizador **cíclico**: enquanto a bobina A1-A2 está energizada, o contato comuta sozinho —
fechado pelo tempo ajustado, aberto pelo mesmo tempo — começando fechado. Ao desenergizar, volta ao repouso na hora.

| Borne | Função |
|---|---|
| A1 / A2 | bobina 24 Vcc |
| 15 | comum |
| 18 | NA: fecha na fase "ligado" do ciclo |
| 16 | NF: abre na fase "ligado" do ciclo |

- **Tempo:** slider "Meio período" (0,2–10 s); o período completo é o dobro (ex.: 1 s → pisca a 0,5 Hz).
- **Uso típico:** sinaleiro de alarme piscando, buzina intermitente. Combine com o contato de falha
  (ex.: relé térmico) para piscar só em defeito.
- Tempo virtual da simulação (behavior `timer` com `mode: "cycle"`), determinístico.
