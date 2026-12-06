/**
 * HYROX-style chapter workout engine.
 *
 * Pure functions only: no AIUI host API, timers, sensors, or storage globals
 * are touched here. The Page passes the current clock, sensor samples, and a
 * Storage-like object so every rule below is deterministic and unit-testable.
 */

export const STORAGE_KEY = 'hyrox_ch10_profile_v2';
export const MAX_TITLE_LENGTH = 32;
export const DEFAULT_MODE = '10min';
export const DEFAULT_DIFFICULTY = 'standard';

export const MODES = Object.freeze({
  '10min': Object.freeze({ id: '10min', label: '10분', timeScale: 1, defaultTitle: 'HYROX CH.10 · 10분 챌린지' }),
  '5min': Object.freeze({ id: '5min', label: '5분', timeScale: 0.5, defaultTitle: 'HYROX CH.10 · 5분 스프린트' })
});

export const DIFFICULTIES = Object.freeze({
  lite: Object.freeze({ id: 'lite', label: 'LITE', targetScale: 0.75 }),
  standard: Object.freeze({ id: 'standard', label: 'STD', targetScale: 1 }),
  pro: Object.freeze({ id: 'pro', label: 'PRO', targetScale: 1.25 })
});

export const STAGE_CLEAR_BONUS = 100;
export const TARGET_CLEAR_BONUS = 150;
export const CHAPTER_FINISH_BONUS = 300;
export const COMBO_WINDOW_MS = 4000;
export const IDLE_WARN_MS = 5000;
export const MANUAL_DEBOUNCE_MS = 350;
export const GRAVITY = 9.80665;
export const XP_PER_LEVEL = 1000;

/**
 * 2-frame articulated stick-figure keyframes (88x88 coordinate space).
 * Each part: { x, y, r } where x,y are top-left px and r is rotation in deg.
 */
const POSE_LIBRARY = Object.freeze({
  run: [
    { head: { x: 38, y: 10, r: 0 }, torso: { x: 43, y: 26, r: 12 }, armL: { x: 35, y: 30, r: 42 }, armR: { x: 48, y: 30, r: -48 }, legL: { x: 36, y: 50, r: 34 }, legR: { x: 46, y: 50, r: -30 } },
    { head: { x: 38, y: 12, r: 0 }, torso: { x: 43, y: 28, r: 12 }, armL: { x: 48, y: 30, r: -48 }, armR: { x: 35, y: 30, r: 42 }, legL: { x: 46, y: 50, r: -30 }, legR: { x: 36, y: 50, r: 34 } }
  ],
  burpee: [
    { head: { x: 18, y: 52, r: 0 }, torso: { x: 42, y: 48, r: 78 }, armL: { x: 26, y: 60, r: 10 }, armR: { x: 32, y: 60, r: -6 }, legL: { x: 64, y: 54, r: 72 }, legR: { x: 60, y: 56, r: 78 } },
    { head: { x: 36, y: 8, r: 0 }, torso: { x: 41, y: 24, r: 0 }, armL: { x: 31, y: 6, r: -28 }, armR: { x: 52, y: 6, r: 28 }, legL: { x: 35, y: 48, r: 14 }, legR: { x: 47, y: 48, r: -14 } }
  ],
  highknee: [
    { head: { x: 37, y: 10, r: 0 }, torso: { x: 42, y: 26, r: 4 }, armL: { x: 33, y: 29, r: 52 }, armR: { x: 50, y: 28, r: -58 }, legL: { x: 38, y: 48, r: 68 }, legR: { x: 44, y: 50, r: -8 } },
    { head: { x: 37, y: 10, r: 0 }, torso: { x: 42, y: 26, r: 4 }, armL: { x: 50, y: 28, r: -58 }, armR: { x: 33, y: 29, r: 52 }, legL: { x: 44, y: 50, r: -8 }, legR: { x: 38, y: 48, r: 68 } }
  ],
  lunge: [
    { head: { x: 36, y: 12, r: 0 }, torso: { x: 41, y: 28, r: 0 }, armL: { x: 33, y: 30, r: 12 }, armR: { x: 49, y: 30, r: -12 }, legL: { x: 37, y: 52, r: 8 }, legR: { x: 45, y: 52, r: -8 } },
    { head: { x: 36, y: 24, r: 0 }, torso: { x: 41, y: 40, r: 6 }, armL: { x: 32, y: 38, r: 25 }, armR: { x: 50, y: 38, r: -25 }, legL: { x: 28, y: 58, r: 55 }, legR: { x: 54, y: 58, r: -52 } }
  ],
  squat: [
    { head: { x: 34, y: 22, r: 0 }, torso: { x: 39, y: 36, r: 16 }, armL: { x: 52, y: 34, r: -78 }, armR: { x: 54, y: 38, r: -72 }, legL: { x: 44, y: 56, r: -58 }, legR: { x: 46, y: 60, r: 12 } },
    { head: { x: 36, y: 10, r: 0 }, torso: { x: 41, y: 26, r: 0 }, armL: { x: 32, y: 8, r: -18 }, armR: { x: 50, y: 8, r: 18 }, legL: { x: 36, y: 50, r: 10 }, legR: { x: 46, y: 50, r: -10 } }
  ],
  skipull: [
    { head: { x: 36, y: 10, r: 0 }, torso: { x: 41, y: 26, r: 0 }, armL: { x: 33, y: 6, r: -14 }, armR: { x: 49, y: 6, r: 14 }, legL: { x: 36, y: 50, r: 8 }, legR: { x: 46, y: 50, r: -8 } },
    { head: { x: 28, y: 28, r: 0 }, torso: { x: 38, y: 38, r: 42 }, armL: { x: 44, y: 48, r: 46 }, armR: { x: 48, y: 48, r: 38 }, legL: { x: 42, y: 56, r: -24 }, legR: { x: 48, y: 56, r: -14 } }
  ]
});

