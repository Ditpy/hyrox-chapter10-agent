<script def>
{
  "navigationBarTitleText": "HYROX 챕터 10",
  "description": "하이록스 스타일 운동 챕터를 새로 시작하거나 모드·난이도를 바꿀 때마다 호출합니다. 10분 모드(런 4 + 스테이션 4, 600초)와 5분 모드(300초)를 지원하며 자세 가이드 HUD, 가속도계 기반 스텝·반복 트래킹, 수동 카운트 폴백, 콤보·포인트·로컬 누적 XP를 제공합니다.",
  "schema": {
    "data": {
      "type": "object",
      "properties": {
        "mode": {
          "type": "string",
          "enum": ["10min", "5min"],
          "default": "10min",
          "description": "챕터 길이. 10min은 600초, 5min은 300초. '5분', '짧게', '퀵' 요청은 5min."
        },
        "difficulty": {
          "type": "string",
          "enum": ["lite", "standard", "pro"],
          "default": "standard",
          "description": "목표 횟수 배율. lite 0.75, standard 1.0, pro 1.25."
        },
        "chapterTitle": {
          "type": "string",
          "maxLength": 32,
          "description": "선택적 챕터 제목(Unicode 32자 이하)."
        }
      }
    }
  }
}
</script>

<script setup>
import {
  DIFFICULTIES,
  MODES,
  addUnits,
  applyResult,
  buildChapter,
  buildView,
  createDetector,
  createSession,
  getLevel,
  getPoseFrame,
  loadProfile,
  normalizeQuery,
  pause,
  processSample,
  resume,
  saveProfile,
  skipStage,
  start,
  tick
} from './workout-engine.js';

const TICK_INTERVAL_MS = 250;
const POSE_INTERVAL_MS = 700;
const SENSOR_FREQUENCY_HZ = 30;
const SENSOR_UI_THROTTLE_MS = 200;
const SENSOR_NO_SIGNAL_MS = 3000;

function partStyle(part) {
  return 'left: ' + part.x + 'px; top: ' + part.y + 'px; transform: rotate(' + part.r + 'deg);';
}

function buildPoseStyles(poseKey, frameIndex) {
  const frame = getPoseFrame(poseKey, frameIndex);
  return {
    poseHeadStyle: partStyle(frame.head),
    poseTorsoStyle: partStyle(frame.torso),
    poseArmLStyle: partStyle(frame.armL),
    poseArmRStyle: partStyle(frame.armR),
    poseLegLStyle: partStyle(frame.legL),
    poseLegRStyle: partStyle(frame.legR)
  };
}

const STATE_META = {
  idle: { badge: '대기', primary: '시작', hint: '끄덕임 / 터치패드: 시작' },
  running: { badge: '진행', primary: '일시정지', hint: '터치패드: 일시정지 · 운동 중 끄덕임은 무시' },
  paused: { badge: '일시정지', primary: '재개', hint: '끄덕임 / 터치패드: 재개' },
  finished: { badge: '완주', primary: '다시 도전', hint: '끄덕임 / 터치패드: 새 챕터 시작' },
  error: { badge: '입력 오류', primary: '', hint: '대화로 mode(10min/5min)·난이도를 다시 요청하세요' }
};

const SENSOR_META = {
  unsupported: { badge: 'MANUAL', detail: '가속도계 미지원 · +수동 버튼으로 진행' },
  ready: { badge: 'SENSOR READY', detail: '시작하면 가속도계가 켜집니다' },
  starting: { badge: 'SENSOR …', detail: '가속도계 신호 대기 중' },
  active: { badge: 'SENSOR ON', detail: '가속도계 자동 카운트 중' },
  nosignal: { badge: 'NO SIGNAL', detail: '센서 신호 없음 · +수동 버튼 사용' },
  error: { badge: 'MANUAL', detail: '센서 오류 · +수동 버튼으로 진행' },
  paused: { badge: 'SENSOR OFF', detail: '일시정지 중 센서 정지' }
};

function getStorage() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
  } catch (error) {
    return null;
  }
  return null;
}

