const canvas = document.getElementById('walkerCanvas');
const ctx = canvas.getContext('2d');
const jsonInput = document.getElementById('jsonInput');
const channelHandleInput = document.getElementById('channelHandle');
const secondsInput = document.getElementById('secondsInput');
const btnPreview = document.getElementById('btnPreview');
const btnStartBatch = document.getElementById('btnStartBatch');
const batchCounter = document.getElementById('batchCounter');
const batchPercent = document.getElementById('batchPercent');
const batchProgressBar = document.getElementById('batchProgressBar');
const recBadge = document.getElementById('recBadge');

let isBatchRunning = false;
let sharedAudioCtx = null;
let sharedDest = null;

const BIOMAS = {
  cyber: {
    skyTop: '#060918',
    skyBot: '#131c3a',
    moon: '#38bdf8',
    mountain1: '#0f172a',
    mountain2: '#1e293b',
    ground: '#090d1a',
    line: '#38bdf8',
    suit: '#f8fafc',
    visor: '#38bdf8'
  },
  mars: {
    skyTop: '#160606',
    skyBot: '#3b110c',
    moon: '#fb923c',
    mountain1: '#270b08',
    mountain2: '#45150f',
    ground: '#1a0705',
    line: '#f97316',
    suit: '#fef3c7',
    visor: '#f97316'
  },
  forest: {
    skyTop: '#04120c',
    skyBot: '#0d2e20',
    moon: '#a7f3d0',
    mountain1: '#071f15',
    mountain2: '#103b29',
    ground: '#051710',
    line: '#34d399',
    suit: '#ecfdf5',
    visor: '#10b981'
  }
};

let currentEpisode = {
  titulo: "DÍA 1: CAMINANDO HASTA ENCONTRAR EL TESORO",
  bioma: "cyber",
  objetos: [
    { icono: "💎", nombre: "Gema Estelar", puntos: "+100" },
    { icono: "🧪", nombre: "Poción Rara", puntos: "+250" },
    { icono: "👑", nombre: "Corona Perdida", puntos: "+1000" }
  ]
};

// Estrellas fijas
const stars = Array.from({ length: 65 }, () => ({
  x: Math.random() * 1920,
  y: Math.random() * 620,
  r: 1.5 + Math.random() * 2.5,
  twinkle: Math.random() * Math.PI * 2
}));

let world = null;

function inicializarMundo(ep) {
  currentEpisode = ep;
  const duracionSeg = Math.max(8, Number(secondsInput.value) || 12);
  const listaObjs = Array.isArray(ep.objetos) && ep.objetos.length
    ? ep.objetos
    : [{ icono: "💎", nombre: "Gema", puntos: "+100" }];

  // Distribuir los objetos a lo largo del recorrido para que los encuentre todos antes de terminar el video
  const walkSpeed = 420; // píxeles por segundo
  const items = listaObjs.map((obj, idx) => {
    const tiempoEncuentro = ((idx + 1) / (listaObjs.length + 0.6)) * (duracionSeg - 1.2);
    return {
      ...obj,
      x: 460 + tiempoEncuentro * walkSpeed,
      collected: false,
      bobOffset: idx * 1.5
    };
  });

  world = {
    startTime: performance.now(),
    walkSpeed,
    distance: 0,
    items,
    popups: [],
    sparks: [],
    collectedCount: 0,
    lastStepIndex: -1
  };
}

inicializarMundo(currentEpisode);

function asegurarAudioContext() {
  if (!sharedAudioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    sharedAudioCtx = new AudioCtx();
    sharedDest = sharedAudioCtx.createMediaStreamDestination();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume();
  }
}

// Sonido suave de pisada al caminar
function tocarPaso(stepIndex) {
  if (!sharedAudioCtx) return;
  if (sharedAudioCtx.state === 'suspended') sharedAudioCtx.resume();

  const now = sharedAudioCtx.currentTime;
  const osc = sharedAudioCtx.createOscillator();
  const gain = sharedAudioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(stepIndex % 2 === 0 ? 135 : 115, now);
  osc.frequency.exponentialRampToValueAtTime(55, now + 0.08);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.07, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

  osc.connect(gain);
  gain.connect(sharedDest);
  if (!isBatchRunning) gain.connect(sharedAudioCtx.destination);

  osc.start(now);
  osc.stop(now + 0.1);
}