/** Stage templates. Base seconds sum to exactly 600 s (4 × 60 + 4 × 90). */
export const STAGE_TEMPLATES = Object.freeze([
  {
    id: 'run-1', code: 'RUN 1', kind: 'run', name: '셔틀 워밍업 런',
    baseSeconds: 60, baseTarget: 110, unitLabel: '스텝', manualStep: 10, pointsPerUnit: 2,
    peakThreshold: 1.8, valleyThreshold: 0.7, refractoryMs: 260,
    focusZone: '시선·팔 90°', poseKey: 'run',
    poseLines: ['  O  →', ' /|\\  ', ' / \\  '],
    cue: '시선 전방 · 팔꿈치 90° · 발볼 착지',
    guide: ['시선은 15m 전방, 턱을 살짝 당겨 목 정렬', '팔꿈치 90°로 앞뒤 일정한 스윙', '발볼 중심으로 짧고 가볍게 착지']
  },
  {
    id: 'stn-1', code: 'STN 1', kind: 'station', name: '버피 브로드 점프',
    baseSeconds: 90, baseTarget: 12, unitLabel: '회', manualStep: 1, pointsPerUnit: 20,
    peakThreshold: 2.8, valleyThreshold: 0.9, refractoryMs: 1100,
    focusZone: '전신·코어', poseKey: 'burpee',
    poseLines: ['  \\O/ ', '   |  ', ' _/ \\_'],
    cue: '코어 고정 · 가슴 바닥 터치 · 무릎 흡수',
    guide: ['내려갈 때 복부 긴장, 허리 과신전 금지', '일어설 때 양발 넓게, 힙으로 전방 추진', '착지 시 무릎을 부드럽게 굽혀 충격 흡수']
  },
  {
    id: 'run-2', code: 'RUN 2', kind: 'run', name: '하이니 러닝',
    baseSeconds: 60, baseTarget: 120, unitLabel: '스텝', manualStep: 10, pointsPerUnit: 2,
    peakThreshold: 2.0, valleyThreshold: 0.7, refractoryMs: 240,
    focusZone: '무릎↑·수직', poseKey: 'highknee',
    poseLines: ['   O  ', '  /|\\ ', '  / ¬ '],
    cue: '무릎 골반 높이 · 상체 수직 · 2:2 호흡',
    guide: ['무릎을 골반 높이까지 경쾌하게', '상체가 뒤로 젖혀지지 않게 코어 수직', '2보 들숨 · 2보 날숨으로 페이스 유지']
  },
  {
    id: 'stn-2', code: 'STN 2', kind: 'station', name: '샌드백 런지',
    baseSeconds: 90, baseTarget: 20, unitLabel: '회', manualStep: 1, pointsPerUnit: 15,
    peakThreshold: 2.0, valleyThreshold: 0.7, refractoryMs: 800,
    focusZone: '앞무릎·하체', poseKey: 'lunge',
    poseLines: ['  [O] ', '   |  ', ' _/ L '],
    cue: '앞무릎-발끝 정렬 · 뒷무릎 수직 하강',
    guide: ['앞무릎이 안쪽으로 모이지 않게 발끝 방향 정렬', '뒷무릎은 바닥 직전까지 수직 하강', '상체 고정, 앞발 뒤꿈치로 밀어 상승']
  },
  {
    id: 'run-3', code: 'RUN 3', kind: 'run', name: '템포 러닝',
    baseSeconds: 60, baseTarget: 120, unitLabel: '스텝', manualStep: 10, pointsPerUnit: 2,
    peakThreshold: 1.8, valleyThreshold: 0.7, refractoryMs: 260,
    focusZone: '어깨 이완', poseKey: 'run',
    poseLines: ['  O  »', ' /|\\  ', ' / \\  '],
    cue: '어깨 힘 빼기 · 일정 보폭 · 케이던스 유지',
    guide: ['어깨가 올라가지 않게 힘 빼고 스윙', '보폭을 늘리지 말고 회전수 유지', '깊게 내쉬며 심박 안정화']
  },
  {
    id: 'stn-3', code: 'STN 3', kind: 'station', name: '월볼 스쿼트',
    baseSeconds: 90, baseTarget: 24, unitLabel: '회', manualStep: 1, pointsPerUnit: 15,
    peakThreshold: 2.2, valleyThreshold: 0.7, refractoryMs: 750,
    focusZone: '풀 스쿼트', poseKey: 'squat',
    poseLines: [' (o)  ', ' \\O/  ', ' _|_  '],
    cue: '엉덩이 무릎 아래 · 상승 시 팔 신전',
    guide: ['양발 어깨너비, 무릎은 발끝 방향', '엉덩이를 무릎선 아래까지 풀 스쿼트', '일어서는 반동으로 양팔을 머리 위로 신전']
  },
  {
    id: 'run-4', code: 'RUN 4', kind: 'run', name: '파이널 러닝',
    baseSeconds: 60, baseTarget: 120, unitLabel: '스텝', manualStep: 10, pointsPerUnit: 2,
    peakThreshold: 1.9, valleyThreshold: 0.7, refractoryMs: 250,
    focusZone: '스윙 가속', poseKey: 'run',
    poseLines: ['  O »»', ' /|\\  ', ' / \\  '],
    cue: '팔 스윙 가속 · 시선 정면 · 끝까지 리듬',
    guide: ['팔 스윙을 빠르게 해 하체 회전수 가속', '고개가 흔들리지 않게 정면 고정', '마지막 스테이션 전 호흡 정리']
  },
  {
    id: 'stn-4', code: 'STN 4', kind: 'station', name: '스키에르그 파워 풀',
    baseSeconds: 90, baseTarget: 24, unitLabel: '회', manualStep: 1, pointsPerUnit: 15,
    peakThreshold: 2.3, valleyThreshold: 0.75, refractoryMs: 700,
    focusZone: '힙힌지·등', poseKey: 'skipull',
    poseLines: [' \\O/↓ ', '  |   ', ' / \\  '],
    cue: '힙 힌지 · 등 곧게 · 폭발적 당기기',
    guide: ['양팔을 머리 위로 뻗고 고관절을 접으며 당김', '등이 말리지 않게 척추 중립', '하체·코어·광배근을 연결해 리듬 반복']
  }
]);

