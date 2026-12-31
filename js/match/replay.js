import { game, updateCamera } from './state.js';

const MAX_FRAMES = 90;
const SAMPLE_DT = 1 / 30;

let buffer = [];
let sampleAcc = 0;
let postGoalFrames = 0;

let replay = {
  active: false,
  pending: false,
  frames: [],
  idx: 0,
  speed: 0.65,
  endHold: 0,
  scorer: '',
  minute: 0,
  savedLive: null,
  onExit: null,
  recording: false,
  recorder: null,
  chunks: [],
};

function snapshotPlayers(arr) {
  return arr.map((p) => ({
    x: p.x, y: p.y, facing: p.facing, stride: p.stride,
    kickTimer: p.kickTimer, fallTimer: p.fallTimer,
    tackleTimer: p.tackleTimer, diveTimer: p.diveTimer,
    dribbleTimer: p.dribbleTimer || 0, dribbleVy: p.dribbleVy || 0,
    callRunTimer: p.callRunTimer || 0, yellowCard: Boolean(p.yellowCard),
    hidden: p.hidden,
  }));
}

function applyPlayers(arr, snap) {
  for (let i = 0; i < arr.length && i < snap.length; i++) {
    Object.assign(arr[i], snap[i]);
  }
}

function captureFrame() {
  return {
    ball: {
      x: game.ball.x, y: game.ball.y, z: game.ball.z,
      spin: game.ball.spin, mode: game.ball.mode,
      shotPower: game.ball.shotPower || 0.6,
      trail: game.ball.trail.slice(-16).map((t) => ({ ...t })),
    },
    home: snapshotPlayers(game.home),
    away: snapshotPlayers(game.away),
    netShake: game.netShake,
    goalImpactY: game.goalImpactY || 0,
  };
}

function applyFrame(f) {
  if (!f) return;
  game.ball.x = f.ball.x;
  game.ball.y = f.ball.y;
  game.ball.z = f.ball.z;
  game.ball.spin = f.ball.spin;
  game.ball.mode = f.ball.mode;
  game.ball.shotPower = f.ball.shotPower ?? 0.6;
  game.ball.trail = f.ball.trail.map((t) => ({ ...t }));
  game.netShake = f.netShake;
  game.goalImpactY = f.goalImpactY ?? 0;
  applyPlayers(game.home, f.home);
  applyPlayers(game.away, f.away);
}

function ensureReplayUI() {
  const wrap = document.getElementById('stageWrap');
  if (!wrap) return null;
  let bar = document.getElementById('replayBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'replayBar';
    bar.style.cssText = 'position:absolute;left:10px;right:10px;bottom:12px;z-index:12;display:none;flex-direction:column;gap:6px;background:rgba(12,19,26,0.92);border:2px solid #eab308;border-radius:10px;padding:8px 10px;box-shadow:0 6px 18px rgba(0,0,0,0.6);';
    bar.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:900;color:#fde047;">
        <span id="replayTitle">🎬 RALENTI (0.65×)</span>
        <span id="replayStatus" style="font-size:10px;color:#cbd5e1;"></span>
      </div>
      <div class="row" style="gap:6px;">
        <button id="replayAgainBtn" style="padding:7px 6px;font-size:11px;">🔁 Revoir</button>
        <button id="replayShareBtn" class="primary" style="padding:7px 6px;font-size:11px;">📤 Partager</button>
        <button id="replaySkipBtn" style="padding:7px 6px;font-size:11px;background:#334155;">✕ Passer</button>
      </div>
    `;
    wrap.appendChild(bar);
    bar.querySelector('#replayAgainBtn').onclick = () => {
      replay.idx = 0; replay.endHold = 0;
    };
    bar.querySelector('#replayShareBtn').onclick = () => {
      startClipExport();
    };
    bar.querySelector('#replaySkipBtn').onclick = () => {
      stopReplay();
    };
  }
  return bar;
}

function setStatus(txt) {
  const el = document.getElementById('replayStatus');
  if (el) el.textContent = txt;
}

async function finishClipExport() {
  replay.recording = false;
  const shareBtn = document.getElementById('replayShareBtn');
  if (shareBtn) shareBtn.disabled = false;
  if (!replay.chunks.length) {
    setStatus('Capture impossible');
    return;
  }
  const mime = replay.recorder?.mimeType || 'video/webm';
  const ext = mime.includes('mp4') ? 'mp4' : 'webm';
  const blob = new Blob(replay.chunks, { type: mime });
  const fileName = `pitch-wave-but-${replay.minute}m.${ext}`;
  const file = new File([blob], fileName, { type: mime });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      setStatus('Ouverture du partage…');
      await navigator.share({
        title: `Pitch Wave · But de ${replay.scorer} (${replay.minute}')`,
        files: [file],
      });
      setStatus('Partagé !');
      return;
    } catch {
      // Annulé ou non supporté : repli sur téléchargement
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  setStatus('Vidéo téléchargée !');
}