// Sonido retro satisfactorio al recoger un objeto
function tocarObjetoRecogido(comboIndex) {
  if (!sharedAudioCtx) return;
  if (sharedAudioCtx.state === 'suspended') sharedAudioCtx.resume();

  const now = sharedAudioCtx.currentTime;
  const base = 523.25 * Math.pow(1.12, comboIndex); // Sube de tono con cada objeto
  [base, base * 1.25, base * 1.5].forEach((freq, idx) => {
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    const t = now + idx * 0.055;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(0.2, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);

    osc.connect(gain);
    gain.connect(sharedDest);
    if (!isBatchRunning) gain.connect(sharedAudioCtx.destination);

    osc.start(t);
    osc.stop(t + 0.38);
  });
}

function crearExplosion(x, y, color) {
  for (let i = 0; i < 28; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 2.5 + Math.random() * 8.5;
    world.sparks.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 2,
      r: 3 + Math.random() * 5,
      color,
      life: 1
    });
  }
}

// Personaje original: "Astro-Bot" explorador con piernas y brazos articulados
function dibujarExplorador(ctx, x, groundY, timeSec, theme) {
  const cycle = timeSec * 9.5; // Ritmo de caminata
  const bounce = Math.abs(Math.sin(cycle)) * 14;
  const legAngle = Math.sin(cycle) * 0.55;
  const armAngle = -Math.sin(cycle) * 0.48;

  ctx.save();
  ctx.translate(x, groundY - bounce);

  // Sombra proyectada en el suelo
  ctx.save();
  ctx.translate(0, bounce);
  ctx.beginPath();
  ctx.ellipse(0, 6, 46 - bounce * 0.6, 10, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fill();
  ctx.restore();

  // Pierna trasera
  ctx.save();
  ctx.translate(-6, -42);
  ctx.rotate(-legAngle);
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.roundRect(-10, 0, 20, 42, 10);
  ctx.fill();
  ctx.restore();

  // Mochila propulsora luminosa
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.roundRect(-48, -112, 26, 56, 10);
  ctx.fill();
  ctx.fillStyle = theme.line;
  ctx.beginPath();
  ctx.arc(-35, -72, 6 + Math.sin(timeSec * 15) * 2, 0, Math.PI * 2);
  ctx.fill();

  // Cuerpo / Traje espacial
  ctx.fillStyle = theme.suit;
  ctx.beginPath();
  ctx.roundRect(-28, -115, 56, 74, 22);
  ctx.fill();

  // Pierna delantera
  ctx.save();
  ctx.translate(6, -42);
  ctx.rotate(legAngle);
  ctx.fillStyle = theme.suit;
  ctx.beginPath();
  ctx.roundRect(-10, 0, 20, 42, 10);
  ctx.fill();
  ctx.fillStyle = theme.line;
  ctx.beginPath();
  ctx.roundRect(-10, 30, 24, 12, 6);
  ctx.fill();
  ctx.restore();

  // Brazo delantero
  ctx.save();
  ctx.translate(4, -96);
  ctx.rotate(armAngle);
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.roundRect(-8, 0, 16, 36, 8);
  ctx.fill();
  ctx.restore();

  // Cabeza / Casco de explorador
  ctx.save();
  ctx.translate(2, -148);
  ctx.rotate(Math.sin(cycle * 0.5) * 0.05);

  // Antena superior con luz
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-6, -34);
  ctx.lineTo(-14, -56);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(-14, -58, 8, 0, Math.PI * 2);
  ctx.fillStyle = theme.line;
  ctx.shadowColor = theme.line;
  ctx.shadowBlur = 15;
  ctx.fill();
  ctx.shadowBlur = 0;

  // Casco redondo
  ctx.beginPath();
  ctx.arc(0, 0, 38, 0, Math.PI * 2);
  ctx.fillStyle = theme.suit;
  ctx.fill();

  // Visor digital brillante con ojitos felices
  ctx.fillStyle = '#090d16';
  ctx.beginPath();
  ctx.roundRect(-10, -18, 44, 32, 14);
  ctx.fill();

  ctx.fillStyle = theme.visor;
  ctx.shadowColor = theme.visor;
  ctx.shadowBlur = 12;
  // Ojos curvos expresivos (^ ^)
  ctx.lineWidth = 4;
  ctx.strokeStyle = theme.visor;
  ctx.beginPath();
  ctx.arc(4, -2, 6, Math.PI, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(22, -2, 6, Math.PI, 0);
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.restore();
  ctx.restore();
}

function dibujarMontanas(ctx, offset, baseY, color, heightScale) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, baseY);
  const step = 240;
  const startIdx = Math.floor(offset / step) - 1;
  for (let i = startIdx; i < startIdx + 11; i++) {
    const x = i * step - offset;
    const peakH = ((Math.abs(Math.sin(i * 1.7)) * 160) + 90) * heightScale;
    ctx.lineTo(x + step * 0.5, baseY - peakH);
    ctx.lineTo(x + step, baseY);
  }
  ctx.lineTo(1920, baseY);
  ctx.closePath();
  ctx.fill();
}

