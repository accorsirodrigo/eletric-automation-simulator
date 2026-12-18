// Eco serial: devolve o que receber, em maiúsculas. Liga D13 ao receber "1" e desliga com "0".
void setup() {
  Serial.begin(9600);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println("QuadroLab pronto");
}

void loop() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '1') digitalWrite(LED_BUILTIN, HIGH);
    if (c == '0') digitalWrite(LED_BUILTIN, LOW);
    Serial.write(toupper(c));
  }
}