function profilePatch(profile) {
  const level = getLevel(profile.totalXp);
  return {
    totalXp: profile.totalXp,
    level: level.level,
    levelPct: level.levelPct,
    chaptersDone: profile.chapters,
    best10: profile.best['10min'],
    best5: profile.best['5min']
  };
}

export default {
  data: {
    state: 'idle',
    stateBadge: STATE_META.idle.badge,
    primaryLabel: STATE_META.idle.primary,
    hint: STATE_META.idle.hint,
    errorReason: '',
    chapterTitle: MODES['10min'].defaultTitle,
    modeLabel: MODES['10min'].label,
    difficultyLabel: DIFFICULTIES.standard.label,
    stageNumber: 1,
    stageTotal: 8,
    stageCode: 'RUN 1',
    stageKind: 'RUN',
    stageName: '',
    stagePoseKey: 'run',
    stageFocusZone: '',
    stagePoseLines: [],
    ...buildPoseStyles('run', 0),
    stageCue: '',
    stageGuide: [],
    unitLabel: '스텝',
    manualLabel: '+10스텝',
    stageCount: 0,
    stageTarget: 0,
    targetPct: 0,
    targetCleared: false,
    stageTime: '00:00',
    stagePct: 0,
    totalTime: '00:00',
    chapterPct: 0,
    points: 0,
    combo: 0,
    maxCombo: 0,
    comboText: 'x1.0',
    rank: 'ROOKIE',
    award: '',
    stagesCleared: 0,
    targetsCleared: 0,
    finishBonus: 0,
    sensorUnits: 0,
    manualUnits: 0,
    sensorMode: 'ready',
    sensorBadge: SENSOR_META.ready.badge,
    sensorDetail: SENSOR_META.ready.detail,
    cadenceText: '0/min',
    deltaText: '--',
    totalXp: 0,
    level: 1,
    levelPct: 0,
    chaptersDone: 0,
    best10: 0,
    best5: 0,
    earnedXp: 0,
    newBest: false,
    saveNote: '',
    focusedAction: ''
  },

  onLoad(query) {
    this._tickTimerId = null;
    this._poseTimerId = null;
    this._poseFrame = 0;
    this._sensor = null;
    this._sensorHandlers = null;
    this._sensorStartedAt = 0;
    this._lastSensorUiAt = 0;
    this._isVisible = false;
    this._hostFocused = true;
    this._resultSaved = false;
    this._detector = createDetector();
    this._chapter = null;
    this._session = null;
    this._storage = getStorage();
    const loaded = loadProfile(this._storage);
    this._profile = loaded.profile;

    if (typeof this.enableWorldAwareness === 'function') {
      try {
        this.enableWorldAwareness();
      } catch (error) {
        this._worldAwarenessError = true;
      }
    }

    const input = normalizeQuery(query);
    if (!input.valid) {
      this.setData({
        state: 'error',
        stateBadge: STATE_META.error.badge,
        primaryLabel: STATE_META.error.primary,
        hint: STATE_META.error.hint,
        errorReason: input.reason,
        ...profilePatch(this._profile)
      });
      return;
    }

    this._chapter = buildChapter(input.mode, input.difficulty);
    this._session = createSession(this._chapter);
    this.setData({
      chapterTitle: input.chapterTitle,
      modeLabel: MODES[input.mode].label,
      difficultyLabel: DIFFICULTIES[input.difficulty].label,
      saveNote: loaded.ok ? '' : '저장 기록을 읽지 못해 새 기록으로 시작',
      ...profilePatch(this._profile)
    });
    this._initSensor();
    this._render();
  },

  onShow() {
    this._isVisible = true;
    this._startPoseAnim();
    if (this._session && this._session.status === 'running') {
      this._startTick();
      this._startSensor();
      this._render();
    }
  },

  onHide() {
    this._isVisible = false;
    if (this._session && this._session.status === 'running') {
      pause(this._session, Date.now(), 'hidden');
      this._afterSessionChange();
    }
    this._stopTick();
    this._stopPoseAnim();
    this._stopSensor();
  },

  onUnload() {
    this._isVisible = false;
    this._stopTick();
    this._stopPoseAnim();
    this._disposeSensor();
  },

  onHostFocus() {
    this._hostFocused = true;
  },

  onHostBlur() {
    this._hostFocused = false;
  },

  onHeadGesture(event) {
    if (!this._isVisible || !this._hostFocused || !event || event.gesture !== 'nod') return;
    // Workout motion can look like a nod, so a nod never pauses a running chapter.
    if (this.data.state === 'running') return;
    this._runPrimaryAction();
  },

  onKeyUp(event) {
    if (!event || (event.code !== 'Enter' && event.code !== 'GlobalHook')) return;
    if (this.data.state === 'error') return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    this._runPrimaryAction();
  },

  _runPrimaryAction() {
    const state = this.data.state;
    if (state === 'idle') this.startWorkout();
    else if (state === 'running') this.pauseWorkout();
    else if (state === 'paused') this.resumeWorkout();
    else if (state === 'finished') this.restartWorkout();
  },

  primaryAction() {
    this._runPrimaryAction();
  },

  startWorkout() {
    if (!this._session || !start(this._session, Date.now())) return;
    this._detector = createDetector();
    this._startTick();
    this._startSensor();
    this._afterSessionChange();
  },

  pauseWorkout() {
    if (!this._session || !pause(this._session, Date.now(), 'user')) {
      this._afterSessionChange();
      return;
    }
    this._stopTick();
    this._stopSensor();
    this._afterSessionChange();
  },

  resumeWorkout() {
    if (!this._session || !resume(this._session, Date.now())) return;
    this._detector = createDetector();
    this._startTick();
    this._startSensor();
    this._afterSessionChange();
  },

  restartWorkout() {
    if (!this._chapter) return;
    this._stopTick();
    this._stopSensor();
    this._session = createSession(this._chapter);
    this._resultSaved = false;
    this.setData({ earnedXp: 0, newBest: false });
    this.startWorkout();
  },

  resetWorkout() {
    if (!this._chapter || !this._session || this._session.status === 'idle') return;
    this._stopTick();
    this._stopSensor();
    this._session = createSession(this._chapter);
    this._resultSaved = false;
    this.setData({ earnedXp: 0, newBest: false });
    this._afterSessionChange();
  },

  manualCount() {
    if (!this._session || this._session.status !== 'running') return;
    const stage = this._chapter.stages[this._session.stageIndex];
    addUnits(this._session, stage.manualStep, 'manual', Date.now());
    this._afterSessionChange();
  },

  nextStage() {
    if (!this._session) return;
    const previousIndex = this._session.stageIndex;
    if (!skipStage(this._session, Date.now())) return;
    if (this._session.stageIndex !== previousIndex) this._detector = createDetector();
    this._afterSessionChange();
  },

  focusPrimary() { this.setData({ focusedAction: 'primary' }); },
  focusManual() { this.setData({ focusedAction: 'manual' }); },
  focusNext() { this.setData({ focusedAction: 'next' }); },
  focusReset() { this.setData({ focusedAction: 'reset' }); },
  onActionBlur() { this.setData({ focusedAction: '' }); },

  _afterSessionChange() {
    if (this._session && this._session.status === 'finished') {
      this._stopTick();
      this._stopSensor();
      this._saveResultOnce();
    }
    this._render();
  },

  _saveResultOnce() {
    if (this._resultSaved || !this._session || this._session.status !== 'finished') return;
    this._resultSaved = true;
    const result = applyResult(this._profile, this._session);
    this._profile = result.profile;
    const saved = saveProfile(this._storage, result.profile);
    this.setData({
      earnedXp: result.earnedXp,
      newBest: result.isNewBest,
      saveNote: saved ? '기기에 누적 XP 저장됨' : '기기 저장 실패 · 이번 결과만 표시',
      ...profilePatch(result.profile)
    });
  },

  _render() {
    if (!this._session) return;
    const view = buildView(this._session, Date.now());
    const meta = STATE_META[view.status] || STATE_META.idle;
    this.setData({
      ...view,
      ...buildPoseStyles(view.stagePoseKey, this._poseFrame),
      state: view.status,
      stateBadge: meta.badge,
      primaryLabel: meta.primary,
      hint: meta.hint
    });
  },

  _startPoseAnim() {
    if (!this._isVisible || this._poseTimerId !== null) return;
    this._poseTimerId = setInterval(() => {
      if (!this._session || this._session.status === 'finished' || this._session.status === 'paused') return;
      this._poseFrame = (this._poseFrame + 1) % 2;
      const stage = this._chapter.stages[this._session.stageIndex];
      if (stage) this.setData(buildPoseStyles(stage.poseKey, this._poseFrame));
    }, POSE_INTERVAL_MS);
  },

  _stopPoseAnim() {
    if (this._poseTimerId === null || this._poseTimerId === undefined) return;
    clearInterval(this._poseTimerId);
    this._poseTimerId = null;
  },

  _onTick() {
    if (!this._session) return;
    const previousIndex = this._session.stageIndex;
    tick(this._session, Date.now());
    if (this._session.stageIndex !== previousIndex) this._detector = createDetector();
    if (
      this.data.sensorMode === 'starting' &&
      this._sensorStartedAt > 0 &&
      Date.now() - this._sensorStartedAt >= SENSOR_NO_SIGNAL_MS
    ) {
      this._setSensorMode('nosignal');
    }
    this._afterSessionChange();
  },

  _startTick() {
    if (!this._isVisible || this._tickTimerId !== null) return;
    this._tickTimerId = setInterval(() => this._onTick(), TICK_INTERVAL_MS);
  },

  _stopTick() {
    if (this._tickTimerId === null || this._tickTimerId === undefined) return;
    clearInterval(this._tickTimerId);
    this._tickTimerId = null;
  },

  _setSensorMode(mode) {
    const meta = SENSOR_META[mode] || SENSOR_META.error;
    this.setData({ sensorMode: mode, sensorBadge: meta.badge, sensorDetail: meta.detail });
  },

  _initSensor() {
    this._disposeSensor();
    if (typeof Accelerometer === 'undefined') {
      this._setSensorMode('unsupported');
      return;
    }
    try {
      const sensor = new Accelerometer({ frequency: SENSOR_FREQUENCY_HZ });
      const handlers = {
        reading: () => this._handleReading(sensor),
        error: () => {
          if (this._sensor !== sensor) return;
          this._setSensorMode('error');
        }
      };
      sensor.addEventListener('reading', handlers.reading);
      sensor.addEventListener('error', handlers.error);
      this._sensor = sensor;
      this._sensorHandlers = handlers;
      this._setSensorMode('ready');
    } catch (error) {
      this._sensor = null;
      this._sensorHandlers = null;
      this._setSensorMode('error');
    }
  },

  _startSensor() {
    if (!this._sensor || !this._isVisible) return;
    if (this.data.sensorMode === 'error' || this.data.sensorMode === 'unsupported') return;
    try {
      this._sensorStartedAt = Date.now();
      this._sensor.start();
      if (this.data.sensorMode !== 'active') this._setSensorMode('starting');
    } catch (error) {
      this._setSensorMode('error');
    }
  },

  _stopSensor() {
    this._sensorStartedAt = 0;
    if (!this._sensor) return;
    try {
      this._sensor.stop();
    } catch (error) {
      this._setSensorMode('error');
      return;
    }
    if (this.data.sensorMode === 'active' || this.data.sensorMode === 'starting' || this.data.sensorMode === 'nosignal') {
      this._setSensorMode('paused');
    }
  },

  _disposeSensor() {
    const sensor = this._sensor;
    const handlers = this._sensorHandlers;
    this._sensor = null;
    this._sensorHandlers = null;
    if (!sensor) return;
    try {
      sensor.stop();
    } catch (error) {
      // Stopping an already failed sensor is best-effort during cleanup.
    }
    if (handlers && typeof sensor.removeEventListener === 'function') {
      sensor.removeEventListener('reading', handlers.reading);
      sensor.removeEventListener('error', handlers.error);
    }
  },

  _handleReading(sensor) {
    if (this._sensor !== sensor || !this._session || this._session.status !== 'running') return;
    if (sensor.hasReading === false) return;
    const now = Date.now();
    const stage = this._chapter.stages[this._session.stageIndex];
    const result = processSample(
      this._detector,
      { x: sensor.x, y: sensor.y, z: sensor.z, timestamp: sensor.timestamp },
      stage,
      now
    );
    if (!result.valid) return;
    if (this.data.sensorMode !== 'active') this._setSensorMode('active');
    if (result.units > 0) {
      addUnits(this._session, result.units, 'sensor', now);
    }
    if (result.units > 0 || now - this._lastSensorUiAt >= SENSOR_UI_THROTTLE_MS) {
      this._lastSensorUiAt = now;
      this.setData({
        cadenceText: result.cadence + '/min',
        deltaText: result.delta.toFixed(1)
      });
      this._afterSessionChange();
    }
  }
};
</script>