export function getPoseFrame(poseKey, frameIndex) {
  const frames = POSE_LIBRARY[poseKey] || POSE_LIBRARY.run;
  return frames[frameIndex % frames.length];
}

export function unicodeLength(value) {
  return Array.from(value).length;
}

export function formatTime(ms) {
  const totalSeconds = Math.ceil(Math.max(0, ms) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

const MODE_ALIASES = Object.freeze({
  '10min': '10min', '10m': '10min', '10': '10min', '10분': '10min', '600': '10min',
  '5min': '5min', '5m': '5min', '5': '5min', '5분': '5min', '300': '5min'
});

const DIFFICULTY_ALIASES = Object.freeze({
  lite: 'lite', light: 'lite', easy: 'lite', '라이트': 'lite', '쉬움': 'lite', '입문': 'lite',
  standard: 'standard', std: 'standard', normal: 'standard', '표준': 'standard', '보통': 'standard', '기본': 'standard',
  pro: 'pro', hard: 'pro', '프로': 'pro', '어려움': 'pro', '고급': 'pro'
});

/**
 * Validates Page query input. Omitted or null values use documented defaults;
 * common case/Korean aliases from LLM tool calls are normalized.
 */
export function normalizeQuery(query) {
  const input = query === undefined || query === null ? {} : query;
  if (typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, reason: '입력 형식이 올바르지 않습니다.' };
  }
  const rawMode = input.mode === undefined || input.mode === null || input.mode === '' ? DEFAULT_MODE : String(input.mode).trim().toLowerCase();
  if (!hasOwn(MODE_ALIASES, rawMode)) {
    return { valid: false, reason: 'mode는 10min 또는 5min이어야 합니다.' };
  }
  const mode = MODE_ALIASES[rawMode];

  const rawDiff = input.difficulty === undefined || input.difficulty === null || input.difficulty === '' ? DEFAULT_DIFFICULTY : String(input.difficulty).trim().toLowerCase();
  if (!hasOwn(DIFFICULTY_ALIASES, rawDiff)) {
    return { valid: false, reason: 'difficulty는 lite, standard, pro 중 하나여야 합니다.' };
  }
  const difficulty = DIFFICULTY_ALIASES[rawDiff];

  if (input.chapterTitle !== undefined && input.chapterTitle !== null && typeof input.chapterTitle !== 'string') {
    return { valid: false, reason: 'chapterTitle은 문자열이어야 합니다.' };
  }
  const rawTitle = typeof input.chapterTitle === 'string' ? input.chapterTitle.trim() : '';
  if (unicodeLength(rawTitle) > MAX_TITLE_LENGTH) {
    return { valid: false, reason: 'chapterTitle은 ' + MAX_TITLE_LENGTH + '자 이하여야 합니다.' };
  }
  return {
    valid: true,
    mode,
    difficulty,
    chapterTitle: rawTitle || MODES[mode].defaultTitle
  };
}

/** Builds the 8-stage chapter for a mode/difficulty pair. */
export function buildChapter(mode, difficulty) {
  const modeInfo = MODES[mode] || MODES[DEFAULT_MODE];
  const diffInfo = DIFFICULTIES[difficulty] || DIFFICULTIES[DEFAULT_DIFFICULTY];
  const stages = STAGE_TEMPLATES.map((template, index) => {
    const durationSeconds = Math.round(template.baseSeconds * modeInfo.timeScale);
    const minTarget = template.kind === 'run' ? 20 : 4;
    const target = Math.max(minTarget, Math.round(template.baseTarget * modeInfo.timeScale * diffInfo.targetScale));
    return Object.freeze({
      ...template,
      guide: template.guide.slice(),
      index,
      durationSeconds,
      durationMs: durationSeconds * 1000,
      target
    });
  });
  const totalMs = stages.reduce((sum, stage) => sum + stage.durationMs, 0);
  return Object.freeze({ mode: modeInfo.id, difficulty: diffInfo.id, stages, totalMs });
}

export function getComboMultiplier(streak) {
  if (streak >= 24) return 3;
  if (streak >= 12) return 2;
  if (streak >= 5) return 1.5;
  return 1;
}

/** Rank thresholds scale with chapter length so 5-minute runs are fair. */
export function getRank(points, mode) {
  const scale = (MODES[mode] || MODES[DEFAULT_MODE]).timeScale;
  if (points >= 3500 * scale) return 'ELITE';
  if (points >= 2200 * scale) return 'PRO';
  if (points >= 1000 * scale) return 'FINISHER';
  return 'ROOKIE';
}

export function getLevel(totalXp) {
  const xp = Math.max(0, Math.floor(totalXp || 0));
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const intoLevel = xp % XP_PER_LEVEL;
  return { level, intoLevel, levelPct: Math.floor((intoLevel / XP_PER_LEVEL) * 100) };
}

// ---------------------------------------------------------------------------
// Accelerometer detector
// ---------------------------------------------------------------------------

export function createDetector() {
  return {
    unitScale: 0,
    gravity: 0,
    armed: true,
    lastEventTs: -Infinity,
    events: [],
    lastMagnitude: 0,
    lastDelta: 0,
    samples: 0
  };
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Consumes one accelerometer reading. The AIUI docs do not state units, so the
 * first valid reading selects m/s² (|a|≈9.8) or g (|a|≈1) scaling. A slow EMA
 * tracks gravity; a unit is counted when the dynamic delta crosses the
 * stage's peak threshold after re-arming below the valley threshold and the
 * refractory interval has elapsed.
 */
export function processSample(detector, sample, stage, fallbackTs) {
  const x = sample ? sample.x : null;
  const y = sample ? sample.y : null;
  const z = sample ? sample.z : null;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z) || !stage) {
    return { units: 0, valid: false, magnitude: detector.lastMagnitude, delta: detector.lastDelta, cadence: 0 };
  }
  const ts = sample && isFiniteNumber(sample.timestamp) ? sample.timestamp : fallbackTs;
  const raw = Math.sqrt(x * x + y * y + z * z);
  if (detector.unitScale === 0) {
    detector.unitScale = raw < 3 ? GRAVITY : 1;
  }
  const magnitude = raw * detector.unitScale;
  detector.gravity = detector.samples === 0 ? magnitude : detector.gravity * 0.98 + magnitude * 0.02;
  detector.samples += 1;
  const delta = Math.abs(magnitude - detector.gravity);
  detector.lastMagnitude = magnitude;
  detector.lastDelta = delta;

  if (!detector.armed && delta <= stage.valleyThreshold) {
    detector.armed = true;
  }
  let units = 0;
  if (detector.armed && delta >= stage.peakThreshold && ts - detector.lastEventTs >= stage.refractoryMs) {
    units = 1;
    detector.armed = false;
    detector.lastEventTs = ts;
    detector.events.push(ts);
  }
  while (detector.events.length > 0 && detector.events[0] < ts - 10000) {
    detector.events.shift();
  }
  let cadence = 0;
  if (detector.events.length >= 2) {
    const span = Math.max(1000, ts - detector.events[0]);
    cadence = Math.round(((detector.events.length - 1) / span) * 60000);
  }
  return { units, valid: true, magnitude, delta, cadence };
}

