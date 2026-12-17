const canvas = document.querySelector('#game-canvas');
const ctx = canvas.getContext('2d');
const overlay = document.querySelector('#game-overlay');
const connectButton = document.querySelector('#connect-button');
const statusIndicator = document.querySelector('#status-indicator');
const statusLabel = document.querySelector('#status-label');
const connectionCopy = document.querySelector('#connection-copy');
const telemetryLabel = document.querySelector('#telemetry-label');
const rollValue = document.querySelector('#roll-value');
const pitchValue = document.querySelector('#pitch-value');
const attitudeDot = document.querySelector('#attitude-dot');
const scoreLabel = document.querySelector('#score');
const speedLabel = document.querySelector('#speed');
const bestScoreLabel = document.querySelector('#best-score');
const altitudeLabel = document.querySelector('#altitude-readout');
const overlayEyebrow = document.querySelector('#overlay-eyebrow');
const overlayTitle = document.querySelector('#overlay-title');
const overlayCopy = document.querySelector('#overlay-copy');
const startButton = document.querySelector('#start-button');

const WIDTH = 960;
const HEIGHT = 540;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const radiansToDegrees = (value) => value * (180 / Math.PI);
const random = (min, max) => min + Math.random() * (max - min);

let serialPort = null;
let serialReader = null;
let serialBuffer = '';
let latestAngles = null;
let neutralAngles = null;
let lastSensorAt = 0;
let lastFrameAt = 0;
let running = false;
let gameOver = false;
let elapsed = 0;
let score = 0;
let spawnTimer = 1.1;
let backgroundDrift = 0;
let highScore = Number(localStorage.getItem('voo-livre-recorde') || 0);
let plane = { x: 230, y: HEIGHT * 0.52, bank: 0 };
let obstacles = [];
let clouds = [];
const keys = new Set();

bestScoreLabel.textContent = String(highScore).padStart(4, '0');

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(WIDTH * dpr);
  canvas.height = Math.round(HEIGHT * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

function seedClouds() {
  clouds = Array.from({ length: 13 }, () => ({
    x: random(0, WIDTH),
    y: random(24, HEIGHT - 20),
    size: random(18, 50),
    speed: random(12, 38),
    alpha: random(0.06, 0.17),
  }));
}

function setConnection(connected, message) {
  statusIndicator.classList.toggle('connected', connected);
  statusLabel.textContent = connected ? 'ESP conectado' : 'Desconectado';
  connectionCopy.textContent = message;
  telemetryLabel.textContent = connected ? 'SINAL ATIVO' : 'AGUARDANDO';
  connectButton.innerHTML = connected
    ? '<span aria-hidden="true">×</span> Desconectar ESP'
    : '<span aria-hidden="true">⌁</span> Conectar ESP';
  connectButton.classList.toggle('is-disconnect', connected);
}

function parseMotionLine(line) {
  const cleanLine = line.trim();
  if (!cleanLine) return null;

  // Aceita tanto a saída atual do sketch ("Acel X:... Y:... Z:...") quanto CSV.
  const labeled = cleanLine.match(/Acel\s*X\s*:\s*(-?\d+)\s+Y\s*:\s*(-?\d+)\s+Z\s*:\s*(-?\d+)/i);
  let ax;
  let ay;
  let az;

  if (labeled) {
    [, ax, ay, az] = labeled;
    ax = Number(ax);
    ay = Number(ay);
    az = Number(az);
  } else if (cleanLine.startsWith('{')) {
    try {
      const data = JSON.parse(cleanLine);
      ax = Number(data.ax ?? data.Ax);
      ay = Number(data.ay ?? data.Ay);
      az = Number(data.az ?? data.Az);
    } catch {
      return null;
    }
  } else {
    const values = cleanLine.split(/[\s,;]+/).map(Number);
    if (values.length < 3 || !values.slice(0, 3).every(Number.isFinite)) return null;
    [ax, ay, az] = values;
  }

  if (![ax, ay, az].every(Number.isFinite)) return null;
  const roll = radiansToDegrees(Math.atan2(ay, az));
  const pitch = radiansToDegrees(Math.atan2(-ax, Math.sqrt(ay * ay + az * az)));
  return { roll, pitch };
}

function acceptMotionLine(line) {
  const angles = parseMotionLine(line);
  if (!angles) return;
  latestAngles = angles;
  lastSensorAt = performance.now();
  if (!neutralAngles) neutralAngles = { ...angles };
  updateInstrument();
}

async function readSerial(port) {
  const reader = port.readable.pipeThrough(new TextDecoderStream()).getReader();
  serialReader = reader;
  serialBuffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      serialBuffer += value;
      const lines = serialBuffer.split(/\r?\n/);
      serialBuffer = lines.pop() || '';
      for (const line of lines) acceptMotionLine(line);
    }
  } catch (error) {
    if (serialPort === port) {
      connectionCopy.textContent = `A leitura da serial foi interrompida: ${error.message || 'porta fechada'}.`;
    }
  } finally {
    reader.releaseLock();
    if (serialReader === reader) serialReader = null;
    if (serialPort === port) {
      serialPort = null;
      try { await port.close(); } catch { /* A porta pode já ter sido fechada pelo navegador. */ }
      setConnection(false, 'Conecte o ESP pela USB para começar.');
    }
  }
}