<page class="page-shell state-{{state}}">
  <view class="surface">
    <view class="topline">
      <text class="title">{{chapterTitle}}</text>
      <text class="badge">{{stateBadge}}</text>
    </view>
    <view class="meta-row expanded-only">
      <text class="meta">{{modeLabel}} · {{difficultyLabel}} · 남은 {{totalTime}}</text>
      <text class="meta">LV {{level}} · {{totalXp}} XP</text>
    </view>
    <view class="track chapter-track expanded-only">
      <view class="track-fill" style="width: {{chapterPct}}%;"></view>
    </view>

    <view ink:if="{{state === 'error'}}" class="body error-body">
      <text class="error-title">챕터를 열 수 없습니다</text>
      <text class="error-reason">{{errorReason}}</text>
      <text class="hint">{{hint}}</text>
    </view>

    <view ink:elif="{{state === 'finished'}}" class="body result-body">
      <view class="result-head">
        <text class="result-rank">{{rank}}</text>
        <text class="result-points">{{points}} PTS</text>
      </view>
      <text class="result-line">+{{earnedXp}} XP · 누적 {{totalXp}} XP · LV {{level}}</text>
      <text class="result-line">구간 클리어 {{stagesCleared}}/{{stageTotal}} · 목표 달성 {{targetsCleared}} · 최대 콤보 {{maxCombo}}</text>
      <text class="result-line expanded-only">센서 {{sensorUnits}} · 수동 {{manualUnits}} · 완주 보너스 {{finishBonus}}</text>
      <text ink:if="{{newBest}}" class="result-best">NEW BEST · {{modeLabel}} 최고 기록 경신</text>
      <text class="result-line expanded-only">최고 10분 {{best10}} · 5분 {{best5}} · 완주 {{chaptersDone}}회</text>
      <text class="note">{{saveNote}}</text>
    </view>

    <view ink:else class="body work-body">
      <view class="stage-row">
        <view class="stage-main">
          <text class="stage-code">{{stageCode}} · {{stageNumber}}/{{stageTotal}}</text>
          <text class="stage-name">{{stageName}}</text>
          <text class="stage-time">{{stageTime}}</text>
        </view>
        <view class="score-col">
          <text class="score-points">{{points}}</text>
          <text class="score-label">PTS · {{rank}}</text>
          <text class="score-combo">COMBO {{combo}} {{comboText}}</text>
          <text class="sensor-badge sensor-{{sensorMode}}">{{sensorBadge}}</text>
        </view>
      </view>
      <view class="count-row">
        <text class="count-text">{{stageCount}} / {{stageTarget}} {{unitLabel}}</text>
        <text ink:if="{{targetCleared}}" class="target-flag">TARGET ✓</text>
      </view>
      <view class="track">
        <view class="track-fill" style="width: {{targetPct}}%;"></view>
      </view>
      <view class="posture-card">
        <view class="pictogram-stage">
          <view class="pose-part pose-head" style="{{poseHeadStyle}}"></view>
          <view class="pose-part pose-torso" style="{{poseTorsoStyle}}"></view>
          <view class="pose-part pose-arm" style="{{poseArmLStyle}}"></view>
          <view class="pose-part pose-arm" style="{{poseArmRStyle}}"></view>
          <view class="pose-part pose-leg" style="{{poseLegLStyle}}"></view>
          <view class="pose-part pose-leg" style="{{poseLegRStyle}}"></view>
          <view class="pose-floor"></view>
        </view>
        <view class="posture-info">
          <view class="posture-head-row">
            <text class="posture-head">FORM GUIDE</text>
            <text class="pose-zone">{{stageFocusZone}}</text>
          </view>
          <view class="guide">
            <text ink:for="{{stageGuide}}" ink:key="id" class="guide-line">• {{item.text}}</text>
          </view>
          <view class="guide-bar">
            <view class="guide-bar-fill" style="width: {{targetPct}}%;"></view>
          </view>
        </view>
      </view>
      <view class="sensor-row expanded-only">
        <text class="meta">{{sensorDetail}}</text>
        <text class="meta">Δ {{deltaText}} · {{cadenceText}}</text>
      </view>
      <text class="award">{{award}}</text>
    </view>

    <view ink:if="{{state !== 'error'}}" class="actions">
      <button class="action action-primary focused-{{focusedAction}}" bindtap="primaryAction" bindfocus="focusPrimary" bindblur="onActionBlur">{{primaryLabel}}</button>
      <button ink:if="{{state === 'running'}}" class="action action-manual focused-{{focusedAction}}" bindtap="manualCount" bindfocus="focusManual" bindblur="onActionBlur">{{manualLabel}}</button>
      <button ink:if="{{state === 'running' || state === 'paused'}}" class="action secondary-action action-next focused-{{focusedAction}}" bindtap="nextStage" bindfocus="focusNext" bindblur="onActionBlur">다음 구간</button>
      <button ink:if="{{state === 'paused' || state === 'finished'}}" class="action secondary-action action-reset focused-{{focusedAction}}" bindtap="resetWorkout" bindfocus="focusReset" bindblur="onActionBlur">처음으로</button>
    </view>
    <text ink:if="{{state !== 'error'}}" class="hint expanded-only">{{hint}}</text>
  </view>