function startClipExport() {
  if (replay.recording) return;
  const canvas = document.getElementById('pitch');
  if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
    setStatus('Non supporté sur ce navigateur');
    return;
  }

  const mimeTypes = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  try {
    const stream = canvas.captureStream(30);
    const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    replay.chunks = [];
    replay.recorder = rec;
    replay.recording = true;
    replay.idx = 0;

    const shareBtn = document.getElementById('replayShareBtn');
    if (shareBtn) shareBtn.disabled = true;
    setStatus('⏺️ Enregistrement du clip…');

    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) replay.chunks.push(e.data);
    };
    rec.onstop = () => finishClipExport();
    rec.start();
  } catch {
    replay.recording = false;
    setStatus('Erreur de capture vidéo');
  }
}

export function clearReplayBuffer() {
  buffer = [];
  sampleAcc = 0;
  postGoalFrames = 0;
  replay.pending = false;
}

export function recordReplayFrame(dt) {
  if (replay.active) return;
  captureFrames(dt);
}

// Enregistre quelques images supplémentaires pendant la pause du but (ballon dans le filet)
export function recordPostGoalFrame(dt) {
  if (replay.active || !replay.pending || postGoalFrames <= 0) return;
  captureFrames(dt);
}

function captureFrames(dt) {
  sampleAcc += dt;
  if (sampleAcc < SAMPLE_DT) return;
  sampleAcc -= SAMPLE_DT;

  buffer.push(captureFrame());
  if (buffer.length > MAX_FRAMES) buffer.shift();

  if (postGoalFrames > 0) {
    postGoalFrames -= 1;
    if (replay.pending) {
      replay.frames = buffer.slice();
    }
  }
}

export function onGoalScoredForReplay(scorerName, minute) {
  if (buffer.length < 10) return;
  replay.scorer = scorerName || 'But';
  replay.minute = minute || 0;
  replay.pending = true;
  postGoalFrames = 12;
  replay.frames = buffer.slice();
}

export function startPendingReplay(onExit = null) {
  if (!replay.pending || replay.frames.length < 10) return false;
  replay.pending = false;
  replay.active = true;
  replay.idx = 0;
  replay.endHold = 0;
  replay.onExit = onExit;
  replay.savedLive = captureFrame();

  const bar = ensureReplayUI();
  if (bar) {
    bar.style.display = 'flex';
    const title = document.getElementById('replayTitle');
    if (title) title.textContent = `🎬 RALENTI · ${replay.scorer} (${replay.minute}')`;
    setStatus('');
  }
  return true;
}

export function stopReplay() {
  if (replay.recording && replay.recorder && replay.recorder.state !== 'inactive') {
    try { replay.recorder.stop(); } catch {}
  }
  replay.recording = false;
  replay.active = false;
  replay.pending = false;
  if (replay.savedLive) {
    applyFrame(replay.savedLive);
    replay.savedLive = null;
  }
  const bar = document.getElementById('replayBar');
  if (bar) bar.style.display = 'none';

  const cb = replay.onExit;
  replay.onExit = null;
  if (typeof cb === 'function') cb();
}

export function isReplayActive() {
  return replay.active;
}

export function stepReplay(dt) {
  if (!replay.active || !replay.frames.length) return;
  replay.idx += dt * 30 * replay.speed;

  if (replay.idx >= replay.frames.length) {
    if (replay.recording && replay.recorder && replay.recorder.state !== 'inactive') {
      replay.recorder.stop();
    }
    replay.idx = replay.frames.length - 1;
    if (!replay.recording) {
      replay.endHold += dt;
      if (replay.endHold >= 0.6) { stopReplay(); return; }
    }
  }

  const f = replay.frames[Math.floor(replay.idx)];
  applyFrame(f);
  updateCamera(dt, true);
}
