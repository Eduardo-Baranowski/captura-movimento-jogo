#include <Wire.h>

const int MPU = 0x68;
int16_t ax, ay, az, gx, gy, gz;

void setup() {
  Serial.begin(115200);
  Wire.begin(D2, D1);  // SDA = D2, SCL = D1

  Wire.beginTransmission(MPU);
  Wire.write(0x6B);
  Wire.write(0);  // acorda o sensor
  if (Wire.endTransmission(true) != 0) {
    Serial.println("MPU6050 nao encontrado! Confira SDA/SCL e alimentacao.");
  } else {
    Serial.println("MPU6050 OK!");
  }
}

void loop() {
  Wire.beginTransmission(MPU);
  Wire.write(0x3B);
  Wire.endTransmission(false);
  Wire.requestFrom(MPU, 14, true);

  ax = Wire.read() << 8 | Wire.read();
  ay = Wire.read() << 8 | Wire.read();
  az = Wire.read() << 8 | Wire.read();
  Wire.read(); Wire.read();  // pula temperatura
  gx = Wire.read() << 8 | Wire.read();
  gy = Wire.read() << 8 | Wire.read();
  gz = Wire.read() << 8 | Wire.read();

  Serial.print("Acel X:"); Serial.print(ax);
  Serial.print(" Y:"); Serial.print(ay);
  Serial.print(" Z:"); Serial.print(az);
  Serial.print(" | Giro X:"); Serial.print(gx);
  Serial.print(" Y:"); Serial.print(gy);
  Serial.print(" Z:"); Serial.println(gz);

  delay(200);
}