</page>

<style>
.page-shell {
  width: 100%;
  height: 100%;
  padding: 8px;
  box-sizing: border-box;
  color: #40ff5e;
  background-color: #000000;
}

.surface {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: 10px 12px;
  box-sizing: border-box;
  border: 1px solid rgba(64, 255, 94, 0.32);
  border-radius: 6px;
  overflow: hidden;
  opacity: 0.85;
}

.surface:host-focus { opacity: 1; }

.topline,
.meta-row,
.stage-row,
.count-row,
.sensor-row,
.result-head,
.actions {
  display: flex;
  flex-direction: row;
  align-items: center;
}

.topline,
.meta-row,
.stage-row,
.count-row,
.sensor-row,
.result-head { justify-content: space-between; }

.title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 14px;
  line-height: 18px;
  color: #b8ffc3;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.badge {
  flex-shrink: 0;
  margin-left: 8px;
  padding: 2px 6px;
  font-size: 11px;
  line-height: 14px;
  border: 1px solid rgba(64, 255, 94, 0.5);
  border-radius: 4px;
}

.meta-row { margin-top: 4px; }

.meta {
  font-size: 11px;
  line-height: 14px;
  color: rgba(64, 255, 94, 0.72);
}

.track {
  flex-shrink: 0;
  height: 4px;
  margin-top: 4px;
  border: 1px solid rgba(64, 255, 94, 0.32);
  border-radius: 3px;
  overflow: hidden;
}

