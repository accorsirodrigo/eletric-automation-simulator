// Botão entre D2 e GND (pull-up interno): pressionado acende D13 e liga D7.
void setup() {
  pinMode(2, INPUT_PULLUP);
  pinMode(LED_BUILTIN, OUTPUT);
  pinMode(7, OUTPUT);
}

void loop() {
  bool pressionado = digitalRead(2) == LOW;
  digitalWrite(LED_BUILTIN, pressionado ? HIGH : LOW);
  digitalWrite(7, pressionado ? HIGH : LOW);
}
