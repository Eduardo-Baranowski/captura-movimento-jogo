# Voo Livre

Jogo de avião controlado pelo MPU6050 ligado ao ESP. A página lê pela Web Serial os valores `Acel X/Y/Z` que o sketch já imprime a 115200 baud.

## Abrir o jogo

Na pasta do projeto, inicie um servidor local:

```sh
python3 -m http.server 8000
```

Abra `http://localhost:8000` no Chrome ou Edge, conecte o ESP pela USB e clique em **Conectar ESP**. Selecione a porta do ESP. Feche o Monitor Serial da Arduino IDE antes de conectar, pois só um programa pode usar a porta por vez.

Com o sensor parado na posição de voo, clique em **Calibrar posição neutra**. Incline para os lados para virar e para frente/trás para subir ou descer. As setas ou as teclas WASD também controlam o avião.

O navegador precisa oferecer a API Web Serial; a conexão funciona em `localhost` ou em uma página servida por HTTPS.