function renderLoop(now) {
  const duracionSeg = Math.max(8, Number(secondsInput.value) || 12);
  const elapsed = (now - world.startTime) / 1000;

  if (!isBatchRunning && elapsed >= duracionSeg) {
    inicializarMundo(currentEpisode);
    return requestAnimationFrame(renderLoop);
  }

  const theme = BIOMAS[currentEpisode.bioma] || BIOMAS.cyber;
  world.distance = elapsed * world.walkSpeed;

  // Sonido sincronizado de pisadas
  const stepIndex = Math.floor(elapsed * 3.0);
  if (stepIndex > world.lastStepIndex) {
    world.lastStepIndex = stepIndex;
    tocarPaso(stepIndex);
  }

  // 1. Cielo degradado
  const sky = ctx.createLinearGradient(0, 0, 0, 820);
  sky.addColorStop(0, theme.skyTop);
  sky.addColorStop(1, theme.skyBot);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1920, 1080);

  // 2. Estrellas parpadeantes
  stars.forEach(s => {
    const alpha = 0.35 + Math.sin(elapsed * 3 + s.twinkle) * 0.3;
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  });

  // 3. Luna / Planeta gigante en el horizonte
  ctx.save();
  ctx.beginPath();
  ctx.arc(1520, 260, 110, 0, Math.PI * 2);
  ctx.fillStyle = theme.moon;
  ctx.globalAlpha = 0.22;
  ctx.shadowColor = theme.moon;
  ctx.shadowBlur = 45;
  ctx.fill();
  ctx.restore();

  // 4. Montañas en parallax (2 capas a distinta velocidad)
  const groundY = 820;
  dibujarMontanas(ctx, world.distance * 0.15, groundY, theme.mountain1, 1.25);
  dibujarMontanas(ctx, world.distance * 0.35, groundY, theme.mountain2, 0.85);

  // 5. Suelo infinito con perspectiva y línea brillante
  ctx.fillStyle = theme.ground;
  ctx.fillRect(0, groundY, 1920, 1080 - groundY);

  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 5;
  ctx.shadowColor = theme.line;
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(1920, groundY);
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Líneas móviles en el piso para dar sensación real de avance
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 3;
  const tileSpacing = 140;
  const floorOffset = world.distance % tileSpacing;
  for (let x = -floorOffset; x < 1920; x += tileSpacing) {
    ctx.beginPath();
    ctx.moveTo(x, groundY);
    ctx.lineTo(x - 90, 1080);
    ctx.stroke();
  }

  // 6. Objetos en el camino
  const charX = 460;
  world.items.forEach(item => {
    if (item.collected) return;
    const screenX = item.x - world.distance + charX;
    const floatY = groundY - 75 + Math.sin(elapsed * 4 + item.bobOffset) * 14;

    // Aura luminosa del objeto
    ctx.save();
    ctx.beginPath();
    ctx.arc(screenX, floatY, 46, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.shadowColor = theme.line;
    ctx.shadowBlur = 20;
    ctx.fill();
    ctx.restore();

    // Emoji / Icono del objeto
    ctx.font = '68px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.icono || '💎', screenX, floatY);

    // Etiqueta del objeto
    ctx.font = '700 22px sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(item.nombre || '', screenX, floatY - 58);

    // Colisión con el personaje
    if (screenX <= charX + 45) {
      item.collected = true;
      world.collectedCount++;
      tocarObjetoRecogido(world.collectedCount);
      crearExplosion(charX + 20, floatY, theme.line);
      world.popups.push({
        x: charX + 20,
        y: floatY - 40,
        text: `${item.nombre} (${item.puntos})`,
        life: 1
      });
    }
  });

  // 7. Dibujar nuestro personaje caminando
  dibujarExplorador(ctx, charX, groundY, elapsed, theme);

  // 8. Partículas y textos flotantes al recoger objetos
  world.sparks.forEach(s => {
    s.x += s.vx;
    s.y += s.vy;
    s.vy += 0.25;
    s.life -= 0.028;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fillStyle = s.color;
    ctx.globalAlpha = Math.max(0, s.life);
    ctx.fill();
  });
  ctx.globalAlpha = 1;
  world.sparks = world.sparks.filter(s => s.life > 0);

  world.popups.forEach(p => {
    p.y -= 1.6;
    p.life -= 0.018;
    ctx.font = '900 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = `rgba(250, 204, 21, ${Math.max(0, p.life)})`;
    ctx.fillText(p.text, p.x, p.y);
  });
  world.popups = world.popups.filter(p => p.life > 0);

  // 9. HUD Superior (Título, Distancia en metros, Objetos encontrados y Marca)
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.beginPath();
  ctx.roundRect(45, 40, 1830, 95, 20);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme.line;
  ctx.font = '900 32px sans-serif';
  ctx.fillText((currentEpisode.titulo || 'CAMINATA INFINITA').toUpperCase(), 80, 88);

  const metros = Math.floor(world.distance / 35);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 30px sans-serif';
  ctx.fillText(`👣 ${metros}m   |   🎒 ${world.collectedCount}/${world.items.length}   |   ${channelHandleInput.value || '@AstroWalkerTV'}`, 1840, 88);

  // Pie de pantalla
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(248, 250, 252, 0.75)';
  ctx.font = '700 30px sans-serif';
  ctx.fillText('¿Qué objeto debería encontrar mañana? Comenta 👇', 960, 1020);

  requestAnimationFrame(renderLoop);
}
requestAnimationFrame(renderLoop);