.chapter-track { margin-top: 5px; }

.track-fill {
  height: 100%;
  background-color: #40ff5e;
}

.body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  margin-top: 6px;
}

.stage-main,
.score-col,
.guide {
  display: flex;
  flex-direction: column;
}

.stage-main {
  flex: 1 1 auto;
  min-width: 0;
}

.stage-code {
  font-size: 12px;
  line-height: 15px;
  color: rgba(64, 255, 94, 0.8);
}

.stage-name {
  font-size: 16px;
  line-height: 20px;
  color: #b8ffc3;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.stage-time {
  font-size: 32px;
  line-height: 36px;
  color: #b8ffc3;
}

.score-col {
  flex-shrink: 0;
  align-items: flex-end;
  margin-left: 8px;
}

.score-points {
  font-size: 24px;
  line-height: 28px;
  color: #b8ffc3;
}

.score-label,
.score-combo {
  font-size: 11px;
  line-height: 14px;
}

.sensor-badge {
  margin-top: 3px;
  padding: 1px 5px;
  font-size: 10px;
  line-height: 13px;
  border: 1px solid rgba(64, 255, 94, 0.45);
  border-radius: 3px;
}

.sensor-unsupported,
.sensor-error,
.sensor-nosignal { border-style: dashed; }

.count-row { margin-top: 4px; }

