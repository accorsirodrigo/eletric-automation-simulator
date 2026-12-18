// Módulo relé ativo em nível baixo no D8: LOW liga o relé. Alterna a cada 2 s.
// Começa com HIGH para o relé não "piscar" na partida.
void setup() {
  digitalWrite(8, HIGH);
  pinMode(8, OUTPUT);
}

void loop() {
  digitalWrite(8, LOW);   // relé ligado
  delay(2000);
  digitalWrite(8, HIGH);  // relé desligado
  delay(2000);
}