function obtenerLista() {
  try {
    const data = JSON.parse(jsonInput.value.trim());
    if (!Array.isArray(data) || data.length === 0) return null;
    return data;
  } catch (e) {
    return null;
  }
}

btnPreview.addEventListener('click', () => {
  const lista = obtenerLista();
  if (!lista) return alert('Revisa el formato JSON.');
  asegurarAudioContext();
  inicializarMundo(lista[0]);
});

function grabarVideoIndividual(ep, duracionSeg) {
  return new Promise((resolve) => {
    inicializarMundo(ep);

    const videoStream = canvas.captureStream(30);
    const combined = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...sharedDest.stream.getAudioTracks()
    ]);

    const mimeType = MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm';
    const extension = mimeType === 'video/mp4' ? 'mp4' : 'webm';

    const recorder = new MediaRecorder(combined, {
      mimeType: mimeType,
      videoBitsPerSecond: 5500000
    });

    const chunks = [];
    let finalizado = false;

    const terminarGrabacion = () => {
      if (finalizado) return;
      finalizado = true;
      resolve({ blob: new Blob(chunks, { type: mimeType }), extension });
    };

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onstop = terminarGrabacion;
    recorder.onerror = terminarGrabacion;
    recorder.start(1000);

    setTimeout(() => {
      if (recorder.state !== 'inactive') {
        try { recorder.stop(); } catch (e) { terminarGrabacion(); }
      }
    }, duracionSeg * 1000);

    setTimeout(terminarGrabacion, (duracionSeg + 1.5) * 1000);
  });
}

btnStartBatch.addEventListener('click', async () => {
  if (isBatchRunning) return;
  const lista = obtenerLista();
  if (!lista) return alert('Error en el JSON. Verifica comas y comillas.');

  asegurarAudioContext();

  isBatchRunning = true;
  btnStartBatch.disabled = true;
  btnPreview.disabled = true;
  recBadge.classList.remove('hidden');

  const duracionSeg = Math.max(8, Number(secondsInput.value) || 12);
  const zip = new JSZip();

  for (let i = 0; i < lista.length; i++) {
    const porcentaje = Math.round((i / lista.length) * 100);
    batchCounter.textContent = `Grabando episodio ${i + 1} de ${lista.length}...`;
    batchPercent.textContent = `${porcentaje}%`;
    batchProgressBar.style.width = `${porcentaje}%`;

    const { blob, extension } = await grabarVideoIndividual(lista[i], duracionSeg);
    const nombreLimpio = (lista[i].bioma || `Dia_${i + 1}`).replace(/[^a-zA-Z0-9]/g, '_');
    zip.file(`Walker_Dia_${i + 1}_${nombreLimpio}.${extension}`, blob);

    await new Promise(r => setTimeout(r, 250));
  }

  batchCounter.textContent = 'Empaquetando ZIP...';
  batchPercent.textContent = '99%';
  batchProgressBar.style.width = '99%';

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Lote_Infinite_Walker_${lista.length}_Videos.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  batchCounter.textContent = `¡Listo! ZIP con ${lista.length} episodios descargado`;
  batchPercent.textContent = '100%';
  batchProgressBar.style.width = '100%';
  isBatchRunning = false;
  btnStartBatch.disabled = false;
  btnPreview.disabled = false;
  recBadge.classList.add('hidden');
});

// --- MODO LIVE: TOCA EL LIENZO PARA LANZAR UNA ROSA EN VIVO ---
canvas.addEventListener('click', () => {
  if (isBatchRunning) return;
  asegurarAudioContext();

  // Crear la Rosa 450px delante del personaje para que la recoja caminando
  world.items.push({
    icono: "🌹",
    nombre: "¡ROSA EN VIVO!",
    puntos: "+1 Rosa",
    x: world.distance + 450,
    collected: false,
    bobOffset: Math.random() * 5
  });
});