async function connectSerial() {
  if (!('serial' in navigator)) {
    setConnection(false, 'Use Chrome ou Edge em localhost para acessar a porta serial.');
    return;
  }

  try {
    serialPort = await navigator.serial.requestPort();
    await serialPort.open({ baudRate: 115200 });
    const port = serialPort;
    setConnection(true, 'ESP conectado. Se necessário, ajuste a posição e calibre.');
    void readSerial(port);
  } catch (error) {
    if (error.name === 'NotFoundError') return;
    serialPort = null;
    const message = error.message || '';
    if (/failed to open serial port|failed to execute .*serialport.*open/i.test(message)) {
      setConnection(false, 'A porta está ocupada. Feche o Monitor Serial/Plotter da Arduino IDE e outros terminais seriais; depois tente conectar novamente.');
    } else {
      setConnection(false, `Não foi possível conectar: ${message || 'verifique a porta e tente novamente.'}`);
    }
  }
}

async function disconnectSerial() {
  if (!serialReader) return;
  try { await serialReader.cancel(); } catch { /* O ESP pode ter sido removido. */ }
}

connectButton.addEventListener('click', () => {
  if (serialPort) void disconnectSerial();
  else void connectSerial();
});

document.querySelector('#calibrate-button').addEventListener('click', () => {
  if (!latestAngles || performance.now() - lastSensorAt > 1800) {
    connectionCopy.textContent = 'Conecte o ESP e aguarde os dados do sensor para calibrar.';
    return;
  }
  neutralAngles = { ...latestAngles };
  updateInstrument();
  connectionCopy.textContent = 'Posição neutra calibrada. Incline o sensor para pilotar.';
});

function currentTilt() {
  if (!latestAngles || performance.now() - lastSensorAt > 1800) return { roll: 0, pitch: 0 };
  return {
    roll: latestAngles.roll - (neutralAngles?.roll || 0),
    pitch: latestAngles.pitch - (neutralAngles?.pitch || 0),
  };
}

function updateInstrument() {
  const tilt = currentTilt();
  rollValue.textContent = `${Math.round(tilt.roll)}°`;
  pitchValue.textContent = `${Math.round(tilt.pitch)}°`;
  const x = 50 + clamp(tilt.roll / 35, -1, 1) * 31;
  const y = 50 + clamp(tilt.pitch / 30, -1, 1) * 31;
  attitudeDot.style.left = `${x}%`;
  attitudeDot.style.top = `${y}%`;
}

function controls() {
  const tilt = currentTilt();
  let x = clamp(tilt.roll / 32, -1, 1);
  let y = clamp(tilt.pitch / 28, -1, 1);
  if (Math.abs(x) < 0.07) x = 0;
  if (Math.abs(y) < 0.07) y = 0;

  let keyX = 0;
  let keyY = 0;
  if (keys.has('ArrowLeft') || keys.has('a')) keyX -= 1;
  if (keys.has('ArrowRight') || keys.has('d')) keyX += 1;
  if (keys.has('ArrowUp') || keys.has('w')) keyY -= 1;
  if (keys.has('ArrowDown') || keys.has('s')) keyY += 1;
  if (keyX || keyY) return { x: clamp(keyX, -1, 1), y: clamp(keyY, -1, 1) };
  return { x, y };
}

window.addEventListener('keydown', (event) => {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(key)) event.preventDefault();
  keys.add(key);
  if (key === ' ' && !running) startGame();
});
window.addEventListener('keyup', (event) => {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  keys.delete(key);
});
window.addEventListener('blur', () => keys.clear());