// ---------------------------------------------------------------------------
// Session state machine
// ---------------------------------------------------------------------------

export function createSession(chapter) {
  return {
    chapter,
    status: 'idle',
    stageIndex: 0,
    stageElapsedMs: 0,
    segmentStartMs: 0,
    counts: chapter.stages.map(() => 0),
    targetAwarded: chapter.stages.map(() => false),
    points: 0,
    combo: 0,
    maxCombo: 0,
    lastActivityMs: 0,
    lastManualMs: -Infinity,
    stagesCleared: 0,
    targetsCleared: 0,
    sensorUnits: 0,
    manualUnits: 0,
    finishBonus: 0,
    award: '시작하면 가속도계가 동작을 자동 감지합니다',
    events: []
  };
}

function stageRemainingMs(session, nowMs) {
  const stage = session.chapter.stages[session.stageIndex];
  if (!stage) return 0;
  const running = session.status === 'running' ? Math.max(0, nowMs - session.segmentStartMs) : 0;
  return stage.durationMs - session.stageElapsedMs - running;
}

function closeStage(session, reason) {
  const index = session.stageIndex;
  const hadActivity = session.counts[index] > 0;
  if (hadActivity) {
    session.points += STAGE_CLEAR_BONUS;
    session.stagesCleared += 1;
    session.award = '구간 클리어 +' + STAGE_CLEAR_BONUS + ' PTS';
  } else {
    session.award = reason === 'skip' ? '구간 건너뜀 · 보너스 없음' : '구간 종료 · 동작 미감지';
  }
  session.events.push({ type: 'stage-end', index, reason, hadActivity });
}

