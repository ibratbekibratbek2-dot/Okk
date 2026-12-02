import { HandLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

const video = document.getElementById("webcam");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const statusEl = document.getElementById("status");

// 1. Встроенные фигуры (аналог cube.txt и pyramid.txt)
const shapes = [
  {
    name: "cube.txt",
    vertices: [
      [-50, -50, -50], [50, -50, -50], [50, 50, -50], [-50, 50, -50],
      [-50, -50, 50],  [50, -50, 50],  [50, 50, 50],  [-50, 50, 50],
    ],
    edges: [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ],
  },
  {
    name: "pyramid.txt",
    vertices: [
      [0, -60, 0],
      [-50, 40, -50],
      [50, 40, -50],
      [50, 40, 50],
      [-50, 40, 50],
    ],
    edges: [
      [0, 1], [0, 2], [0, 3], [0, 4],
      [1, 2], [2, 3], [3, 4], [4, 1],
    ],
  },
];

let currentShapeIndex = 0;
let angleX = 0.0;
let angleY = 0.0;
const speedX = 0.015;
const speedY = 0.02;
let prevPinch = false;
let handLandmarker = null;

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// 2. Инициализация MediaPipe HandLandmarker
async function initMediaPipe() {
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
  );
  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      delegate: "GPU",
    },
    runningMode: "VIDEO",
    numHands: 1,
  });
}

// 3. Запуск камеры
async function initCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user" },
    audio: false,
  });
  video.srcObject = stream;
  await new Promise((resolve) => {
    video.onloadedmetadata = () => resolve();
  });
  await video.play();
}

// Умножение матрицы 3x3 на вектор [x, y, z]
function matMulVec3(m, v) {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}

let lastVideoTime = -1;

function renderLoop() {
  const w = canvas.width;
  const h = canvas.height;

  // Зеркальный вывод кадра с камеры
  ctx.save();
  ctx.scale(-1, 1);
  ctx.drawImage(video, -w, 0, w, h);
  ctx.restore();

  let cx = w / 2;
  let cy = h / 2;
  let scale = 1.0;

  if (handLandmarker && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const results = handLandmarker.detectForVideo(video, performance.now());

    if (results.landmarks && results.landmarks.length > 0) {
      const lm = results.landmarks[0];
      const wrist = lm[0];
      const middleTip = lm[12];
      const indexTip = lm[8];
      const thumbTip = lm[4];

      // Позиция указательного пальца (с учётом зеркала по X)
      cx = (1 - indexTip.x) * w;
      cy = indexTip.y * h;

      // Масштаб по размеру руки
      const handSize = Math.hypot(middleTip.x - wrist.x, middleTip.y - wrist.y);
      scale = handSize * 3.5;

      // Щипок (большой + указательный палец) для смены фигуры
      const distance = Math.hypot(indexTip.x - thumbTip.x, indexTip.y - thumbTip.y);
      const isPinch = distance < 0.05;

      if (isPinch && !prevPinch) {
        currentShapeIndex = (currentShapeIndex + 1) % shapes.length;
        console.log("Shakl o'zgardi:", shapes[currentShapeIndex].name);
      }
      prevPinch = isPinch;
    }
  }

  angleX += speedX;
  angleY += speedY;

  const cosX = Math.cos(angleX), sinX = Math.sin(angleX);
  const cosY = Math.cos(angleY), sinY = Math.sin(angleY);

  const Rx = [
    [1, 0, 0],
    [0, cosX, -sinX],
    [0, sinX, cosX],
  ];
  const Ry = [
    [cosY, 0, sinY],
    [0, 1, 0],
    [-sinY, 0, cosY],
  ];

  const shape = shapes[currentShapeIndex];
  const projectedPoints = shape.vertices.map((v) => {
    const scaled = [v[0] * scale, v[1] * scale, v[2] * scale];
    const rotX = matMulVec3(Rx, scaled);
    const rotXY = matMulVec3(Ry, rotX);
    return [cx + rotXY[0], cy + rotXY[1]];
  });

  // Рёбра
  ctx.strokeStyle = "rgb(255, 255, 0)";
  ctx.lineWidth = 2;
  for (const [i, j] of shape.edges) {
    if (i < projectedPoints.length && j < projectedPoints.length) {
      const [x1, y1] = projectedPoints[i];
      const [x2, y2] = projectedPoints[j];
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }

  // Вершины
  ctx.fillStyle = "rgb(255, 0, 0)";
  for (const [px, py] of projectedPoints) {
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Текст на холсте
  ctx.fillStyle = "rgb(0, 255, 0)";
  ctx.font = "24px sans-serif";
  ctx.fillText(`Shakl: ${shape.name}`, 20, 50);

  ctx.fillStyle = "#fff";
  ctx.font = "16px sans-serif";
  ctx.fillText("Almashtirish uchun: Bosh va ko'rsatkich barmog'ini tekkizing", 20, h - 20);

  requestAnimationFrame(renderLoop);
}

(async () => {
  try {
    await initMediaPipe();
    await initCamera();
    statusEl.style.display = "none";
    renderLoop();
  } catch (err) {
    statusEl.textContent = "Ошибка: " + err.message;
    console.error(err);
  }
})();