function resetGame() {
  running = false;
  gameOver = false;
  elapsed = 0;
  score = 0;
  spawnTimer = 1.1;
  plane = { x: 230, y: HEIGHT * 0.52, bank: 0 };
  obstacles = [];
  scoreLabel.textContent = '0000';
  speedLabel.innerHTML = '0 <small>km/h</small>';
  altitudeLabel.textContent = '1200';
  overlayEyebrow.textContent = 'PRONTO PARA DECOLAR?';
  overlayTitle.textContent = 'Vamos voar.';
  overlayCopy.textContent = 'Conecte o ESP ou use as setas do teclado. Desvie das nuvens escuras e vá o mais longe que puder.';
  startButton.innerHTML = 'Iniciar voo <span aria-hidden="true">→</span>';
  overlay.classList.remove('hidden');
  draw();
}

function startGame() {
  if (running) return;
  if (gameOver) resetGame();
  running = true;
  gameOver = false;
  lastFrameAt = performance.now();
  overlay.classList.add('hidden');
  requestAnimationFrame(frame);
}

function endGame() {
  running = false;
  gameOver = true;
  score = Math.floor(score);
  scoreLabel.textContent = String(score).padStart(4, '0');
  if (score > highScore) {
    highScore = score;
    localStorage.setItem('voo-livre-recorde', String(highScore));
    bestScoreLabel.textContent = String(highScore).padStart(4, '0');
  }
  overlayEyebrow.textContent = 'FIM DE VOO';
  overlayTitle.textContent = 'Boa tentativa!';
  overlayCopy.textContent = `Você percorreu ${String(score).padStart(4, '0')} metros. Calibre o sensor e tente superar seu recorde.`;
  startButton.innerHTML = 'Voar de novo <span aria-hidden="true">↻</span>';
  overlay.classList.remove('hidden');
}

startButton.addEventListener('click', startGame);
document.querySelector('#reset-button').addEventListener('click', resetGame);

function spawnObstacle() {
  const radius = random(30, 48);
  obstacles.push({ x: WIDTH + radius, y: random(82, HEIGHT - 70), radius, passed: false, seed: Math.random() * 100 });
}

function frame(now) {
  if (!running) return;
  const dt = Math.min((now - lastFrameAt) / 1000, 0.045);
  lastFrameAt = now;
  elapsed += dt;
  backgroundDrift += dt;

  const input = controls();
  plane.x = clamp(plane.x + input.x * 350 * dt, 76, WIDTH - 94);
  plane.y = clamp(plane.y + input.y * 300 * dt, 62, HEIGHT - 65);
  plane.bank += ((input.x * 0.36) - plane.bank) * Math.min(1, dt * 5);

  const flightSpeed = 220 + Math.min(150, elapsed * 3.4);
  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnObstacle();
    spawnTimer = random(1.05, 1.65) * Math.max(.68, 1 - elapsed / 100);
  }

  for (const cloud of clouds) {
    cloud.x -= (cloud.speed + flightSpeed * 0.08) * dt;
    if (cloud.x < -cloud.size * 2) {
      cloud.x = WIDTH + cloud.size;
      cloud.y = random(24, HEIGHT - 20);
    }
  }

  for (const obstacle of obstacles) {
    obstacle.x -= flightSpeed * dt;
    const dx = plane.x - obstacle.x;
    const dy = plane.y - obstacle.y;
    if (Math.hypot(dx, dy) < obstacle.radius * 0.76 + 19) {
      endGame();
      draw();
      return;
    }
    if (!obstacle.passed && obstacle.x + obstacle.radius < plane.x) {
      obstacle.passed = true;
      score += 100;
    }
  }
  obstacles = obstacles.filter((obstacle) => obstacle.x > -obstacle.radius * 2);

  score += dt * 12;
  const shownScore = Math.floor(score);
  scoreLabel.textContent = String(shownScore).padStart(4, '0');
  speedLabel.innerHTML = `${Math.round(flightSpeed * 1.15)} <small>km/h</small>`;
  altitudeLabel.textContent = String(Math.round(1200 + (HEIGHT * .52 - plane.y) * 2.3));
  updateInstrument();
  draw();
  requestAnimationFrame(frame);
}

