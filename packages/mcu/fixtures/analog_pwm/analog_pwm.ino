// Potenciômetro/sensor 0–5 V em A0 controla o brilho (PWM) em D9 e manda o valor pela serial.
void setup() {
  Serial.begin(9600);
}

void loop() {
  int leitura = analogRead(A0);        // 0..1023
  analogWrite(9, leitura / 4);         // 0..255
  Serial.print("A0=");
  Serial.println(leitura);
  delay(200);
}