function finishSession(session) {
  const needed = Math.ceil(session.chapter.stages.length / 2);
  session.finishBonus = session.stagesCleared >= needed ? CHAPTER_FINISH_BONUS : 0;
  session.points += session.finishBonus;
  session.status = 'finished';
  session.combo = 0;
  session.award = session.finishBonus > 0
    ? '챕터 완주 +' + CHAPTER_FINISH_BONUS + ' PTS'
    : '챕터 종료 · 완주 보너스는 4구간 이상 클리어 시 지급';
  session.events.push({ type: 'finish', points: session.points });
}

function advanceStage(session, nowMs, carryMs, reason) {
  closeStage(session, reason);
  if (session.stageIndex >= session.chapter.stages.length - 1) {
    finishSession(session);
    return;
  }
  session.stageIndex += 1;
  session.stageElapsedMs = Math.max(0, carryMs);
  session.segmentStartMs = nowMs;
  session.events.push({ type: 'stage-start', index: session.stageIndex });
}

/** Advances wall-clock time; may cross several stages after a long gap. */
export function tick(session, nowMs) {
  if (session.status !== 'running') return session;
  let remaining = stageRemainingMs(session, nowMs);
  while (session.status === 'running' && remaining <= 0) {
    advanceStage(session, nowMs, -remaining, 'time');
    if (session.status === 'running') remaining = stageRemainingMs(session, nowMs);
  }
  if (session.status === 'running' && session.combo > 0 && nowMs - session.lastActivityMs > IDLE_WARN_MS) {
    session.combo = 0;
    session.award = '움직임 없음 · 콤보 리셋';
  }
  return session;
}