.count-text {
  font-size: 14px;
  line-height: 17px;
  color: #b8ffc3;
}

.target-flag {
  padding: 1px 5px;
  font-size: 11px;
  line-height: 14px;
  border: 2px solid #40ff5e;
  border-radius: 3px;
}

.posture-card {
  display: flex;
  flex-direction: row;
  align-items: center;
  margin-top: 6px;
  padding: 8px 10px;
  border: 1px solid rgba(64, 255, 94, 0.5);
  border-radius: 6px;
  background-color: rgba(64, 255, 94, 0.05);
}

.pictogram-stage {
  position: relative;
  flex-shrink: 0;
  width: 88px;
  height: 82px;
  margin-right: 12px;
  border-radius: 4px;
  background-color: #000000;
  overflow: hidden;
}

.pose-part {
  position: absolute;
  background-color: #7cff88;
  transition: left 0.35s ease, top 0.35s ease, transform 0.35s ease;
}

.pose-head {
  width: 14px;
  height: 14px;
  border-radius: 7px;
}

.pose-torso {
  width: 6px;
  height: 24px;
  border-radius: 3px;
}

.pose-arm {
  width: 5px;
  height: 20px;
  border-radius: 3px;
}

.pose-leg {
  width: 6px;
  height: 24px;
  border-radius: 3px;
}