function drawCloudShape(x, y, size, color, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x - size * .35, y + size * .05, size * .4, size * .25, 0, 0, Math.PI * 2);
  ctx.ellipse(x, y - size * .1, size * .48, size * .34, 0, 0, Math.PI * 2);
  ctx.ellipse(x + size * .37, y + size * .04, size * .36, size * .23, 0, 0, Math.PI * 2);
  ctx.ellipse(x, y + size * .13, size * .69, size * .2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawObstacle(obstacle) {
  const { x, y, radius } = obstacle;
  const pulse = Math.sin(backgroundDrift * 4 + obstacle.seed) * 2;
  ctx.save();
  ctx.shadowColor = 'rgba(13, 28, 45, .65)';
  ctx.shadowBlur = 24;
  drawCloudShape(x, y + 3, radius * 1.45, '#203748');
  ctx.restore();
  drawCloudShape(x, y + pulse, radius, '#3c5969');
  drawCloudShape(x - radius * .12, y - radius * .22 + pulse, radius * .68, '#506b78', .92);
  ctx.save();
  ctx.strokeStyle = 'rgba(124, 218, 215, .36)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 3, y + 4 + pulse);
  ctx.lineTo(x - 5, y + radius * .31 + pulse);
  ctx.lineTo(x + 2, y + radius * .25 + pulse);
  ctx.lineTo(x - 4, y + radius * .57 + pulse);
  ctx.stroke();
  ctx.restore();
}

function drawPlane() {
  ctx.save();
  ctx.translate(plane.x, plane.y);
  ctx.rotate(plane.bank);
  ctx.shadowColor = 'rgba(0, 19, 30, .45)';
  ctx.shadowBlur = 17;
  ctx.shadowOffsetY = 7;
  ctx.fillStyle = '#d9f1eb';
  ctx.strokeStyle = 'rgba(66, 171, 155, .8)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(37, 0);
  ctx.quadraticCurveTo(31, -5, 17, -7);
  ctx.lineTo(-7, -30);
  ctx.quadraticCurveTo(-12, -34, -12, -27);
  ctx.lineTo(-7, -7);
  ctx.lineTo(-25, -9);
  ctx.lineTo(-34, -18);
  ctx.quadraticCurveTo(-39, -20, -37, -13);
  ctx.lineTo(-29, 0);
  ctx.lineTo(-37, 13);
  ctx.quadraticCurveTo(-39, 20, -34, 18);
  ctx.lineTo(-25, 9);
  ctx.lineTo(-7, 7);
  ctx.lineTo(-12, 27);
  ctx.quadraticCurveTo(-12, 34, -7, 30);
  ctx.lineTo(17, 7);
  ctx.quadraticCurveTo(31, 5, 37, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#73ddbd';
  ctx.beginPath();
  ctx.ellipse(8, 0, 12, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function draw() {
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  sky.addColorStop(0, '#28617a');
  sky.addColorStop(.56, '#4c8fa0');
  sky.addColorStop(1, '#a0bfb0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const sunGlow = ctx.createRadialGradient(730, 95, 8, 730, 95, 180);
  sunGlow.addColorStop(0, 'rgba(255, 232, 177, .3)');
  sunGlow.addColorStop(1, 'rgba(255, 232, 177, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(520, 0, 410, 280);
  ctx.fillStyle = 'rgba(255, 233, 190, .7)';
  ctx.beginPath();
  ctx.arc(730, 95, 25, 0, Math.PI * 2);
  ctx.fill();

  for (const cloud of clouds) drawCloudShape(cloud.x, cloud.y, cloud.size, '#e8f3ec', cloud.alpha);

  ctx.save();
  ctx.strokeStyle = 'rgba(224, 243, 233, .12)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 7; i++) {
    const y = 96 + i * 61;
    ctx.beginPath();
    ctx.moveTo(0, y + Math.sin(backgroundDrift * .5 + i) * 4);
    ctx.lineTo(WIDTH, y);
    ctx.stroke();
  }
  ctx.restore();

  const haze = ctx.createLinearGradient(0, HEIGHT * .68, 0, HEIGHT);
  haze.addColorStop(0, 'rgba(213, 223, 199, 0)');
  haze.addColorStop(1, 'rgba(209, 214, 186, .32)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, HEIGHT * .62, WIDTH, HEIGHT * .38);

  for (const obstacle of obstacles) drawObstacle(obstacle);
  drawPlane();

  ctx.fillStyle = 'rgba(7, 24, 35, .1)';
  ctx.fillRect(0, 0, WIDTH, 5);
}

seedClouds();
resizeCanvas();
updateInstrument();
window.addEventListener('resize', resizeCanvas);
if ('serial' in navigator) {
  navigator.serial.addEventListener('disconnect', () => {
    if (serialReader) void serialReader.cancel();
  });
} else {
  connectionCopy.textContent = 'A serial funciona no Chrome ou Edge, em localhost.';
}