export function start(session, nowMs) {
  if (session.status !== 'idle') return false;
  session.status = 'running';
  session.segmentStartMs = nowMs;
  session.lastActivityMs = nowMs;
  session.award = 'GO! 자세를 유지하며 포인트를 쌓으세요';
  session.events.push({ type: 'start', index: session.stageIndex });
  return true;
}

export function pause(session, nowMs, reason) {
  if (session.status !== 'running') return false;
  tick(session, nowMs);
  if (session.status !== 'running') return false;
  session.stageElapsedMs += Math.max(0, nowMs - session.segmentStartMs);
  session.status = 'paused';
  session.combo = 0;
  session.award = reason === 'hidden' ? '화면 이탈로 자동 일시정지' : '일시정지 · 호흡 정리 후 재개';
  session.events.push({ type: 'pause', reason: reason || 'user' });
  return true;
}

export function resume(session, nowMs) {
  if (session.status !== 'paused') return false;
  session.status = 'running';
  session.segmentStartMs = nowMs;
  session.lastActivityMs = nowMs;
  session.award = '재개! 리듬을 다시 이어가세요';
  session.events.push({ type: 'resume' });
  return true;
}

export function skipStage(session, nowMs) {
  if (session.status !== 'running' && session.status !== 'paused') return false;
  const wasPaused = session.status === 'paused';
  if (!wasPaused) {
    tick(session, nowMs);
    if (session.status !== 'running') return true;
  }
  advanceStage(session, nowMs, 0, 'skip');
  if (wasPaused && session.status === 'paused') session.stageElapsedMs = 0;
  return true;
}

/**
 * Records detected or manual units. Manual taps are debounced to absorb a
 * duplicated physical activation; sensor units are never debounced here
 * because the detector already applies a per-stage refractory interval.
 */
export function addUnits(session, units, source, nowMs) {
  if (session.status !== 'running' || !(units > 0)) return 0;
  tick(session, nowMs);
  if (session.status !== 'running') return 0;
  if (source === 'manual') {
    if (nowMs - session.lastManualMs < MANUAL_DEBOUNCE_MS) return 0;
    session.lastManualMs = nowMs;
  }
  const stage = session.chapter.stages[session.stageIndex];
  const withinWindow = session.combo > 0 && nowMs - session.lastActivityMs <= COMBO_WINDOW_MS;
  session.combo = withinWindow ? session.combo + 1 : 1;
  session.maxCombo = Math.max(session.maxCombo, session.combo);
  session.lastActivityMs = nowMs;
  const multiplier = getComboMultiplier(session.combo);
  const earned = Math.round(units * stage.pointsPerUnit * multiplier);
  session.counts[session.stageIndex] += units;
  if (source === 'manual') session.manualUnits += units; else session.sensorUnits += units;
  session.points += earned;
  session.award = '+' + earned + ' PTS (x' + multiplier.toFixed(1) + ')';
  if (!session.targetAwarded[session.stageIndex] && session.counts[session.stageIndex] >= stage.target) {
    session.targetAwarded[session.stageIndex] = true;
    session.targetsCleared += 1;
    session.points += TARGET_CLEAR_BONUS;
    session.award = 'TARGET CLEAR! +' + (earned + TARGET_CLEAR_BONUS) + ' PTS';
  }
  return earned;
}