.pose-floor {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 4px;
  height: 1px;
  background-color: rgba(64, 255, 94, 0.32);
}

.posture-info {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
}

.posture-head-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.posture-head {
  font-size: 11px;
  line-height: 14px;
  color: #40ff5e;
}

.pose-zone {
  font-size: 10px;
  line-height: 13px;
  color: rgba(64, 255, 94, 0.78);
}

.guide {
  margin-top: 4px;
}

.guide-line {
  font-size: 12px;
  line-height: 16px;
  color: #d8ffe0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.guide-bar {
  height: 8px;
  margin-top: 6px;
  border: 1px solid rgba(64, 255, 94, 0.55);
  border-radius: 4px;
  overflow: hidden;
}

.guide-bar-fill {
  height: 100%;
  background-color: #7cff88;
}

.sensor-row { margin-top: 4px; }

.award {
  margin-top: 4px;
  font-size: 12px;
  line-height: 15px;
  color: #40ff5e;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.error-title,
.result-rank {
  font-size: 22px;
  line-height: 26px;
  color: #b8ffc3;
}

.error-reason {
  margin-top: 8px;
  font-size: 14px;
  line-height: 18px;
  color: #b8ffc3;
}

.result-points {
  font-size: 26px;
  line-height: 30px;
  color: #b8ffc3;
}

.result-line {
  margin-top: 5px;
  font-size: 12px;
  line-height: 15px;
}

.result-best {
  margin-top: 5px;
  padding: 2px 6px;
  font-size: 12px;
  line-height: 15px;
  border: 2px solid #40ff5e;
  border-radius: 4px;
}

.note,
.hint {
  margin-top: 4px;
  font-size: 11px;
  line-height: 14px;
  color: rgba(64, 255, 94, 0.7);
}

.actions {
  flex-shrink: 0;
  justify-content: flex-start;
  margin-top: 6px;
}

.action {
  display: flex;
  min-width: 76px;
  margin-right: 6px;
  padding: 5px 8px;
  font-size: 13px;
  border: 1px solid rgba(64, 255, 94, 0.56);
  border-radius: 4px;
  box-sizing: border-box;
  color: #40ff5e;
  background-color: rgba(64, 255, 94, 0.08);
}

.action-primary.focused-primary,
.action-manual.focused-manual,
.action-next.focused-next,
.action-reset.focused-reset {
  border: 2px solid #40ff5e;
  background-color: rgba(64, 255, 94, 0.16);
}

@media (target: _current) {
  .page-shell { padding: 6px; }
  .surface { padding: 8px 10px; }
  .expanded-only { display: none; }
  .secondary-action { display: none; }
  .stage-time { font-size: 34px; line-height: 38px; }
}

@media (target: _blank) {
  .expanded-only { display: flex; }
}
</style>