// ---------------------------------------------------------------------------
// View model
// ---------------------------------------------------------------------------

function pct(part, whole) {
  if (!(whole > 0)) return 0;
  return Math.max(0, Math.min(100, Math.floor((part / whole) * 100)));
}

export function buildView(session, nowMs) {
  const chapter = session.chapter;
  const stage = chapter.stages[session.stageIndex];
  const finished = session.status === 'finished';
  const stageLeft = finished ? 0 : Math.max(0, stageRemainingMs(session, nowMs));
  let totalLeft = stageLeft;
  if (!finished) {
    for (let i = session.stageIndex + 1; i < chapter.stages.length; i += 1) totalLeft += chapter.stages[i].durationMs;
  }
  const count = session.counts[session.stageIndex];
  const multiplier = getComboMultiplier(session.combo);
  return {
    status: session.status,
    stageNumber: session.stageIndex + 1,
    stageTotal: chapter.stages.length,
    stageCode: stage.code,
    stageKind: stage.kind === 'run' ? 'RUN' : 'STATION',
    stageName: stage.name,
    stagePoseKey: stage.poseKey,
    stageFocusZone: stage.focusZone,
    stagePoseLines: stage.poseLines.map((text, i) => ({ id: stage.id + '-pose-' + i, text })),
    stageCue: stage.cue,
    stageGuide: stage.guide.map((text, i) => ({ id: stage.id + '-' + i, text: (i + 1) + '. ' + text })),
    unitLabel: stage.unitLabel,
    manualLabel: '+' + stage.manualStep + stage.unitLabel,
    stageCount: count,
    stageTarget: stage.target,
    targetPct: pct(count, stage.target),
    targetCleared: session.targetAwarded[session.stageIndex],
    stageTime: formatTime(stageLeft),
    stagePct: finished ? 100 : pct(stage.durationMs - stageLeft, stage.durationMs),
    totalTime: formatTime(totalLeft),
    chapterPct: finished ? 100 : Math.min(99, pct(chapter.totalMs - totalLeft, chapter.totalMs)),
    points: session.points,
    combo: session.combo,
    maxCombo: session.maxCombo,
    comboText: 'x' + multiplier.toFixed(1),
    rank: getRank(session.points, chapter.mode),
    award: session.award,
    stagesCleared: session.stagesCleared,
    targetsCleared: session.targetsCleared,
    finishBonus: session.finishBonus,
    sensorUnits: session.sensorUnits,
    manualUnits: session.manualUnits
  };
}

// ---------------------------------------------------------------------------
// Local profile (XP)
// ---------------------------------------------------------------------------

function safeCount(value) {
  return isFiniteNumber(value) && value >= 0 ? Math.floor(value) : 0;
}

export function emptyProfile() {
  return { totalXp: 0, chapters: 0, best: { '10min': 0, '5min': 0 } };
}

export function loadProfile(storage) {
  const fallback = emptyProfile();
  if (!storage || typeof storage.getItem !== 'function') return { profile: fallback, ok: false };
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null || raw === undefined || raw === '') return { profile: fallback, ok: true };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { profile: fallback, ok: false };
    const best = parsed.best && typeof parsed.best === 'object' ? parsed.best : {};
    return {
      ok: true,
      profile: {
        totalXp: safeCount(parsed.totalXp),
        chapters: safeCount(parsed.chapters),
        best: { '10min': safeCount(best['10min']), '5min': safeCount(best['5min']) }
      }
    };
  } catch (error) {
    return { profile: fallback, ok: false };
  }
}

/** Returns the next profile; the session's final points become earned XP. */
export function applyResult(profile, session) {
  const mode = session.chapter.mode;
  const earned = Math.max(0, Math.floor(session.points));
  const best = { '10min': profile.best['10min'], '5min': profile.best['5min'] };
  const isNewBest = earned > best[mode];
  if (isNewBest) best[mode] = earned;
  return {
    profile: { totalXp: profile.totalXp + earned, chapters: profile.chapters + 1, best },
    earnedXp: earned,
    isNewBest
  };
}

export function saveProfile(storage, profile) {
  if (!storage || typeof storage.setItem !== 'function') return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch (error) {
    return false;
  }
}
