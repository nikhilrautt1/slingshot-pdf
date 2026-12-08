(() => {
  "use strict";

  /* ============================================================================
   * 1. WELL-COMMENTED PHYSICS, HITBOX & THEME CONSTANTS
   * ============================================================================ */

  const THEME = {
    BG: "#b3e0ff",
    GRID_LINE: "#e2f2ff",
    SURFACE: "#0f172a",
    SURFACE_ALT: "#1e293b",
    BORDER: "#334155",
    WOOD_BASE: "#4a3728",
    WOOD_DARK: "#332211",
    WOOD_LIGHT: "#6b4f3a",
    CYAN: "#475569",
    CYAN_BRIGHT: "#f8fafc",
    EMERALD: "#1d4ed8",
    EMERALD_FILL: "#1d4ed8",
    CORAL: "#dc2626",
    CORAL_LIGHT: "#fca5a5",
    AMBER: "#d97706",
    STEEL: "#475569",
    ELASTIC: "#334155",
    TRAJ_WHITE: "#ffffff",
    TRAJ_SLATE: "#334155",
    SLATE_DARK: "#0f172a",
    SLATE_MID: "#1e293b",
    SLATE_BORDER: "#334155",
    TEXT_PRIMARY: "#f8fafc",
    TEXT_MUTED: "#cbd5e1",
  };

  /**
   * Core Physics Constants
   * Shared identically between the live projectile flight loop and the parabolic
   * trajectory preview so the aiming arc predicts the flight path accurately.
   */
  const PHYSICS = {
    GRAVITY: 980,                  // Downward gravitational acceleration (px / s^2)
    POWER_MULTIPLIER: 9.4,         // Base launch velocity per px of slingshot pullback
    REFERENCE_WIDTH: 1280,         // Viewport width baseline for responsive velocity scaling
    MAX_PULL_DISTANCE: 150,        // Maximum elastic pullback radius from anchor (px)
    MIN_PULL_DISTANCE: 30,         // Minimum pullback needed to launch; releases below this cancel
    FIXED_TIMESTEP: 1 / 120,       // Deterministic simulation substep (seconds)
    MAX_FRAME_DT: 0.05,            // Clamp frame delta to avoid physics spikes on tab switch
    ANGULAR_SPIN_FACTOR: 0.0085,   // Projectile spin rate multiplier (rad/s per px/s of speed)
    TRAJECTORY_DURATION: 1.55,     // Seconds of flight simulated for the trajectory arc
    TRAJECTORY_DASH_LEN: 13,       // Length of each alternating black/cyan-white dash (px)
    TRAJECTORY_GAP_LEN: 3,         // Spacing gap between trajectory dashes (px)
    TRAIL_MAX_POINTS: 22,          // Number of fading trail nodes behind flying PDF
  };

  /**
   * Hitbox & Arena Bounds Constants
   */
  const HITBOX = {
    PROJECTILE_RADIUS: 23,         // Collision circle radius of the PDF projectile (px)
    TARGET_PADDING: 3,             // Forgiving hitbox padding around target box (px)
    AIM_GRAB_RADIUS: 70,           // Mouse pointer grab radius around slingshot projectile (px)
    AIM_GRAB_RADIUS_TOUCH: 96,     // Generous finger touch grab radius on mobile devices (px)
    SCREEN_OUT_MARGIN: 48,         // Margin beyond left/right/bottom edges that counts as a MISS
    HEADER_HEIGHT: 12,             // Top arena breathing margin inside canvas below header (px)
    TARGET_TOP_BUFFER: 66,         // Clearance below top edge for downward arrow
    TARGET_BOTTOM_BUFFER: 42,      // Clearance above arena floor
    MIN_CONVERSION_ANIM_MS: 950,   // Minimum "Converting..." animation duration for polish
    MISS_RELOAD_DELAY_MS: 1000,    // Time before missed PDF reloads into launcher hand
  };

  const GAME_STATES = {
    WAITING_FOR_PDF: "WAITING_FOR_PDF",
    READY: "READY",
    AIMING: "AIMING",
    FLYING: "FLYING",
    MISSED: "MISSED",
    CONVERTING: "CONVERTING",
    CONVERTED: "CONVERTED",
  };

  /* ============================================================================
   * 2. DOM REFERENCES & LIBRARY SETUP
   * ============================================================================ */

  const arenaContainer = document.getElementById("arenaContainer");
  const appHeader = document.querySelector(".app-header");
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const pdfFileInput = document.getElementById("pdfFileInput");
  const targetOverlay = document.getElementById("targetOverlay");
  const downloadDocxBtn = document.getElementById("downloadDocxBtn");
  const downloadBtnLabel = document.getElementById("downloadBtnLabel");
  const btnWordMode = document.getElementById("btnWordMode");
  const btnPptMode = document.getElementById("btnPptMode");
  const btnCompressPdf = document.getElementById("btnCompressPdf");
  const btnImgMode = document.getElementById("btnImgMode");
  const btnMergePdf = document.getElementById("btnMergePdf");
  const btnMuteToggle = document.getElementById("btnMuteToggle");
  const iconSoundOn = document.getElementById("iconSoundOn");
  const iconSoundOff = document.getElementById("iconSoundOff");
  const btnThemeToggle = document.getElementById("btnThemeToggle");
  const iconMoon = document.getElementById("iconMoon");
  const iconSun = document.getElementById("iconSun");
  const scoreHud = document.getElementById("scoreHud");
  const totalScoreText = document.getElementById("totalScoreText");
  const compressionSettings = document.getElementById("compressionSettings");
  const compressRangeSlider = document.getElementById("compressRangeSlider");
  const compressPercentText = document.getElementById("compressPercentText");
  const bottomHud = document.getElementById("bottomHud");
  const toastMessage = document.getElementById("toastMessage");
  const missToast = document.getElementById("missToast");
  const srStatus = document.getElementById("srStatus");

  let wordReversed = false;
  let pptReversed = false;
  let imgReversed = false;
  let currentMode = "pdf-to-docx";
  let compressTargetPercent = 60;
  let flightGenerationId = 0;

  const SCORE_STORAGE_KEY = "slingshotpdf_score";
  let initialTotalScore = 0;
  try {
    const rawScore = window.localStorage && window.localStorage.getItem(SCORE_STORAGE_KEY);
    const parsedScore = Number.parseInt(rawScore || "0", 10);
    if (Number.isFinite(parsedScore) && parsedScore > 0) {
      initialTotalScore = parsedScore;
    }
  } catch (_) {
    initialTotalScore = 0;
  }

  const THEME_STORAGE_KEY = "slingshotpdf_theme";
  let initialNightSky = false;
  try {
    initialNightSky =
      window.localStorage && window.localStorage.getItem(THEME_STORAGE_KEY) === "night";
  } catch (_) {
    initialNightSky = false;
  }

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
  }

  // Sunny sky and grassy landscape background image
  const bgImg = new Image();
  bgImg.src = "84cf01438a4a.jpg";

  // Custom Word, PDF, PowerPoint & Compress logo images
  const pptLogoImg = new Image();
  pptLogoImg.src = "./ppt-logo.png";

  const wordLogoImg = new Image();
  wordLogoImg.src = "./word-logo.png";

  const pdfLogoImg = new Image();
  pdfLogoImg.src = "./pdf-logo.png";

  const compressLogoImg = new Image();
  compressLogoImg.src = "./compress-logo.png";

  /* ============================================================================
   * 3. SUBTLE WEB AUDIO SYNTHESIZER
   * ============================================================================ */

  const SoundFX = (() => {
    const MUTE_STORAGE_KEY = "slingshotpdf_muted";
    let audioCtx = null;
    let muted = false;
    let lastStretchTime = 0;
    let lastStretchRatio = 0;

    try {
      muted = window.localStorage && window.localStorage.getItem(MUTE_STORAGE_KEY) === "true";
    } catch (_) {
      muted = false;
    }

    function ensureContext() {
      if (muted) return null;
      if (!audioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        audioCtx = new AudioCtx();
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => { });
      }
      return audioCtx;
    }

    function playUiClick() {
      const ac = ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.045);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.032, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    }

    function playLoad() {
      const ac = ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      [440, 659.25].forEach((freq, idx) => {
        const t = now + idx * 0.055;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.08, t + 0.08);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.045, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.12);
      });
    }

    function playStretch(powerRatio = 0.3) {
      const ac = ensureContext();
      if (!ac) return;
      const nowMs = performance.now();
      if (nowMs - lastStretchTime < 85 && Math.abs(powerRatio - lastStretchRatio) < 0.08) {
        return;
      }
      lastStretchTime = nowMs;
      lastStretchRatio = powerRatio;

      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const filter = ac.createBiquadFilter();
      const gain = ac.createGain();
      osc.type = "triangle";
      const baseFreq = 115 + powerRatio * 145;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.linearRampToValueAtTime(baseFreq + 22, now + 0.045);

      filter.type = "lowpass";
      filter.frequency.setValueAtTime(620, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.025, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    }

    function playLaunch(powerRatio = 0.6) {
      const ac = ensureContext();
      if (!ac) return;
      const now = ac.currentTime;

      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "triangle";
      const startFreq = 175 + powerRatio * 145;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.16);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.08, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.18);

      // Subtle playful bird chirp shortly after release
      const chirp = ac.createOscillator();
      const chirpGain = ac.createGain();
      chirp.type = "sine";
      chirp.frequency.setValueAtTime(720, now + 0.03);
      chirp.frequency.exponentialRampToValueAtTime(1180, now + 0.11);
      chirpGain.gain.setValueAtTime(0.0001, now + 0.03);
      chirpGain.gain.linearRampToValueAtTime(0.028, now + 0.05);
      chirpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      chirp.connect(chirpGain);
      chirpGain.connect(ac.destination);
      chirp.start(now + 0.03);
      chirp.stop(now + 0.14);
    }

    function playPigPop() {
      const ac = ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.045);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.1);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    function playSuccessChime() {
      const ac = ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      // Warm ascending major arpeggio: C5 -> E5 -> G5 -> C6
      const notes = [523.25, 659.25, 783.99, 1046.5];

      notes.forEach((freq, idx) => {
        const start = now + idx * 0.075;
        const osc = ac.createOscillator();
        const overtone = ac.createOscillator();
        const gain = ac.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);

        overtone.type = "triangle";
        overtone.frequency.setValueAtTime(freq * 2, start);

        const overtoneGain = ac.createGain();
        overtoneGain.gain.setValueAtTime(0.18, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.085, start + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);

        osc.connect(gain);
        overtone.connect(overtoneGain);
        overtoneGain.connect(gain);
        gain.connect(ac.destination);

        osc.start(start);
        overtone.start(start);
        osc.stop(start + 0.58);
        overtone.stop(start + 0.58);
      });
    }

    function playMiss() {
      const ac = ensureContext();
      if (!ac) return;
      const now = ac.currentTime;

      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(135, now + 0.22);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    }

    function playShatter(material = "wood") {
      const ac = ensureContext();
      if (!ac) return;
      const now = ac.currentTime;

      if (material === "ice") {
        [1480, 2120, 2790].forEach((freq, idx) => {
          const osc = ac.createOscillator();
          const gain = ac.createGain();
          const t = now + idx * 0.018;
          osc.type = "sine";
          osc.frequency.setValueAtTime(freq, t);
          osc.frequency.exponentialRampToValueAtTime(freq * 0.65, t + 0.14);

          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(0.05, t + 0.008);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);

          osc.connect(gain);
          gain.connect(ac.destination);
          osc.start(t);
          osc.stop(t + 0.17);
        });
      } else {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(material === "stone" ? 130 : 195, now);
        osc.frequency.exponentialRampToValueAtTime(55, now + 0.16);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.085, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);

        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(now);
        osc.stop(now + 0.18);
      }
    }

    function setMuted(val) {
      muted = Boolean(val);
      try {
        if (window.localStorage) {
          window.localStorage.setItem(MUTE_STORAGE_KEY, String(muted));
        }
      } catch (_) { /* storage unavailable */ }
      if (!muted) {
        playUiClick();
      }
      return muted;
    }

    function toggleMute() {
      return setMuted(!muted);
    }

    return {
      unlock: ensureContext,
      isMuted: () => muted,
      setMuted,
      toggleMute,
      playUiClick,
      playLoad,
      playStretch,
      playLaunch,
      playPigPop,
      playSuccessChime,
      playMiss,
      playShatter,
    };
  })();

  /* ============================================================================
   * 4. APPLICATION & GAME STATE
   * ============================================================================ */

  const state = {
    gameState: GAME_STATES.WAITING_FOR_PDF,
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    uiScale: 1,
    isCompact: false,

    // File & conversion payload
    loadedPdf: null, // { name, bytes, numPages }
    birdQueue: [],   // [{ file, name, bytes, numPages }] for merge-pdf
    mergedCount: 0,  // Number of birds merged into target crate so far
    imageQueue: [],  // [{ file, name, width, height, embedData, embedFormat }] for img-to-pdf
    convertedResult: null, // { blob, url, filename, pageCount, paragraphCount }
    conversionProgress: 0,
    conversionStatusText: "Converting...",
    conversionStartTime: 0,
    conversionError: null,
    hasDraggedOnce: false,
    crateReaction: { shakeTimer: 0, stackTimer: 0 },

    // Arena geometry (recomputed on resize)
    launchpad: { x: 0, y: 0, width: 180, height: 48 },
    character: { x: 0, y: 0 },
    slingshotAnchor: { x: 0, y: 0 },
    targetBox: { x: 0, y: 0, width: 174, height: 118 },
    fortressPresetIdx: -1,
    fortressBlocks: [],
    fortressPigs: [],

    // Projectile physics
    projectile: {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rotation: 0,
      angularVelocity: 0,
      scale: 1,
      trail: [],
      flightTime: 0,
    },

    // Aiming & interaction
    aim: {
      pointerId: null,
      pullX: 0,
      pullY: 0,
      launchVx: 0,
      launchVy: 0,
      powerRatio: 0,
      angleDeg: 0,
      keyboardAngleDeg: 38,
      keyboardPowerRatio: 0.72,
    },

    // Elastic snapback spring after release
    bandSnap: {
      active: false,
      offsetX: 0,
      offsetY: 0,
      vx: 0,
      vy: 0,
    },

    // Visual feedback
    particles: [],
    shockwaves: [],
    scorePopups: [],
    cameraShake: { timer: 0, duration: 0.38, intensity: 0 },
    totalScore: initialTotalScore,
    lastDoneMessage: "",
    grassBlades: [],
    grassFlowers: [],
    skyClouds: [],
    skyFlock: { active: false, x: 0, yRatio: 0.16, speed: 30, cooldown: 0, birds: [] },
    birdReaction: { mood: "IDLE", timer: 0 },
    floatingNotice: null, // { text, subtext, color, timer, duration }
    hoverTarget: null, // "platform" | "projectile" | null
    isFileDragOver: false,
    missReloadTimeoutId: null,
    toastTimeoutId: null,
    activeFlightGenId: 0,
    lastFrameTime: performance.now(),
    physicsAccumulator: 0,
    blinkTimer: 0,
    isBlinking: false,
    isNightSky: initialNightSky,
    stars: [],
  };

  /* ============================================================================
   * 5. HELPER UTILITIES & RESPONSIVE LAYOUT
   * ============================================================================ */

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function syncScoreHudUI(animate = false) {
    if (totalScoreText) {
      totalScoreText.textContent = String(state.totalScore);
    }
    if (animate && scoreHud) {
      scoreHud.classList.remove("pop");
      void scoreHud.offsetWidth;
      scoreHud.classList.add("pop");
    }
  }

  function triggerCameraShake(intensity = 10, duration = 0.38) {
    const currentMag = state.cameraShake.timer > 0
      ? state.cameraShake.intensity * (state.cameraShake.timer / Math.max(0.01, state.cameraShake.duration))
      : 0;
    if (intensity >= currentMag) {
      state.cameraShake = {
        timer: duration,
        duration,
        intensity,
      };
    }
  }

  function addScore(points, x, y, label = "", color = "#FBBF24") {
    if (points > 0) {
      state.totalScore += points;
      try {
        if (window.localStorage) {
          window.localStorage.setItem(SCORE_STORAGE_KEY, String(state.totalScore));
        }
      } catch (_) { /* storage unavailable */ }
      syncScoreHudUI(true);
    }
    if (points > 0 && typeof x === "number" && typeof y === "number") {
      state.scorePopups.push({
        x: clamp(x, 48, Math.max(80, state.width - 48)),
        y: clamp(y, 82, Math.max(100, state.height - 60)),
        vy: -56,
        text: label ? `+${points} ${label}` : `+${points}`,
        color,
        life: 0,
        maxLife: 1.05,
      });
    }
  }

  function announce(message) {
    srStatus.textContent = message;
  }

  const STEP_1_IDLE_HINT = "Step 1: Click or drop a file on the left platform";
  const STEP_2_LOADED_HINT = "Step 2: Pull the bird backward and release to launch!";

  function syncBottomHudVisibility() {
    if (!bottomHud) return;
    const toastHidden = !toastMessage || toastMessage.classList.contains("hidden");
    bottomHud.classList.toggle("hidden", toastHidden);
  }

  function showDefaultHint() {
    if (!toastMessage) return;
    if (state.toastTimeoutId) {
      clearTimeout(state.toastTimeoutId);
      state.toastTimeoutId = null;
    }
    if (state.gameState === GAME_STATES.READY && state.loadedPdf) {
      toastMessage.textContent = STEP_2_LOADED_HINT;
      toastMessage.classList.remove("hidden", "hint");
      toastMessage.classList.add("info");
    } else if (state.gameState === GAME_STATES.CONVERTED && state.convertedResult) {
      toastMessage.textContent =
        state.lastDoneMessage || `Converted & Downloaded!`;
      toastMessage.classList.remove("hidden", "hint");
      toastMessage.classList.add("info");
    } else {
      toastMessage.textContent = STEP_1_IDLE_HINT;
      toastMessage.classList.remove("hidden");
      toastMessage.classList.add("info", "hint");
    }
    syncBottomHudVisibility();
  }

  function hideToast() {
    showDefaultHint();
  }

  function showToast(message, type = "error", durationMs = 3600) {
    if (!toastMessage) return;
    toastMessage.textContent = message;
    toastMessage.classList.remove("hidden", "info", "hint");
    if (type === "info") {
      toastMessage.classList.add("info");
    }
    syncBottomHudVisibility();
    if (state.toastTimeoutId) {
      clearTimeout(state.toastTimeoutId);
      state.toastTimeoutId = null;
    }
    if (typeof durationMs === "number" && durationMs > 0) {
      state.toastTimeoutId = setTimeout(() => {
        state.toastTimeoutId = null;
        showDefaultHint();
      }, durationMs);
    }
  }

  function sanitizeFilenameBase(name, extRegex) {
    const stripped = String(name || "")
      .replace(extRegex, "")
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
      .replace(/^\.+/, "")
      .trim();
    return stripped || "converted-document";
  }

  function hasMagicBytes(arrayBuffer, expectedBytes) {
    if (!arrayBuffer || arrayBuffer.byteLength < expectedBytes.length) return false;
    const view = new Uint8Array(arrayBuffer, 0, expectedBytes.length);
    for (let i = 0; i < expectedBytes.length; i++) {
      if (view[i] !== expectedBytes[i]) return false;
    }
    return true;
  }

  /**
   * Clamps slingshot pullback radius proportionally by uiScale and slingshot
   * anchor clearance so narrow mobile screens reach 100% power inside viewport.
   */
  function getEffectiveMaxPull() {
    const uiScale =
      state.uiScale || Math.max(0.58, Math.min(1, state.width / 1150));
    const anchorX =
      state.slingshotAnchor && state.slingshotAnchor.x
        ? state.slingshotAnchor.x
        : 150;
    return Math.max(36, Math.min(115 * uiScale, anchorX - 18));
  }

  /**
   * Scales launch velocity multiplier with horizontal span ratio and max pull
   * so shots reach the right target crate cleanly from 375px phones to 1920px+ monitors.
   */
  function getEffectivePowerMultiplier() {
    const maxPull = getEffectiveMaxPull();
    const fortCenterX =
      state.targetBox && state.targetBox.width
        ? state.targetBox.x + state.targetBox.width / 2
        : state.width * 0.8;
    const anchorX =
      state.slingshotAnchor && state.slingshotAnchor.x
        ? state.slingshotAnchor.x
        : 150;
    const spanRatio = Math.max(0.2, (fortCenterX - anchorX) / 820);
    const targetMaxSpeed = Math.sqrt(1.58 * (820 * spanRatio) * PHYSICS.GRAVITY);
    return targetMaxSpeed / maxPull;
  }

  function getEffectiveProjectileRadius() {
    return HITBOX.PROJECTILE_RADIUS * (state.uiScale || 1);
  }

  /**
   * 4 Distinct Angry Birds-Style Fortress Blueprints
   * Each preset builds multi-material blocks (wood, ice, stone) and cute green
   * DOCX piggies around the "Get Word Documents" target box.
   */
  const FORTRESS_PRESETS = [
    {
      name: "Two-Story Wood & Stone Tower",
      build(bx, by, bw, bh, s) {
        const blocks = [
          // Left porch ice beams strictly left of target card frame
          { x: bx - 36 * s, y: by + bh - 82 * s, w: 15 * s, h: 82 * s, material: "ice", shape: "rect" },
          { x: bx - 58 * s, y: by + bh - 62 * s, w: 15 * s, h: 62 * s, material: "ice", shape: "rect" },
          { x: bx - 62 * s, y: by + bh - 76 * s, w: 45 * s, h: 14 * s, material: "ice", shape: "rect" },
          // Lower wooden pillars strictly flanking the outside of the target crate
          { x: bx - 18 * s, y: by - 14 * s, w: 15 * s, h: bh + 14 * s, material: "wood", shape: "rect" },
          { x: bx + bw + 3 * s, y: by - 14 * s, w: 15 * s, h: bh + 14 * s, material: "wood", shape: "rect" },
          // Middle horizontal wooden roof beam strictly above target card top
          { x: bx - 22 * s, y: by - 28 * s, w: bw + 44 * s, h: 14 * s, material: "wood", shape: "rect" },
          // Upper story frame + stacked horizontal wooden planks
          { x: bx + 6 * s, y: by - 88 * s, w: 16 * s, h: 60 * s, material: "wood", shape: "rect" },
          { x: bx + bw - 22 * s, y: by - 88 * s, w: 16 * s, h: 60 * s, material: "wood", shape: "rect" },
          { x: bx + 28 * s, y: by - 44 * s, w: bw - 56 * s, h: 13 * s, material: "wood", shape: "rect" },
          { x: bx + 28 * s, y: by - 59 * s, w: bw - 56 * s, h: 13 * s, material: "wood", shape: "rect" },
          { x: bx + 2 * s, y: by - 102 * s, w: bw - 4 * s, h: 14 * s, material: "wood", shape: "rect" },
          // Two stone roof triangles on top
          { x: bx + 6 * s, y: by - 138 * s, w: 48 * s, h: 36 * s, material: "stone", shape: "triangle" },
          { x: bx + bw - 54 * s, y: by - 138 * s, w: 48 * s, h: 36 * s, material: "stone", shape: "triangle" },
        ];
        const pigs = [
          { x: bx + bw * 0.5, y: by - 73 * s, r: 13 * s },
        ];
        return { blocks, pigs };
      },
    },
    {
      name: "Wide Wooden Castle",
      build(bx, by, bw, bh, s) {
        const blocks = [
          // Left bay outer & center pillars + right bay outer pillar cleanly outside the crate
          { x: bx - 90 * s, y: by - 10 * s, w: 18 * s, h: bh + 10 * s, material: "wood", shape: "rect" },
          { x: bx - 21 * s, y: by - 10 * s, w: 18 * s, h: bh + 10 * s, material: "wood", shape: "rect" },
          { x: bx + bw + 3 * s, y: by - 10 * s, w: 18 * s, h: bh + 10 * s, material: "wood", shape: "rect" },
          // Ice shield in front of the left porch bay (porchRightX <= cardOuterLeftX)
          { x: bx - 108 * s, y: by + bh - 64 * s, w: 14 * s, h: 64 * s, material: "ice", shape: "rect" },
          // Single continuous castle roof crossbeam cleanly above box.y (beamBottomY = by - 10*s <= by - 4)
          { x: bx - 94 * s, y: by - 25 * s, w: bw + 118 * s, h: 15 * s, material: "wood", shape: "rect" },
          // Battlement blocks along the roof cleanly above the roof beam
          { x: bx - 88 * s, y: by - 51 * s, w: 26 * s, h: 26 * s, material: "stone", shape: "rect" },
          { x: bx - 34 * s, y: by - 51 * s, w: 26 * s, h: 26 * s, material: "wood", shape: "rect" },
          { x: bx + bw * 0.45, y: by - 51 * s, w: 28 * s, h: 26 * s, material: "stone", shape: "rect" },
          { x: bx + bw - 6 * s, y: by - 51 * s, w: 26 * s, h: 26 * s, material: "wood", shape: "rect" },
        ];
        const pigs = [
          { x: bx - 54 * s, y: by + bh - 14 * s, r: 14 * s },
          { x: bx + bw * 0.25, y: by - 37 * s, r: 12 * s },
        ];
        return { blocks, pigs };
      },
    },
    {
      name: "Tall Glass & Wood Spire",
      build(bx, by, bw, bh, s) {
        const blocks = [
          // Stepped wooden & stone base platform cleanly beneath the crate
          { x: bx - 32 * s, y: by + bh + 2 * s, w: bw + 64 * s, h: 14 * s, material: "wood", shape: "rect" },
          { x: bx - 50 * s, y: by + bh + 16 * s, w: bw + 100 * s, h: 14 * s, material: "stone", shape: "rect" },
          // Twin vertical blue ice columns strictly framing outside the crate + front left porch shield
          { x: bx - 22 * s, y: by - 6 * s, w: 18 * s, h: bh + 8 * s, material: "ice", shape: "rect" },
          { x: bx - 52 * s, y: by + bh - 72 * s, w: 16 * s, h: 72 * s, material: "ice", shape: "rect" },
          { x: bx + bw + 4 * s, y: by - 6 * s, w: 18 * s, h: bh + 8 * s, material: "ice", shape: "rect" },
          // Wooden lintel cleanly above crate top (beamBottomY = by - 6*s)
          { x: bx - 28 * s, y: by - 20 * s, w: bw + 56 * s, h: 14 * s, material: "wood", shape: "rect" },
          // Tall narrow wooden tower on top
          { x: bx + 28 * s, y: by - 92 * s, w: 16 * s, h: 72 * s, material: "wood", shape: "rect" },
          { x: bx + bw - 44 * s, y: by - 92 * s, w: 16 * s, h: 72 * s, material: "wood", shape: "rect" },
          { x: bx + 22 * s, y: by - 108 * s, w: bw - 44 * s, h: 16 * s, material: "wood", shape: "rect" },
          // Stone spire capstone
          { x: bx + bw * 0.5 - 24 * s, y: by - 148 * s, w: 48 * s, h: 40 * s, material: "stone", shape: "triangle" },
        ];
        const pigs = [
          { x: bx + bw * 0.5, y: by - 34 * s, r: 13 * s },
        ];
        return { blocks, pigs };
      },
    },
    {
      name: "Pyramid Bunker",
      build(bx, by, bw, bh, s) {
        const blocks = [
          // Row 1: Wide stone & wood base shield cleanly outside left & right of crate
          { x: bx - 74 * s, y: by + bh - 34 * s, w: 34 * s, h: 34 * s, material: "stone", shape: "rect" },
          { x: bx - 40 * s, y: by + bh - 34 * s, w: 32 * s, h: 34 * s, material: "wood", shape: "rect" },
          { x: bx + bw + 4 * s, y: by + bh - 34 * s, w: 30 * s, h: 34 * s, material: "stone", shape: "rect" },
          // Row 2: Stepped wood & ice mid-tier strictly left of crate
          { x: bx - 58 * s, y: by + bh - 68 * s, w: 30 * s, h: 34 * s, material: "wood", shape: "rect" },
          { x: bx - 28 * s, y: by + bh - 86 * s, w: 22 * s, h: 52 * s, material: "ice", shape: "rect" },
          // Row 3: Heavy stone bunker roof slab cleanly above crate top (beamBottomY = by - 6*s)
          { x: bx - 24 * s, y: by - 24 * s, w: bw + 48 * s, h: 18 * s, material: "stone", shape: "rect" },
          { x: bx + 16 * s, y: by - 56 * s, w: 30 * s, h: 32 * s, material: "wood", shape: "rect" },
          { x: bx + bw - 46 * s, y: by - 56 * s, w: 30 * s, h: 32 * s, material: "wood", shape: "rect" },
          { x: bx + 12 * s, y: by - 70 * s, w: bw - 24 * s, h: 14 * s, material: "stone", shape: "rect" },
          // Pyramid peak stone triangle
          { x: bx + bw * 0.5 - 26 * s, y: by - 110 * s, w: 52 * s, h: 40 * s, material: "stone", shape: "triangle" },
        ];
        const pigs = [
          { x: bx + bw * 0.5, y: by - 37 * s, r: 12 * s },
        ];
        return { blocks, pigs };
      },
    },
  ];

  function pickRandomFortressPreset() {
    const count = FORTRESS_PRESETS.length;
    let idx = Math.floor(Math.random() * count);
    if (count > 1 && idx === state.fortressPresetIdx) {
      idx = (idx + 1 + Math.floor(Math.random() * (count - 1))) % count;
    }
    state.fortressPresetIdx = idx;
    buildFortressFromPreset();
  }

  function buildFortressFromPreset() {
    if (state.fortressPresetIdx < 0) return;
    const preset = FORTRESS_PRESETS[state.fortressPresetIdx];
    const box = state.targetBox;
    const s = state.uiScale || 1;

    const built = preset.build(box.x, box.y, box.width, box.height, s);
    const minLeftX = state.launchpad.x + state.launchpad.width + 18;

    state.fortressBlocks = built.blocks.map((b) => ({
      x: Math.round(clamp(b.x, minLeftX, state.width - b.w - 6)),
      y: Math.round(clamp(b.y, 12, state.height - b.h - 14)),
      w: Math.round(b.w),
      h: Math.round(b.h),
      material: b.material,
      shape: b.shape || "rect",
      destroyed: false,
      falling: false,
      vx: 0,
      vy: 0,
      rotation: 0,
      rotSpeed: 0,
      fallTime: 0,
    }));

    state.fortressPigs = built.pigs.map((p) => ({
      x: Math.round(clamp(p.x, minLeftX + p.r, state.width - p.r - 8)),
      y: Math.round(clamp(p.y, 16 + p.r, state.height - p.r - 16)),
      r: Math.round(p.r),
      popped: false,
    }));
  }

  /**
   * Generates two depth layers of tapered grass blades and small 5-petal
   * light-blue flowers anchored along the bottom edge of the canvas.
   */
  function initForegroundGrass() {
    const w = state.width;
    const isNarrow = w < 768;
    const blades = [];
    const flowers = [];

    // Dense lush grass tufts at bottom-left (0..34%) & bottom-right (66%..100%),
    // plus shorter blades across the center base edge for seamless blending
    const step = isNarrow ? 7 : 8;
    for (let x = -4; x <= w + 4; x += step) {
      const normX = x / Math.max(1, w);
      const isCorner = normX < 0.34 || normX > 0.66;
      const centerFade = isCorner ? 1 : 0.42;

      // Back layer (#7CB342 olive green)
      blades.push({
        x: x + (Math.random() - 0.5) * 4,
        width: (isNarrow ? 5.5 : 7) + Math.random() * 4,
        height: ((isCorner ? 26 : 12) + Math.random() * (isCorner ? 34 : 14)) * centerFade,
        lean: (Math.random() - 0.5) * 14,
        swayAmplitude: (3.2 + Math.random() * 4.2) * centerFade,
        layer: 0,
        color: "#7CB342",
      });

      // Front layer (#9CCC65 and #8BC34A fresh meadow green)
      if (isCorner || Math.random() < 0.55) {
        blades.push({
          x: x + (Math.random() - 0.5) * 5,
          width: (isNarrow ? 4.5 : 6) + Math.random() * 3.5,
          height: ((isCorner ? 20 : 9) + Math.random() * (isCorner ? 28 : 11)) * centerFade,
          lean: (Math.random() - 0.5) * 16,
          swayAmplitude: (4.0 + Math.random() * 4.8) * centerFade,
          layer: 1,
          color: Math.random() < 0.5 ? "#9CCC65" : "#8BC34A",
        });
      }
    }

    // Small 5-petal light-blue flowers (#BAE6FD with #FDE047 centers)
    const flowerPositions = isNarrow
      ? [0.09, 0.21, 0.80, 0.91]
      : [0.06, 0.14, 0.24, 0.77, 0.86, 0.94];

    for (const ratio of flowerPositions) {
      flowers.push({
        x: Math.round(w * ratio + (Math.random() - 0.5) * 12),
        height: (isNarrow ? 28 : 36) + Math.random() * 18,
        lean: (Math.random() - 0.5) * 10,
        swayAmplitude: 4.2 + Math.random() * 2.5,
        petalRadius: isNarrow ? 3.2 : 4.0,
      });
    }

    state.grassBlades = blades;
    state.grassFlowers = flowers;
  }

  function initSkyDetails() {
    const w = Math.max(320, state.width || window.innerWidth || 1280);
    const cloudConfigs = [
      {
        xRatio: 0.22,
        yRatio: 0.11,
        scale: 1.05,
        speedPerFrame: 0.15,
        puffs: [
          { dx: -34, dy: 8, r: 19 },
          { dx: -14, dy: -6, r: 25 },
          { dx: 14, dy: -4, r: 23 },
          { dx: 36, dy: 9, r: 18 },
          { dx: 2, dy: 11, r: 22 },
        ],
      },
      {
        xRatio: 0.56,
        yRatio: 0.21,
        scale: 0.86,
        speedPerFrame: 0.22,
        puffs: [
          { dx: -28, dy: 7, r: 17 },
          { dx: -8, dy: -5, r: 22 },
          { dx: 16, dy: -1, r: 19 },
          { dx: 32, dy: 9, r: 15 },
        ],
      },
      {
        xRatio: 0.82,
        yRatio: 0.31,
        scale: 0.96,
        speedPerFrame: 0.29,
        puffs: [
          { dx: -32, dy: 8, r: 18 },
          { dx: -11, dy: -6, r: 24 },
          { dx: 14, dy: -5, r: 22 },
          { dx: 34, dy: 8, r: 17 },
        ],
      },
      {
        xRatio: 0.39,
        yRatio: 0.39,
        scale: 0.74,
        speedPerFrame: 0.35,
        puffs: [
          { dx: -24, dy: 6, r: 15 },
          { dx: -4, dy: -4, r: 20 },
          { dx: 18, dy: 2, r: 17 },
          { dx: 30, dy: 8, r: 13 },
        ],
      },
    ];

    state.skyClouds = cloudConfigs.map((cfg) => {
      let maxExtent = 0;
      for (const puff of cfg.puffs) {
        maxExtent = Math.max(maxExtent, Math.abs(puff.dx) + puff.r);
      }
      return {
        x: cfg.xRatio * w,
        yRatio: cfg.yRatio,
        scale: cfg.scale,
        speedPerFrame: cfg.speedPerFrame,
        halfWidth: maxExtent * cfg.scale,
        puffs: cfg.puffs,
      };
    });

    state.skyFlock = {
      active: true,
      x: w * 0.32,
      yRatio: 0.16,
      speed: 28,
      cooldown: 0,
      birds: [
        { dx: 0, dy: 0, size: 6.5, flapPhase: 0.0, flapSpeed: 4.8 },
        { dx: -18, dy: 9, size: 5.5, flapPhase: 1.4, flapSpeed: 5.2 },
        { dx: -24, dy: -8, size: 5.0, flapPhase: 2.7, flapSpeed: 5.0 },
      ],
    };
  }

  function initAmbientStars() {
    const count = 110;
    const starTints = ["#FFFFFF", "#FFFFFF", "#E0F2FE", "#FEF08A"];
    state.stars = [];
    for (let i = 0; i < count; i++) {
      state.stars.push({
        x: 0.02 + Math.random() * 0.96,
        y: 0.04 + Math.random() * 0.78,
        r: 0.65 + Math.random() * 1.65,
        alpha: 0.35 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
        twinkleSpeed: 1.4 + Math.random() * 2.6,
        color: starTints[i % starTints.length],
        sparkle: i % 8 === 0,
      });
    }
  }

  function recalculateLayout() {
    const viewW = state.width;
    const viewH = state.height;
    const uiScale = Math.max(0.58, Math.min(1, viewW / 1150));
    const isCompact = viewW < 700;
    state.uiScale = uiScale;
    state.isCompact = isCompact;

    const groundY = viewH - (isCompact ? 76 : 64);

    // Left Platform & Slingshot Anchor
    const slingshotAnchorX = Math.round(
      isCompact ? Math.max(72, viewW * 0.17) : Math.max(150, viewW * 0.16)
    );
    const platWidth = Math.round(clamp(194 * uiScale, 98, 204));
    const platHeight = Math.round(clamp(54 * uiScale, 40, 56));
    const platX = Math.round(
      clamp(slingshotAnchorX - platWidth * 0.66, 8, Math.max(8, slingshotAnchorX - 42))
    );
    const headerBottom = appHeader ? appHeader.getBoundingClientRect().bottom : 60;
    const minPlatY = Math.round(headerBottom + 74 * uiScale);
    const maxPlatY = Math.max(minPlatY, groundY - platHeight - 14);
    const platY = Math.round(clamp(viewH * 0.68, minPlatY, maxPlatY));

    state.launchpad = {
      x: platX,
      y: platY,
      width: platWidth,
      height: platHeight,
    };

    const prevAnchorX = state.slingshotAnchor.x;
    const prevAnchorY = state.slingshotAnchor.y;

    // Character & Slingshot Anchor resting atop the launchpad
    state.character = {
      x: Math.round(platX + platWidth * 0.28),
      y: platY,
    };

    state.slingshotAnchor = {
      x: slingshotAnchorX,
      y: Math.round(platY - 68 * uiScale),
    };

    // Right Target Fort & Card Anchor
    const boxW = Math.round(clamp(204 * uiScale, 114, 212));
    const boxH = Math.round(clamp(126 * uiScale, 84, 130));
    const desiredFortCenterX = isCompact
      ? viewW - Math.max(85, viewW * 0.21)
      : viewW - Math.max(210, viewW * 0.20);
    const minTargetX = platX + platWidth + Math.round((isCompact ? 42 : 96) * uiScale);
    const rightPadding = isCompact ? 10 : 20;
    const targetX = Math.round(
      clamp(
        desiredFortCenterX - boxW / 2,
        minTargetX,
        Math.max(minTargetX, viewW - boxW - rightPadding)
      )
    );

    const minTargetY = Math.max(
      HITBOX.HEADER_HEIGHT + Math.round(145 * uiScale),
      headerBottom + Math.round(105 * uiScale)
    );
    const maxTargetY = Math.max(minTargetY + 12, groundY - boxH - 12);
    const targetY = Math.round(clamp(viewH * 0.54, minTargetY, maxTargetY));

    state.targetBox = {
      x: targetX,
      y: targetY,
      width: boxW,
      height: boxH,
    };

    if (
      state.gameState === GAME_STATES.WAITING_FOR_PDF ||
      state.gameState === GAME_STATES.READY ||
      state.gameState === GAME_STATES.AIMING
    ) {
      buildFortressFromPreset();
    }

    // Keep projectile anchored when waiting/ready, or re-sync aiming offset cleanly on resize
    if (
      state.gameState === GAME_STATES.WAITING_FOR_PDF ||
      state.gameState === GAME_STATES.READY
    ) {
      resetProjectileToHand();
    } else if (state.gameState === GAME_STATES.AIMING) {
      if (state.aim.pointerId === "keyboard") {
        previewKeyboardAim();
      } else {
        const dx = state.aim.pullX - prevAnchorX;
        const dy = state.aim.pullY - prevAnchorY;
        computeAimFromPointer(state.slingshotAnchor.x + dx, state.slingshotAnchor.y + dy);
        state.projectile.x = state.aim.pullX;
        state.projectile.y = state.aim.pullY;
      }
    }

    syncTargetOverlayPosition();
  }

  function syncCompressionSettingsPosition() {
    const headerEl = appHeader || document.querySelector(".app-header");
    if (!compressionSettings || !headerEl) return;
    const headerBottom = headerEl.getBoundingClientRect().bottom;
    compressionSettings.style.top = `${headerBottom + 10}px`;
  }

  function resizeCanvas() {
    const headerH = appHeader ? appHeader.getBoundingClientRect().height : 60;
    document.documentElement.style.setProperty(
      "--header-actual-h",
      `${Math.round(headerH)}px`
    );
    syncCompressionSettingsPosition();
    const rect = (arenaContainer || canvas).getBoundingClientRect();
    const viewW = Math.max(280, Math.round(rect.width || window.innerWidth));
    const viewH = Math.max(260, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    state.width = viewW;
    state.height = viewH;
    state.dpr = dpr;

    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    recalculateLayout();
    initForegroundGrass();
  }

  function syncTargetOverlayPosition() {
    const box = state.targetBox;
    targetOverlay.style.left = `${box.x + box.width / 2}px`;
    targetOverlay.style.top = `${box.y + box.height / 2 + 12}px`;
  }

  function setTargetOverlayVisible(visible) {
    if (visible) {
      syncTargetOverlayPosition();
      targetOverlay.classList.remove("hidden");
    } else {
      targetOverlay.classList.add("hidden");
    }
  }

  function resetProjectileToHand() {
    state.projectile.x = state.slingshotAnchor.x;
    state.projectile.y = state.slingshotAnchor.y;
    state.projectile.vx = 0;
    state.projectile.vy = 0;
    state.projectile.rotation = 0;
    state.projectile.angularVelocity = 0;
    state.projectile.scale = 1;
    state.projectile.trail = [];
    state.projectile.flightTime = 0;
  }

  function clearConvertedResult() {
    if (state.convertedResult && state.convertedResult.url) {
      URL.revokeObjectURL(state.convertedResult.url);
    }
    state.convertedResult = null;
    setTargetOverlayVisible(false);
  }

  /* ============================================================================
   * 6. CLIENT-SIDE PDF EXTRACTION (pdf.js) & DOCX GENERATION (docx)
   * ============================================================================ */

  /**
   * Collects visual text lines from a PDF.js page's textContent items,
   * preserving baseline clustering, horizontal spaces, and left/right bounds.
   */
  function extractRawPageLines(textContent) {
    const items = (textContent && textContent.items) || [];
    if (!items.length) return [];

    const lines = [];
    let currentLine = [];
    let lastY = null;
    let lastFontSize = 12;

    for (const item of items) {
      const str = item.str;
      if (typeof str !== "string") continue;

      const transform = item.transform || [12, 0, 0, 12, 0, 0];
      const scaleX = Math.hypot(transform[0] || 0, transform[1] || 0);
      const scaleY = Math.hypot(transform[2] || 0, transform[3] || 0);
      const fontSize = Math.max(6, scaleY || scaleX || item.height || 12);
      const x = transform[4] || 0;
      const y = transform[5] || 0;
      const width = item.width || 0;

      const yThreshold = Math.max(4, Math.min(lastFontSize, fontSize) * 0.52);
      if (lastY !== null && Math.abs(y - lastY) > yThreshold) {
        if (currentLine.length > 0) {
          lines.push(finalizeLine(currentLine, lastY, lastFontSize));
          currentLine = [];
        }
      }

      if (str.length > 0) {
        currentLine.push({ x, y, width, fontSize, str });
      }

      lastY = y;
      lastFontSize = fontSize;

      if (item.hasEOL && currentLine.length > 0) {
        lines.push(finalizeLine(currentLine, lastY, lastFontSize));
        currentLine = [];
        lastY = null;
      }
    }

    if (currentLine.length > 0) {
      lines.push(finalizeLine(currentLine, lastY || 0, lastFontSize));
    }

    return lines.filter((line) => line.text.length > 0);
  }

  /**
   * Computes a character-weighted median font size across all pages so
   * Heading 1 and Heading 2 detection remains reliable even on title pages.
   */
  function computeDocumentBodyFontSize(pageLineGroups) {
    const samples = [];
    for (const lines of pageLineGroups) {
      for (const line of lines) {
        const weight = Math.max(1, Math.min(40, Math.ceil(line.text.length / 4)));
        for (let i = 0; i < weight; i++) {
          samples.push(line.fontSize);
        }
      }
    }
    if (!samples.length) return 12;
    samples.sort((a, b) => a - b);
    return samples[Math.floor(samples.length / 2)] || 12;
  }

  /**
   * Structures a page's raw lines into semantic DOCX blocks:
   * - Heading 1 / Heading 2 based on font size hierarchy
   * - Native Word bullet items & indented numbered lists
   * - Paragraphs with measured line spacing and paragraph breaks
   */
  function buildStructuredBlocksForPage(lines, pageNum, bodyFontSize) {
    if (!lines.length) return [];

    const leftMargins = lines.map((l) => l.x).sort((a, b) => a - b);
    const bodyLeftX = leftMargins[Math.floor(leftMargins.length * 0.15)] || 0;
    const rightEdges = lines.map((l) => l.endX).sort((a, b) => a - b);
    const contentRightX = rightEdges[Math.floor(rightEdges.length * 0.85)] || bodyLeftX + 360;

    const bulletRegex = /^([•●◦▪▫‣⁃∙➢➤✓✔□■]|\-(?=\s)|\*)\s+(.+)$/;
    const numberedRegex = /^(\d{1,3}[.)]|[a-zA-Z][.)])\s+(.+)$/;

    const blocks = [];
    let buffer = null;
    let prevLine = null;

    function flushBuffer() {
      if (!buffer) return;
      const avgDropRatio =
        buffer.dropRatios.length > 0
          ? buffer.dropRatios.reduce((a, b) => a + b, 0) / buffer.dropRatios.length
          : 1.25;
      const lineSpacingTwips = clamp(Math.round(avgDropRatio * 215), 240, 420);
      blocks.push({
        kind: buffer.kind,
        text: buffer.text.trim(),
        bulletLevel: buffer.bulletLevel,
        lineSpacingTwips,
      });
      buffer = null;
    }

    for (const line of lines) {
      const bulletMatch = line.text.match(bulletRegex);
      const numberedMatch = !bulletMatch ? line.text.match(numberedRegex) : null;

      let kind = "body";
      let cleanText = line.text;
      let bulletLevel = 0;

      if (bulletMatch) {
        kind = "bullet";
        cleanText = bulletMatch[2].trim();
        bulletLevel = clamp(
          Math.round(Math.max(0, line.x - bodyLeftX) / (bodyFontSize * 1.35)),
          0,
          3
        );
      } else if (numberedMatch) {
        kind = "numbered";
        bulletLevel = clamp(
          Math.round(Math.max(0, line.x - bodyLeftX) / (bodyFontSize * 1.35)),
          0,
          3
        );
      } else if (line.fontSize >= bodyFontSize * 1.42 && line.text.length <= 140) {
        kind = "h1";
      } else if (line.fontSize >= bodyFontSize * 1.16 && line.text.length <= 140) {
        kind = "h2";
      }

      const verticalDrop = prevLine ? prevLine.y - line.y : 0;
      const lineHeight = prevLine ? Math.max(prevLine.fontSize, line.fontSize) : line.fontSize;
      const dropRatio = lineHeight > 0 ? verticalDrop / lineHeight : 1.25;

      const prevLooksLikeShortParagraphEnd =
        prevLine &&
        /[.!?:"”)]$/.test(prevLine.text) &&
        prevLine.endX < contentRightX - bodyFontSize * 4.5;

      const hasFirstLineIndent =
        prevLine &&
        kind === "body" &&
        buffer &&
        buffer.kind === "body" &&
        line.x - prevLine.x > bodyFontSize * 1.1 &&
        line.x > bodyLeftX + bodyFontSize * 0.8;

      const startsNewBlock =
        !buffer ||
        kind !== buffer.kind ||
        kind === "bullet" ||
        kind === "numbered" ||
        dropRatio > 1.42 ||
        dropRatio < -1.8 ||
        prevLooksLikeShortParagraphEnd ||
        hasFirstLineIndent;

      if (startsNewBlock) {
        flushBuffer();
        buffer = {
          kind,
          text: cleanText,
          bulletLevel,
          dropRatios: [],
        };
      } else {
        if (dropRatio >= 0.8 && dropRatio <= 1.8) {
          buffer.dropRatios.push(dropRatio);
        }
        if (buffer.text.endsWith("-") && !buffer.text.endsWith(" -")) {
          buffer.text = buffer.text.slice(0, -1) + cleanText;
        } else {
          buffer.text += " " + cleanText;
        }
      }

      prevLine = line;
    }

    flushBuffer();

    if (!blocks.length) {
      blocks.push({
        kind: "body",
        text: `[Page ${pageNum}: No extractable text found.]`,
        bulletLevel: 0,
        lineSpacingTwips: 276,
      });
    }

    return blocks;
  }

  function finalizeLine(tokens, y, fontSize) {
    // Sort tokens left-to-right within the same visual line
    const sorted = [...tokens].sort((a, b) => a.x - b.x);
    let text = "";
    let prevEndX = null;
    let firstX = sorted.length ? sorted[0].x : 0;

    for (const tok of sorted) {
      if (!tok.str) continue;
      if (prevEndX !== null) {
        const gap = tok.x - prevEndX;
        const spaceThreshold = Math.max(2, tok.fontSize * 0.22);
        if (
          gap > spaceThreshold &&
          !text.endsWith(" ") &&
          !tok.str.startsWith(" ")
        ) {
          text += " ";
        }
      }
      text += tok.str;
      prevEndX = tok.x + tok.width;
    }

    return {
      text: text.replace(/\s+/g, " ").trim(),
      x: firstX,
      endX: prevEndX ?? firstX,
      y,
      fontSize,
    };
  }

  function isStateLocked() {
    return (
      state.gameState === GAME_STATES.FLYING ||
      state.gameState === GAME_STATES.CONVERTING
    );
  }

  function finalizeLoadedFile(file, arrayBuffer, numPages, options = {}) {
    flightGenerationId += 1;
    state.activeFlightGenId = flightGenerationId;

    if (state.missReloadTimeoutId) {
      clearTimeout(state.missReloadTimeoutId);
      state.missReloadTimeoutId = null;
    }
    if (missToast) {
      missToast.classList.remove("animate");
      missToast.classList.add("hidden");
    }

    clearConvertedResult();
    if (!options.preserveQueues) {
      state.birdQueue = [];
      state.mergedCount = 0;
      state.imageQueue = [];
    }
    state.crateReaction = { shakeTimer: 0, stackTimer: 0 };
    pickRandomFortressPreset();
    state.loadedPdf = {
      name: file.name,
      bytes: arrayBuffer,
      file,
      numPages,
    };
    state.hasDraggedOnce = false;
    state.birdReaction = { mood: "IDLE", timer: 0 };
    state.floatingNotice = null;
    state.conversionProgress = 0;
    state.conversionError = null;
    resetProjectileToHand();

    state.gameState = GAME_STATES.READY;
    SoundFX.playLoad();
    const readyMsg = options.readyMessage || STEP_2_LOADED_HINT;
    showToast(readyMsg, "info", 0);
    announce(readyMsg);
  }

  async function validateAndReadPdf(file) {
    const lowerName = (file && file.name ? file.name : "").toLowerCase();
    const isPdf = file && (file.type === "application/pdf" || lowerName.endsWith(".pdf"));
    if (!isPdf) {
      throw Object.assign(new Error("Please upload a valid .pdf file."), { userMessage: "Please upload a valid .pdf file." });
    }
    const arrayBuffer = await file.arrayBuffer();
    if (!hasMagicBytes(arrayBuffer, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
      throw Object.assign(new Error("Invalid magic bytes"), { userMessage: "Invalid or corrupted PDF file" });
    }
    const loadingTask = window.pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer.slice(0)),
    });
    const pdfDoc = await loadingTask.promise;
    const numPages = pdfDoc.numPages;
    await pdfDoc.destroy();
    if (!numPages || numPages < 1) {
      throw Object.assign(new Error("Zero pages"), { userMessage: "Invalid or corrupted PDF file" });
    }
    return {
      file,
      name: file.name,
      bytes: arrayBuffer,
      numPages,
    };
  }

  function detectImageTypeFromBytes(arrayBuffer) {
    if (hasMagicBytes(arrayBuffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
      return "image/png";
    }
    if (hasMagicBytes(arrayBuffer, [0xff, 0xd8, 0xff])) {
      return "image/jpeg";
    }
    if (
      arrayBuffer &&
      arrayBuffer.byteLength >= 12 &&
      hasMagicBytes(arrayBuffer, [0x52, 0x49, 0x46, 0x46])
    ) {
      const view = new Uint8Array(arrayBuffer, 8, 4);
      if (view[0] === 0x57 && view[1] === 0x45 && view[2] === 0x42 && view[3] === 0x50) {
        return "image/webp";
      }
    }
    return null;
  }

  async function validateAndReadImage(file) {
    const arrayBuffer = await file.arrayBuffer();
    const mime = detectImageTypeFromBytes(arrayBuffer);
    if (!mime) {
      throw Object.assign(new Error("Unsupported image magic bytes"), {
        userMessage: `Invalid or corrupted image file: "${file.name}". Use PNG, JPEG, or WebP.`,
      });
    }

    const blob = new Blob([arrayBuffer], { type: mime });
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("Image decode failed"));
        image.src = objectUrl;
      });

      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (!width || !height) {
        throw new Error("Empty image dimensions");
      }

      let embedFormat = mime === "image/jpeg" ? "JPEG" : "PNG";
      let embedData;
      if (mime === "image/webp") {
        const off = document.createElement("canvas");
        off.width = width;
        off.height = height;
        off.getContext("2d").drawImage(img, 0, 0, width, height);
        embedData = off.toDataURL("image/png");
        embedFormat = "PNG";
      } else {
        embedData = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error("FileReader failed"));
          reader.readAsDataURL(blob);
        });
      }

      return {
        file,
        name: file.name,
        width,
        height,
        embedData,
        embedFormat,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  /**
   * Loads & validates uploaded files (single or multi) based on currentMode.
   */
  async function handlePdfUpload(fileOrFiles) {
    const files = Array.isArray(fileOrFiles)
      ? fileOrFiles.filter(Boolean)
      : fileOrFiles && typeof fileOrFiles.length === "number"
        ? Array.from(fileOrFiles).filter(Boolean)
        : fileOrFiles
          ? [fileOrFiles]
          : [];
    if (files.length === 0) return;

    if (isStateLocked()) {
      showToast("Wait for launch/conversion to finish");
      announce("Wait for launch or conversion to finish before loading another file.");
      return;
    }

    if (currentMode === "merge-pdf") {
      if (!window.PDFLib || !window.pdfjsLib) {
        showToast("PDF merge libraries are still loading or unreachable.");
        return;
      }
      if (files.length < 2) {
        const msg = "Please select 2 to 10 PDF files to merge.";
        showToast(msg);
        announce(msg);
        return;
      }
      if (files.length > 10) {
        const msg = "Maximum 10 PDF files allowed for Merge PDF.";
        showToast(msg);
        announce(msg);
        return;
      }

      const validatedQueue = [];
      try {
        for (const f of files) {
          const item = await validateAndReadPdf(f);
          validatedQueue.push(item);
        }
      } catch (err) {
        console.warn("Merge PDF validation failed:", err);
        const msg =
          err && err.name === "PasswordException"
            ? "Encrypted/password-protected PDFs are not supported"
            : (err && err.userMessage) || "Invalid or corrupted PDF file";
        showToast(msg);
        announce(msg);
        return;
      }

      state.birdQueue = validatedQueue;
      state.mergedCount = 0;
      state.imageQueue = [];
      finalizeLoadedFile(
        validatedQueue[0].file,
        validatedQueue[0].bytes,
        validatedQueue[0].numPages,
        {
          preserveQueues: true,
          readyMessage: `${STEP_2_LOADED_HINT} (${validatedQueue.length} PDFs queued)`,
        }
      );
      return;
    }

    if (currentMode === "img-to-pdf") {
      if (!window.jspdf) {
        showToast("PDF generation library is still loading or unreachable.");
        return;
      }
      const validatedImages = [];
      try {
        for (const f of files) {
          const item = await validateAndReadImage(f);
          validatedImages.push(item);
        }
      } catch (err) {
        console.warn("Image validation failed:", err);
        const msg =
          (err && err.userMessage) ||
          "Invalid or corrupted image file. Use PNG, JPEG, or WebP.";
        showToast(msg);
        announce(msg);
        return;
      }

      state.birdQueue = [];
      state.mergedCount = 0;
      state.imageQueue = validatedImages;
      finalizeLoadedFile(
        validatedImages[0].file,
        null,
        validatedImages.length,
        {
          preserveQueues: true,
          readyMessage: `${STEP_2_LOADED_HINT} (${validatedImages.length} ${validatedImages.length === 1 ? "image" : "images"} queued)`,
        }
      );
      return;
    }

    const file = files[0];
    const lowerName = file.name.toLowerCase();

    if (currentMode === "docx-to-pdf") {
      const isDocx =
        file.type ===
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
        lowerName.endsWith(".docx");

      if (!isDocx) {
        showToast("Please upload a valid .docx file.");
        announce("Invalid file type. Please upload a Word .docx file.");
        return;
      }

      if (!window.mammoth || !window.jspdf) {
        showToast("Word-to-PDF libraries are still loading or unreachable.");
        return;
      }

      try {
        const arrayBuffer = await file.arrayBuffer();
        if (!hasMagicBytes(arrayBuffer, [0x50, 0x4b])) {
          const msg = "Invalid or corrupted Word (.docx) file.";
          showToast(msg);
          announce(msg);
          return;
        }
        if (window.JSZip) {
          const zip = await window.JSZip.loadAsync(arrayBuffer.slice(0));
          if (!zip.file("word/document.xml")) {
            const msg = "Invalid .docx structure (missing word/document.xml).";
            showToast(msg);
            announce(msg);
            return;
          }
        }

        finalizeLoadedFile(file, arrayBuffer, 1);
      } catch (err) {
        console.warn("Failed to read DOCX:", err);
        const msg = "Invalid or corrupted Word (.docx) file.";
        showToast(msg);
        announce(msg);
      }
      return;
    }

    if (currentMode === "pptx-to-pdf") {
      const isPptx =
        file.type ===
          "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
        lowerName.endsWith(".pptx");

      if (!isPptx) {
        showToast("Please upload a valid .pptx file.");
        announce("Invalid file type. Please upload a PowerPoint .pptx file.");
        return;
      }

      if (!window.JSZip || !window.jspdf) {
        showToast("PPT-to-PDF libraries are still loading or unreachable.");
        return;
      }

      try {
        const arrayBuffer = await file.arrayBuffer();
        if (!hasMagicBytes(arrayBuffer, [0x50, 0x4b])) {
          const msg = "Invalid or corrupted PowerPoint (.pptx) file.";
          showToast(msg);
          announce(msg);
          return;
        }
        const zip = await window.JSZip.loadAsync(arrayBuffer.slice(0));
        let slideCount = 0;
        zip.forEach((relPath, entry) => {
          if (!entry.dir && /^ppt\/slides\/slide\d+\.xml$/i.test(relPath)) {
            slideCount += 1;
          }
        });
        if (slideCount === 0) {
          const msg = "Invalid .pptx presentation (no slides found).";
          showToast(msg);
          announce(msg);
          return;
        }

        finalizeLoadedFile(file, arrayBuffer, slideCount);
      } catch (err) {
        console.warn("Failed to read PPTX:", err);
        const msg = "Invalid or corrupted PowerPoint (.pptx) file.";
        showToast(msg);
        announce(msg);
      }
      return;
    }

    if (
      !window.pdfjsLib ||
      (currentMode === "pdf-to-docx" && !window.docx) ||
      (currentMode === "pdf-to-pptx" && !window.PptxGenJS) ||
      (currentMode === "pdf-to-img" && !window.JSZip) ||
      (currentMode === "compress-pdf" && !window.jspdf)
    ) {
      showToast("PDF processing libraries are still loading or unreachable.");
      return;
    }

    try {
      const validated = await validateAndReadPdf(file);
      finalizeLoadedFile(validated.file, validated.bytes, validated.numPages);
    } catch (err) {
      console.warn("Failed to parse PDF:", err);
      const msg =
        err && err.name === "PasswordException"
          ? "Encrypted/password-protected PDFs are not supported"
          : (err && err.userMessage) || "Invalid or corrupted PDF file";
      showToast(msg);
      announce(msg);
    }
  }

  /**
   * Converts the loaded PDF page-by-page into a structured .docx Blob via docx.js,
   * preserving Heading 1 / Heading 2 hierarchy, bullet points, line spacing, and page breaks.
   */
  async function convertPdfToDocx(loadedPdf, onPageProgress) {
    const pdf = await window.pdfjsLib.getDocument({
      data: new Uint8Array(loadedPdf.bytes.slice(0)),
    }).promise;

    const children = [];
    const pageLineGroups = [];
    let totalParagraphs = 0;

    try {
      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const textContent = await page.getTextContent();
        pageLineGroups.push(extractRawPageLines(textContent));
        if (onPageProgress) {
          onPageProgress(pageNum, pdf.numPages);
        }
      }

      const bodyFontSize = computeDocumentBodyFontSize(pageLineGroups);

      for (let idx = 0; idx < pageLineGroups.length; idx++) {
        const pageNum = idx + 1;
        const blocks = buildStructuredBlocksForPage(
          pageLineGroups[idx],
          pageNum,
          bodyFontSize
        );

        if (pageNum > 1) {
          // Preserve page boundaries in the output Word document
          children.push(
            new window.docx.Paragraph({
              children: [new window.docx.PageBreak()],
            })
          );
        }

        if (blocks.length === 0) {
          children.push(
            new window.docx.Paragraph({
              children: [
                new window.docx.TextRun({
                  text: `[Page ${pageNum}: No extractable text (page may contain scanned graphics or images).]`,
                  italics: true,
                  color: "64748B",
                }),
              ],
              spacing: { after: 160 },
            })
          );
          totalParagraphs += 1;
        } else {
          for (const block of blocks) {
            if (block.kind === "h1") {
              children.push(
                new window.docx.Paragraph({
                  heading: window.docx.HeadingLevel.HEADING_1,
                  children: [
                    new window.docx.TextRun({
                      text: block.text,
                      bold: true,
                    }),
                  ],
                  spacing: { before: 260, after: 140 },
                })
              );
            } else if (block.kind === "h2") {
              children.push(
                new window.docx.Paragraph({
                  heading: window.docx.HeadingLevel.HEADING_2,
                  children: [
                    new window.docx.TextRun({
                      text: block.text,
                      bold: true,
                    }),
                  ],
                  spacing: { before: 200, after: 110 },
                })
              );
            } else if (block.kind === "bullet") {
              children.push(
                new window.docx.Paragraph({
                  bullet: { level: block.bulletLevel },
                  children: [
                    new window.docx.TextRun({
                      text: block.text,
                    }),
                  ],
                  spacing: {
                    before: 30,
                    after: 80,
                    line: block.lineSpacingTwips,
                  },
                })
              );
            } else if (block.kind === "numbered") {
              children.push(
                new window.docx.Paragraph({
                  indent: {
                    left: 360 * (block.bulletLevel + 1),
                    hanging: 220,
                  },
                  children: [
                    new window.docx.TextRun({
                      text: block.text,
                    }),
                  ],
                  spacing: {
                    before: 30,
                    after: 80,
                    line: block.lineSpacingTwips,
                  },
                })
              );
            } else {
              children.push(
                new window.docx.Paragraph({
                  children: [
                    new window.docx.TextRun({
                      text: block.text,
                    }),
                  ],
                  spacing: {
                    after: 150,
                    line: block.lineSpacingTwips,
                  },
                })
              );
            }
            totalParagraphs += 1;
          }
        }
      }
    } finally {
      await pdf.destroy();
    }

    const baseName = sanitizeFilenameBase(loadedPdf.name, /\.pdf$/i);
    const doc = new window.docx.Document({
      creator: "SlingshotPDF",
      title: baseName,
      description: "Converted client-side with SlingshotPDF",
      styles: {
        default: {
          document: {
            run: {
              font: "Calibri",
              size: 22, // 11pt
            },
            paragraph: {
              spacing: { line: 276, after: 140 },
            },
          },
          heading1: {
            run: {
              font: "Calibri",
              size: 36, // 18pt
              bold: true,
              color: "0F172A",
            },
            paragraph: {
              spacing: { before: 260, after: 140 },
            },
          },
          heading2: {
            run: {
              font: "Calibri",
              size: 28, // 14pt
              bold: true,
              color: "1E293B",
            },
            paragraph: {
              spacing: { before: 200, after: 110 },
            },
          },
        },
      },
      sections: [
        {
          properties: {},
          children,
        },
      ],
    });

    const blob = await window.docx.Packer.toBlob(doc);
    return {
      blob,
      filename: `${baseName}.docx`,
      pageCount: pageLineGroups.length,
      paragraphCount: totalParagraphs,
    };
  }

  function triggerBlobDownload(url, filename) {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  /* ============================================================================
   * 7. HIT, MISS, PARTICLE EFFECTS & CONVERSION ORCHESTRATION
   * ============================================================================ */

  function spawnCelebrationBurst(cx, cy) {
    const colors = [
      THEME.EMERALD,
      THEME.CYAN,
      "#a7f3d0",
      THEME.CORAL,
      "#fbbf24",
      THEME.TEXT_PRIMARY,
    ];

    for (let i = 0; i < 56; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 130 + Math.random() * 440;
      state.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 90,
        size: 3 + Math.random() * 5,
        color: colors[i % colors.length],
        life: 0,
        maxLife: 0.65 + Math.random() * 0.65,
        gravity: 460,
        drag: 0.985,
        isSquare: i % 3 === 0,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 12,
      });
    }

    state.shockwaves.push({
      x: cx,
      y: cy,
      radius: 14,
      maxRadius: 150,
      alpha: 0.9,
      color: THEME.EMERALD,
    });
  }

  function spawnTrailParticle(x, y) {
    state.particles.push({
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 8,
      vx: (Math.random() - 0.5) * 35,
      vy: (Math.random() - 0.5) * 35,
      size: 2 + Math.random() * 2.5,
      color: Math.random() > 0.45 ? THEME.CORAL : THEME.CYAN,
      life: 0,
      maxLife: 0.32 + Math.random() * 0.18,
      gravity: 0,
      drag: 0.95,
      isSquare: false,
      rotation: 0,
      rotSpeed: 0,
    });
  }

  function spawnDustCloud(cx, cy, count = 10, rgb = "232, 224, 210") {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 22 + Math.random() * 88;
      state.particles.push({
        x: cx + (Math.random() - 0.5) * 26,
        y: cy + (Math.random() - 0.5) * 20,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.55 - 24,
        size: 12 + Math.random() * 14,
        growRate: 34 + Math.random() * 28,
        color: `rgba(${rgb}, 0.52)`,
        life: 0,
        maxLife: 0.52 + Math.random() * 0.38,
        gravity: -22,
        drag: 0.94,
        isDust: true,
        isSquare: false,
        rotation: 0,
        rotSpeed: 0,
      });
    }
  }

  function spawnCratePlankDebris(cx, cy, impactVx = 0, impactVy = 0, count = 14) {
    const woodFills = ["#D97706", "#B45309", "#92400E", "#C2410C"];
    for (let i = 0; i < count; i++) {
      const angle = (Math.random() - 0.5) * Math.PI * 1.9;
      const speed = 135 + Math.random() * 310;
      const pw = 16 + Math.random() * 16;
      const ph = 5 + Math.random() * 4.5;
      state.particles.push({
        x: cx + (Math.random() - 0.5) * 44,
        y: cy + (Math.random() - 0.5) * 34,
        vx: Math.cos(angle) * speed + impactVx * 0.16,
        vy: Math.sin(angle) * speed - 125 + impactVy * 0.08,
        size: pw,
        plankW: pw,
        plankH: ph,
        color: woodFills[i % woodFills.length],
        life: 0,
        maxLife: 0.72 + Math.random() * 0.45,
        gravity: 610,
        drag: 0.985,
        isPlank: true,
        isSquare: false,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 16,
      });
    }
  }

  function spawnBlockDebris(block, impactVx = 0, impactVy = 0) {
    const isIce = block.material === "ice";
    const isStone = block.material === "stone";
    const colors = isIce
      ? ["#38BDF8", "#BAE6FD", "#E0F2FE", "#0284C7"]
      : isStone
        ? ["#64748B", "#475569", "#94A3B8", "#334155"]
        : ["#D97706", "#B45309", "#F59E0B", "#78350F"];

    const count = isIce ? 18 : 15;
    for (let i = 0; i < count; i++) {
      const angle = (Math.random() - 0.5) * Math.PI * 1.8;
      const speed = 90 + Math.random() * 260;
      const isWoodPlank = !isIce && !isStone && i % 2 === 0;
      state.particles.push({
        x: block.x + Math.random() * block.w,
        y: block.y + Math.random() * block.h,
        vx: Math.cos(angle) * speed + impactVx * 0.14,
        vy: Math.sin(angle) * speed - 85 + impactVy * 0.08,
        size: 4.5 + Math.random() * 6,
        plankW: isWoodPlank ? 13 + Math.random() * 11 : 0,
        plankH: isWoodPlank ? 4.5 + Math.random() * 3 : 0,
        color: colors[i % colors.length],
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        gravity: 540,
        drag: 0.98,
        isPlank: isWoodPlank,
        isSquare: !isIce && !isWoodPlank,
        isShard: isIce,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 14,
      });
    }
    spawnDustCloud(
      block.x + block.w / 2,
      block.y + block.h / 2,
      3,
      isIce ? "224, 242, 254" : isStone ? "203, 213, 225" : "232, 224, 210"
    );
  }

  function triggerFortressCollapse(hitX, hitY, impactVx, impactVy, directBlock = null) {
    let collapseScore = 0;
    if (directBlock && !directBlock.destroyed) {
      directBlock.destroyed = true;
      collapseScore += 100;
      spawnBlockDebris(directBlock, impactVx, impactVy);
      SoundFX.playShatter(directBlock.material);
    } else if (state.fortressBlocks.length > 0) {
      SoundFX.playShatter("wood");
    }

    const box = state.targetBox;
    triggerCameraShake(11, 0.42);
    spawnCratePlankDebris(box.x + box.width / 2, box.y + box.height / 2, impactVx, impactVy, 14);
    spawnDustCloud(hitX, hitY, 12);

    // Knock nearby and upper fortress blocks downward with realistic rotation
    for (const blk of state.fortressBlocks) {
      if (blk.destroyed || blk.falling) continue;
      const bx = blk.x + blk.w / 2;
      const by = blk.y + blk.h / 2;
      const dist = Math.hypot(bx - hitX, by - hitY);

      if (dist < 110) {
        blk.destroyed = true;
        collapseScore += 50;
        spawnBlockDebris(blk, impactVx * 0.6, impactVy * 0.6);
      } else {
        blk.falling = true;
        blk.vx = (bx - hitX) * 0.85 + impactVx * 0.1;
        blk.vy = by < hitY ? -45 + Math.random() * 50 : 20;
        blk.rotSpeed = (Math.random() - 0.5) * 7.5;
        blk.fallTime = 0;
      }
    }

    if (collapseScore > 0) {
      addScore(collapseScore, hitX, hitY - 22, "SMASH!", "#FDE047");
    }

    // Pop any cute green pigs inside the fortress bays
    let poppedAnyPig = false;
    for (const pig of state.fortressPigs) {
      if (pig.popped) continue;
      pig.popped = true;
      poppedAnyPig = true;
      addScore(150, pig.x, pig.y - 16, "", "#A3E635");
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const spd = 70 + Math.random() * 120;
        state.particles.push({
          x: pig.x,
          y: pig.y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 40,
          size: 4 + Math.random() * 4,
          color: i % 2 === 0 ? "#84CC16" : "#ECFCCB",
          life: 0,
          maxLife: 0.45 + Math.random() * 0.25,
          gravity: 220,
          drag: 0.96,
          isSquare: false,
          rotation: 0,
          rotSpeed: 0,
        });
      }
    }
    if (poppedAnyPig) {
      SoundFX.playPigPop();
    }
  }

  function spawnMissBurst(x, y) {
    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 190;
      state.particles.push({
        x: clamp(x, 20, state.width - 20),
        y: clamp(y, 70, state.height - 20),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        size: 2.5 + Math.random() * 3,
        color: i % 2 === 0 ? THEME.CORAL : THEME.TEXT_MUTED,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.35,
        gravity: 340,
        drag: 0.97,
        isSquare: false,
        rotation: 0,
        rotSpeed: 0,
      });
    }
  }

  /**
   * Extracts raw text from a .docx file via Mammoth.js and paginates it into an A4 PDF via jsPDF.
   */
  async function convertDocxToPdf(loadedDoc, onPageProgress) {
    if (!window.mammoth || !window.jspdf) {
      throw new Error("Mammoth or jsPDF library unavailable.");
    }

    const arrayBuffer = loadedDoc.file
      ? await loadedDoc.file.arrayBuffer()
      : loadedDoc.bytes.slice(0);

    const result = await window.mammoth.extractRawText({ arrayBuffer });
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "a4" });

    doc.setFontSize(11);
    const lines = doc.splitTextToSize(result.value || " ", 515);
    let y = 40;
    for (const line of lines) {
      if (y > 780) {
        doc.addPage();
        y = 40;
      }
      doc.text(line, 40, y);
      y += 16;
    }

    const pageCount = doc.getNumberOfPages();
    if (typeof onPageProgress === "function") {
      onPageProgress(pageCount, pageCount);
    }

    const baseName = sanitizeFilenameBase(loadedDoc.name, /\.docx$/i);
    const filename = `${baseName}.pdf`;
    const blob = doc.output("blob");

    return {
      doc,
      blob,
      filename,
      pageCount,
      paragraphCount: lines.length,
    };
  }

  /**
   * Renders every page of the uploaded PDF onto an offscreen canvas at scale 1.5
   * and embeds each page as a 16:9 slide into a .pptx presentation via PptxGenJS.
   */
  async function convertPdfToPptx(loadedPdf, onPageProgress) {
    if (!window.pdfjsLib || !window.PptxGenJS) {
      throw new Error("PDF.js or PptxGenJS library unavailable.");
    }

    const loadingTask = window.pdfjsLib.getDocument({
      data: new Uint8Array(loadedPdf.bytes.slice(0)),
    });
    const pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages;

    const pptx = new window.PptxGenJS();
    pptx.layout = "LAYOUT_16x9";

    const offCanvas = document.createElement("canvas");
    const offCtx = offCanvas.getContext("2d");

    try {
      for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1.5 });
        offCanvas.width = Math.max(1, Math.round(viewport.width));
        offCanvas.height = Math.max(1, Math.round(viewport.height));

        offCtx.fillStyle = "#ffffff";
        offCtx.fillRect(0, 0, offCanvas.width, offCanvas.height);

        await page.render({ canvasContext: offCtx, viewport }).promise;
        const imgData = offCanvas.toDataURL("image/png");

        const slide = pptx.addSlide();
        slide.addImage({
          data: imgData,
          x: 0,
          y: 0,
          w: 10,
          h: 5.625,
          sizing: { type: "contain", w: 10, h: 5.625 },
        });

        page.cleanup();
        if (typeof onPageProgress === "function") {
          onPageProgress(pageNum, totalPages);
        }
      }
    } finally {
      await pdfDoc.destroy();
    }

    const blob = await pptx.write({ outputType: "blob" });
    const baseName = sanitizeFilenameBase(loadedPdf.name, /\.pdf$/i);
    const filename = `${baseName}.pptx`;

    return {
      blob,
      filename,
      pageCount: totalPages,
      paragraphCount: totalPages,
    };
  }

  /**
   * Renders every page of the uploaded PDF at 1.25x scale onto an offscreen canvas,
   * compresses each page as 0.60-quality JPEG, and packages a smaller PDF via jsPDF.
   */
  async function compressPdfFile(loadedPdf, onPageProgress) {
    if (!window.pdfjsLib || !window.jspdf) {
      throw new Error("PDF.js or jsPDF library unavailable.");
    }

    const originalSize = loadedPdf.file
      ? loadedPdf.file.size
      : loadedPdf.bytes.byteLength;

    const loadingTask = window.pdfjsLib.getDocument({
      data: new Uint8Array(loadedPdf.bytes.slice(0)),
    });
    const pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages;

    const ratio = clamp((compressTargetPercent - 20) / 75, 0, 1);
    const renderScale = 0.85 + ratio * 0.75;
    const jpegQuality = 0.25 + ratio * 0.67;

    const { jsPDF } = window.jspdf;
    let doc = null;
    const offCanvas = document.createElement("canvas");
    const offCtx = offCanvas.getContext("2d");

    try {
      for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: renderScale });

        offCanvas.width = Math.max(1, Math.round(viewport.width));
        offCanvas.height = Math.max(1, Math.round(viewport.height));

        offCtx.fillStyle = "#ffffff";
        offCtx.fillRect(0, 0, offCanvas.width, offCanvas.height);

        await page.render({ canvasContext: offCtx, viewport }).promise;
        const imgData = offCanvas.toDataURL("image/jpeg", jpegQuality);

        const pageWidth = viewport.width / renderScale;
        const pageHeight = viewport.height / renderScale;
        const orientation = pageWidth > pageHeight ? "landscape" : "portrait";

        if (!doc) {
          doc = new jsPDF({
            orientation,
            unit: "pt",
            format: [pageWidth, pageHeight],
          });
        } else {
          doc.addPage([pageWidth, pageHeight], orientation);
        }

        doc.addImage(imgData, "JPEG", 0, 0, pageWidth, pageHeight);
        page.cleanup();

        if (typeof onPageProgress === "function") {
          onPageProgress(pageNum, totalPages);
        }
      }
    } finally {
      await pdfDoc.destroy();
    }

    if (!doc) {
      throw new Error("Could not render any PDF pages.");
    }

    const blob = doc.output("blob");
    const savedPct = Math.max(
      1,
      Math.round((1 - blob.size / Math.max(1, originalSize)) * 100)
    );
    const baseName = sanitizeFilenameBase(loadedPdf.name, /\.pdf$/i);
    const filename = `${baseName}_compressed.pdf`;

    return {
      doc,
      blob,
      filename,
      savedPct,
      compressionTarget: compressTargetPercent,
      pageCount: totalPages,
      paragraphCount: totalPages,
    };
  }

  /**
   * Unzips a .pptx file via JSZip, extracts slide text in slide1..slideN order,
   * and renders each slide onto a landscape A4 jsPDF page.
   */
  async function convertPptxToPdf(loadedPpt, onSlideProgress) {
    if (!window.JSZip || !window.jspdf) {
      throw new Error("JSZip or jsPDF library unavailable.");
    }

    const arrayBuffer = loadedPpt.file
      ? await loadedPpt.file.arrayBuffer()
      : loadedPpt.bytes.slice(0);

    const zip = await window.JSZip.loadAsync(arrayBuffer);
    const slideEntries = [];
    zip.forEach((relativePath, fileObj) => {
      const match = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(relativePath);
      if (match && !fileObj.dir) {
        slideEntries.push({ num: parseInt(match[1], 10), fileObj });
      }
    });
    slideEntries.sort((a, b) => a.num - b.num);

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({
      orientation: "landscape",
      unit: "pt",
      format: [960, 540],
    });
    const parser = new DOMParser();

    if (slideEntries.length === 0) {
      doc.setFontSize(16);
      doc.setTextColor(15, 23, 42);
      doc.text("No slides found in this .pptx presentation.", 40, 70);
    } else {
      const totalSlides = slideEntries.length;
      for (let i = 0; i < totalSlides; i++) {
        if (i > 0) {
          doc.addPage([960, 540], "landscape");
        }

        const xmlStr = await slideEntries[i].fileObj.async("text");
        const xmlDoc = parser.parseFromString(xmlStr, "application/xml");
        const paragraphs = Array.from(xmlDoc.getElementsByTagName("a:p"));
        const lines = [];

        if (paragraphs.length > 0) {
          for (const pNode of paragraphs) {
            const tNodes = Array.from(pNode.getElementsByTagName("a:t"));
            const pText = tNodes.map((n) => n.textContent || "").join("").trim();
            if (pText) lines.push(pText);
          }
        } else {
          const tNodes = Array.from(xmlDoc.getElementsByTagName("a:t"));
          const fallback = tNodes.map((n) => n.textContent || "").join(" ").trim();
          if (fallback) lines.push(fallback);
        }

        let y = 58;
        if (lines.length === 0) {
          doc.setFont("helvetica", "italic");
          doc.setFontSize(14);
          doc.setTextColor(100, 116, 139);
          doc.text("(Empty slide)", 40, y);
        } else {
          // Render first paragraph as slide title
          const titleLines = doc.splitTextToSize(lines[0], 880);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(22);
          doc.setTextColor(15, 23, 42);
          for (const tLine of titleLines) {
            if (y > 470) break;
            doc.text(tLine, 40, y);
            y += 28;
          }

          // Render remaining paragraphs as clean body text
          if (lines.length > 1) {
            y += 10;
            doc.setFont("helvetica", "normal");
            doc.setFontSize(14);
            doc.setTextColor(51, 65, 85);
            const bodyWrapped = doc.splitTextToSize(lines.slice(1).join("\n"), 880);
            for (const bLine of bodyWrapped) {
              if (y > 480) break;
              doc.text(bLine, 40, y);
              y += 20;
            }
          }
        }

        // Subtle footer ("Slide X of N")
        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);
        doc.setTextColor(100, 116, 139);
        doc.text(`Slide ${i + 1} of ${totalSlides}`, 40, 514);

        if (typeof onSlideProgress === "function") {
          onSlideProgress(i + 1, totalSlides);
        }
      }
    }

    const baseName = sanitizeFilenameBase(loadedPpt.name, /\.pptx$/i);
    const filename = `${baseName}.pdf`;
    const blob = doc.output("blob");

    return {
      doc,
      blob,
      filename,
      pageCount: Math.max(1, slideEntries.length),
      paragraphCount: slideEntries.length,
    };
  }

  /**
   * Merges all queued PDFs in exact firing order using PDFLib.
   */
  async function mergePdfQueue(queue, onFileProgress) {
    if (!window.PDFLib) {
      throw new Error("pdf-lib library unavailable.");
    }

    const mergedPdf = await window.PDFLib.PDFDocument.create();
    const totalFiles = queue.length;
    let totalPages = 0;

    for (let i = 0; i < totalFiles; i++) {
      const srcDoc = await window.PDFLib.PDFDocument.load(queue[i].bytes.slice(0));
      const copiedPages = await mergedPdf.copyPages(srcDoc, srcDoc.getPageIndices());
      for (const page of copiedPages) {
        mergedPdf.addPage(page);
      }
      totalPages += copiedPages.length;
      if (typeof onFileProgress === "function") {
        onFileProgress(i + 1, totalFiles);
      }
    }

    const savedBytes = await mergedPdf.save();
    const blob = new Blob([savedBytes], { type: "application/pdf" });
    const firstBaseName = sanitizeFilenameBase(queue[0].name, /\.pdf$/i);
    const filename = `${firstBaseName}_merged.pdf`;

    return {
      blob,
      filename,
      pageCount: totalPages,
      paragraphCount: totalFiles,
      mergedFileCount: totalFiles,
    };
  }

  /**
   * Renders every page of the uploaded PDF at 2.0x scale as PNGs and zips them cleanly via JSZip.
   */
  async function convertPdfToImagesZip(loadedPdf, onPageProgress) {
    if (!window.pdfjsLib || !window.JSZip) {
      throw new Error("PDF.js or JSZip library unavailable.");
    }

    const loadingTask = window.pdfjsLib.getDocument({
      data: new Uint8Array(loadedPdf.bytes.slice(0)),
    });
    const pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages;

    const zip = new window.JSZip();
    const offCanvas = document.createElement("canvas");
    const offCtx = offCanvas.getContext("2d");

    try {
      for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: 2.0 });
        offCanvas.width = Math.max(1, Math.round(viewport.width));
        offCanvas.height = Math.max(1, Math.round(viewport.height));

        offCtx.fillStyle = "#ffffff";
        offCtx.fillRect(0, 0, offCanvas.width, offCanvas.height);

        await page.render({ canvasContext: offCtx, viewport }).promise;
        const pngBlob = await new Promise((resolve, reject) => {
          offCanvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error("Failed to encode PNG from canvas."));
          }, "image/png");
        });
        zip.file(`page-${pageNum}.png`, pngBlob);
        page.cleanup();

        if (typeof onPageProgress === "function") {
          onPageProgress(pageNum, totalPages);
        }
      }
    } finally {
      await pdfDoc.destroy();
    }

    const zipBlob = await zip.generateAsync({ type: "blob" });
    const baseName = sanitizeFilenameBase(loadedPdf.name, /\.pdf$/i);
    const filename = `${baseName}_pages.zip`;

    return {
      blob: zipBlob,
      filename,
      pageCount: totalPages,
      paragraphCount: totalPages,
    };
  }

  /**
   * Packages queued images in order into a jsPDF document where each page matches the image's aspect ratio.
   */
  async function convertImagesToPdf(imageQueue, onImageProgress) {
    if (!window.jspdf) {
      throw new Error("jsPDF library unavailable.");
    }

    const { jsPDF } = window.jspdf;
    let doc = null;
    const totalImages = imageQueue.length;

    for (let i = 0; i < totalImages; i++) {
      const imgItem = imageQueue[i];
      const pageW = Math.max(72, imgItem.width * 0.75);
      const pageH = Math.max(72, imgItem.height * 0.75);
      const orientation = pageW > pageH ? "landscape" : "portrait";

      if (!doc) {
        doc = new jsPDF({
          orientation,
          unit: "pt",
          format: [pageW, pageH],
        });
      } else {
        doc.addPage([pageW, pageH], orientation);
      }

      doc.addImage(imgItem.embedData, imgItem.embedFormat, 0, 0, pageW, pageH);
      if (typeof onImageProgress === "function") {
        onImageProgress(i + 1, totalImages);
      }
    }

    if (!doc) {
      throw new Error("No valid images to convert.");
    }

    const blob = doc.output("blob");
    const firstBaseName = sanitizeFilenameBase(
      imageQueue[0].name,
      /\.(png|jpe?g|webp)$/i
    );
    const filename = `${firstBaseName}_images.pdf`;

    return {
      blob,
      filename,
      pageCount: totalImages,
      paragraphCount: totalImages,
      imageCount: totalImages,
    };
  }

  function handleIntermediateMergeHit(hitX, hitY) {
    state.mergedCount += 1;
    const total = state.birdQueue.length;
    const nextIndex = state.mergedCount;
    state.loadedPdf = state.birdQueue[nextIndex];
    state.gameState = GAME_STATES.READY;
    state.birdReaction = { mood: "CELEBRATING", timer: 0 };
    state.crateReaction = { shakeTimer: 0.48, stackTimer: 0.72 };
    state.hasDraggedOnce = false;
    resetProjectileToHand();

    const box = state.targetBox;
    const cx = typeof hitX === "number" ? hitX : box.x + box.width / 2;
    const cy = typeof hitY === "number" ? hitY : box.y + box.height / 2;
    triggerCameraShake(6.5, 0.26);
    spawnCratePlankDebris(cx, cy, state.projectile.vx, state.projectile.vy, 6);
    spawnDustCloud(cx, cy, 8);
    spawnCelebrationBurst(cx, cy);
    addScore(250, cx, cy - 26, "MERGED", "#FBBF24");
    SoundFX.playSuccessChime();

    const msg = `Bird ${state.mergedCount} merged! Fire bird ${nextIndex + 1} of ${total}`;
    showToast(msg, "info", 4000);
    announce(msg);
  }

  async function beginConversionSequence(hitX, hitY) {
    if (!state.loadedPdf) return;
    if (state.gameState === GAME_STATES.CONVERTING) return;

    const genId = state.activeFlightGenId || flightGenerationId;
    const activeMode = currentMode;
    clearConvertedResult();
    state.gameState = GAME_STATES.CONVERTING;
    state.conversionProgress = 0.04;
    const totalEstimate =
      activeMode === "merge-pdf"
        ? Math.max(1, state.birdQueue.length || 1)
        : activeMode === "img-to-pdf"
          ? Math.max(1, state.imageQueue.length || 1)
          : Math.max(1, state.loadedPdf.numPages || 1);
    state.conversionStatusText =
      activeMode === "merge-pdf"
        ? `Merging PDF 1 of ${totalEstimate}...`
        : `Converting page 1 of ${totalEstimate}...`;
    state.conversionStartTime = performance.now();
    state.conversionError = null;
    state.floatingNotice = null;
    showToast(state.conversionStatusText, "info", 0);

    // Trigger celebratory bird jump on impact
    state.birdReaction = { mood: "CELEBRATING", timer: 0 };

    const box = state.targetBox;
    const burstX = typeof hitX === "number" ? hitX : box.x + box.width / 2;
    const burstY = typeof hitY === "number" ? hitY : box.y + box.height / 2;

    spawnCelebrationBurst(burstX, burstY);
    SoundFX.playSuccessChime();
    announce(
      activeMode === "docx-to-pdf" || activeMode === "pptx-to-pdf" || activeMode === "img-to-pdf"
        ? `Hit PDF File crate! Converting ${state.loadedPdf.name} to .pdf.`
        : activeMode === "pdf-to-pptx"
          ? `Hit PowerPoint crate! Converting ${state.loadedPdf.name} to .pptx.`
          : activeMode === "pdf-to-img"
            ? `Hit PNG Images crate! Rendering ${state.loadedPdf.name} to PNG ZIP.`
            : activeMode === "compress-pdf"
              ? `Hit Compressed crate! Compressing ${state.loadedPdf.name}.`
              : activeMode === "merge-pdf"
                ? `Hit Merged PDF crate! Merging ${state.birdQueue.length} PDF files.`
                : `Hit Document crate! Converting ${state.loadedPdf.name} to .docx.`
    );

    let actualProgress = 0.08;
    let realDone = false;
    let conversionOutput = null;
    let conversionFailure = null;

    const onProgress = (pageNum, totalPages) => {
      if (genId !== flightGenerationId) return;
      const safeTotal = Math.max(1, totalPages || 1);
      const safePage = clamp(pageNum, 1, safeTotal);
      actualProgress = 0.1 + 0.85 * (safePage / safeTotal);
      state.conversionStatusText =
        activeMode === "merge-pdf"
          ? `Merging PDF ${safePage} of ${safeTotal}...`
          : `Converting page ${safePage} of ${safeTotal}...`;
      showToast(state.conversionStatusText, "info", 0);
    };

    const conversionPromise = (
      activeMode === "docx-to-pdf"
        ? convertDocxToPdf(state.loadedPdf, onProgress)
        : activeMode === "pptx-to-pdf"
          ? convertPptxToPdf(state.loadedPdf, onProgress)
          : activeMode === "pdf-to-pptx"
            ? convertPdfToPptx(state.loadedPdf, onProgress)
            : activeMode === "compress-pdf"
              ? compressPdfFile(state.loadedPdf, onProgress)
              : activeMode === "merge-pdf"
                ? mergePdfQueue(state.birdQueue, onProgress)
                : activeMode === "pdf-to-img"
                  ? convertPdfToImagesZip(state.loadedPdf, onProgress)
                  : activeMode === "img-to-pdf"
                    ? convertImagesToPdf(state.imageQueue, onProgress)
                    : convertPdfToDocx(state.loadedPdf, onProgress)
    )
      .then((result) => {
        if (genId !== flightGenerationId) return;
        conversionOutput = result;
        realDone = true;
      })
      .catch((err) => {
        if (genId !== flightGenerationId) return;
        conversionFailure = err;
        realDone = true;
      });

    // Smooth visual animation loop synced with minimum duration so user sees
    // the "Converting page X of Y..." progress animation inside the target box.
    const updateProgress = () => {
      if (genId !== flightGenerationId) return;
      if (state.gameState !== GAME_STATES.CONVERTING) return;

      const elapsed = performance.now() - state.conversionStartTime;
      const animRatio = clamp(elapsed / HITBOX.MIN_CONVERSION_ANIM_MS, 0, 1);

      if (!realDone) {
        state.conversionProgress = Math.min(0.92, Math.max(actualProgress * 0.85, animRatio * 0.88));
        requestAnimationFrame(updateProgress);
        return;
      }

      if (conversionFailure) {
        console.error("Conversion failed:", conversionFailure);
        state.birdReaction = { mood: "IDLE", timer: 0 };
        state.gameState = GAME_STATES.READY;
        resetProjectileToHand();
        showToast(
          activeMode === "docx-to-pdf"
            ? "Conversion failed while reading Word document."
            : activeMode === "pptx-to-pdf"
              ? "Conversion failed while reading PowerPoint presentation."
              : "Conversion failed while reading PDF text."
        );
        announce("Conversion failed.");
        return;
      }

      if (animRatio < 1) {
        state.conversionProgress = 0.72 + animRatio * 0.28;
        requestAnimationFrame(updateProgress);
        return;
      }

      // Animation and conversion are both complete!
      state.conversionProgress = 1;

      const url = URL.createObjectURL(conversionOutput.blob);
      state.convertedResult = {
        ...conversionOutput,
        url,
      };
      const downloadLabelText =
        activeMode === "docx-to-pdf" ||
        activeMode === "pptx-to-pdf" ||
        activeMode === "compress-pdf" ||
        activeMode === "merge-pdf" ||
        activeMode === "img-to-pdf"
          ? "Download .pdf"
          : activeMode === "pdf-to-pptx"
            ? "Download .pptx"
            : activeMode === "pdf-to-img"
              ? "Download .zip"
              : "Download .docx";
      if (downloadBtnLabel) {
        downloadBtnLabel.textContent = downloadLabelText;
      }
      if (activeMode === "merge-pdf") {
        state.mergedCount = state.birdQueue.length;
      }
      state.gameState = GAME_STATES.CONVERTED;
      setTargetOverlayVisible(true);

      const box = state.targetBox;
      addScore(
        500,
        box.x + box.width / 2,
        box.y - 14,
        activeMode === "merge-pdf" ? "ALL MERGED!" : "CONVERTED!",
        "#34D399"
      );

      // Always download cleanly via object URL + sanitized filename
      triggerBlobDownload(url, conversionOutput.filename);

      const doneMsg =
        activeMode === "compress-pdf"
          ? `Compressed PDF (${conversionOutput.compressionTarget || 60}% target, ${conversionOutput.savedPct}% smaller) & Downloaded!`
          : activeMode === "merge-pdf"
            ? `Merged ${conversionOutput.mergedFileCount} PDFs & Downloaded!`
            : activeMode === "docx-to-pdf" || activeMode === "pptx-to-pdf"
              ? "Converted to PDF & Downloaded!"
              : activeMode === "img-to-pdf"
                ? `Converted ${conversionOutput.imageCount} ${conversionOutput.imageCount === 1 ? "image" : "images"} to PDF & Downloaded!`
                : activeMode === "pdf-to-pptx"
                  ? "Converted to PPTX & Downloaded!"
                  : activeMode === "pdf-to-img"
                    ? "Converted to PNG ZIP & Downloaded!"
                    : `Converted ${conversionOutput.filename} & Downloaded!`;
      state.lastDoneMessage = doneMsg;
      showToast(doneMsg, "info", 0);
      announce(
        `Conversion complete! ${conversionOutput.filename} downloaded. Download button is ready.`
      );
    };

    requestAnimationFrame(updateProgress);
    await conversionPromise;
  }

  function handleMiss(lastX, lastY) {
    if (state.gameState !== GAME_STATES.FLYING) return;

    const genId = state.activeFlightGenId || flightGenerationId;
    state.gameState = GAME_STATES.MISSED;
    state.birdReaction = { mood: "SHOCKED", timer: 0 };
    SoundFX.playMiss();
    spawnMissBurst(lastX, lastY);

    state.floatingNotice = null;
    if (missToast) {
      missToast.classList.remove("hidden", "animate");
      void missToast.offsetWidth;
      missToast.classList.add("animate");
    }

    showToast("Missed — reloading bird onto slingshot...", "info", HITBOX.MISS_RELOAD_DELAY_MS);
    announce("Missed — Reloading PDF...");

    if (state.missReloadTimeoutId) clearTimeout(state.missReloadTimeoutId);
    state.missReloadTimeoutId = setTimeout(() => {
      state.missReloadTimeoutId = null;
      if (missToast) {
        missToast.classList.remove("animate");
        missToast.classList.add("hidden");
      }
      if (genId !== flightGenerationId) return;
      if (state.gameState === GAME_STATES.MISSED && state.loadedPdf) {
        resetProjectileToHand();
        state.floatingNotice = null;
        state.birdReaction = { mood: "IDLE", timer: 0 };
        state.gameState = GAME_STATES.READY;
        showToast(STEP_2_LOADED_HINT, "info", 0);
      }
    }, HITBOX.MISS_RELOAD_DELAY_MS);
  }

  /* ============================================================================
   * 8. PHYSICS SIMULATION & PARABOLIC TRAJECTORY PREDICTION
   * ============================================================================ */

  function computeAimFromPointer(pointerX, pointerY) {
    const anchor = state.slingshotAnchor;
    const maxPull = getEffectiveMaxPull();
    let dx = pointerX - anchor.x;
    let dy = pointerY - anchor.y;
    const rawDist = Math.hypot(dx, dy);

    // Prevent aiming backwards if user drags far to the right of the anchor
    if (dx > 0 && rawDist >= PHYSICS.MIN_PULL_DISTANCE) {
      dx = -6;
    }

    const clampedDist = Math.min(Math.hypot(dx, dy), maxPull);
    const angle = Math.atan2(dy, dx);

    const pullX = anchor.x + Math.cos(angle) * clampedDist;
    const pullY = anchor.y + Math.sin(angle) * clampedDist;

    const powerMult = getEffectivePowerMultiplier();
    const launchVx = (anchor.x - pullX) * powerMult;
    const launchVy = (anchor.y - pullY) * powerMult;

    state.aim.pullX = pullX;
    state.aim.pullY = pullY;
    state.aim.launchVx = launchVx;
    state.aim.launchVy = launchVy;
    state.aim.powerRatio = clamp(clampedDist / maxPull, 0, 1);
    if (state.gameState === GAME_STATES.AIMING) {
      SoundFX.playStretch(state.aim.powerRatio);
    }
    state.aim.angleDeg = Math.round(
      (-Math.atan2(launchVy, Math.max(1, launchVx)) * 180) / Math.PI
    );
  }

  /**
   * Simulates the exact fixed-timestep trajectory from the pulled launch point
   * and returns uniformly spaced segments for crisp alternating dashed rendering.
   */
  function computeTrajectoryPoints() {
    const dt = PHYSICS.FIXED_TIMESTEP;
    const totalSteps = Math.floor(PHYSICS.TRAJECTORY_DURATION / dt);

    let sx = state.aim.pullX;
    let sy = state.aim.pullY;
    let svx = state.aim.launchVx;
    let svy = state.aim.launchVy;

    const rawPoints = [{ x: sx, y: sy }];
    for (let step = 0; step < totalSteps; step++) {
      svy += PHYSICS.GRAVITY * dt;
      sx += svx * dt;
      sy += svy * dt;
      rawPoints.push({ x: sx, y: sy });

      // Stop preview if curve drops way below arena floor
      if (sy > state.height + 80 || sx > state.width + 80) {
        break;
      }
    }

    return rawPoints;
  }

  function circleIntersectsRect(cx, cy, radius, rect) {
    const closestX = clamp(cx, rect.x, rect.x + rect.width);
    const closestY = clamp(cy, rect.y, rect.y + rect.height);
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy <= radius * radius;
  }

  function stepProjectilePhysics(dt) {
    const p = state.projectile;

    p.vy += PHYSICS.GRAVITY * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.flightTime += dt;

    const speed = Math.hypot(p.vx, p.vy);
    p.rotation += (1.6 + speed * PHYSICS.ANGULAR_SPIN_FACTOR) * dt;

    const isIntermediateMerge =
      currentMode === "merge-pdf" &&
      state.birdQueue.length > 1 &&
      state.mergedCount + 1 < state.birdQueue.length;

    const projRadius = getEffectiveProjectileRadius();

    // Forgiving collision: hitting any fortress block OR the target crate triggers conversion
    // (or advances to the next queued bird in Merge PDF mode until the final bird hits!)
    for (const blk of state.fortressBlocks) {
      if (blk.destroyed || blk.falling) continue;
      const rect = { x: blk.x, y: blk.y, width: blk.w, height: blk.h };
      if (circleIntersectsRect(p.x, p.y, projRadius, rect)) {
        if (isIntermediateMerge) {
          blk.destroyed = true;
          spawnBlockDebris(blk, p.vx, p.vy);
          SoundFX.playShatter(blk.material);
          handleIntermediateMergeHit(p.x, p.y);
        } else {
          triggerFortressCollapse(p.x, p.y, p.vx, p.vy, blk);
          beginConversionSequence(p.x, p.y);
        }
        return true;
      }
    }

    const paddedBox = {
      x: state.targetBox.x - HITBOX.TARGET_PADDING,
      y: state.targetBox.y - HITBOX.TARGET_PADDING,
      width: state.targetBox.width + HITBOX.TARGET_PADDING * 2,
      height: state.targetBox.height + HITBOX.TARGET_PADDING * 2,
    };

    if (circleIntersectsRect(p.x, p.y, projRadius, paddedBox)) {
      if (isIntermediateMerge) {
        handleIntermediateMergeHit(p.x, p.y);
      } else {
        triggerFortressCollapse(p.x, p.y, p.vx, p.vy, null);
        beginConversionSequence(p.x, p.y);
      }
      return true;
    }

    // Check off-screen miss (bottom, right, or left; high arcs above top fall back down!)
    const margin = HITBOX.SCREEN_OUT_MARGIN;
    if (
      p.y - projRadius > state.height + margin ||
      p.x - projRadius > state.width + margin ||
      p.x + projRadius < -margin
    ) {
      handleMiss(p.x, p.y);
      return true;
    }

    return false;
  }

  function launchProjectile(startX, startY, vx, vy) {
    flightGenerationId += 1;
    state.activeFlightGenId = flightGenerationId;
    state.gameState = GAME_STATES.FLYING;
    state.birdReaction = { mood: "IDLE", timer: 0 };
    state.projectile.x = startX;
    state.projectile.y = startY;
    state.projectile.vx = vx;
    state.projectile.vy = vy;
    state.projectile.rotation = 0;
    state.projectile.trail = [{ x: startX, y: startY }];
    state.projectile.flightTime = 0;
    state.physicsAccumulator = 0;

    // Trigger elastic slingshot band snapback animation
    state.bandSnap.active = true;
    state.bandSnap.offsetX = startX - state.slingshotAnchor.x;
    state.bandSnap.offsetY = startY - state.slingshotAnchor.y;
    state.bandSnap.vx = 0;
    state.bandSnap.vy = 0;

    SoundFX.playLaunch(state.aim.powerRatio);
    announce("PDF launched!");
  }

  /* ============================================================================
   * 9. INPUT HANDLERS (POINTER, DRAG-AND-DROP, KEYBOARD, HEADER TOGGLE)
   * ============================================================================ */

  function getCanvasCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }

  function isPointInPlatform(x, y) {
    const pad = state.launchpad;
    const sc = state.uiScale || 1;
    const charLeft = state.character.x - 36 * sc;
    const charTop = state.character.y - 94 * sc;
    const inPlat =
      x >= pad.x - 8 &&
      x <= pad.x + pad.width + 8 &&
      y >= pad.y - 8 &&
      y <= state.height;
    const inCharacter =
      x >= charLeft &&
      x <= pad.x + pad.width &&
      y >= charTop &&
      y <= pad.y;
    return inPlat || inCharacter;
  }

  function isPointInLaunchpadClickZone(x, y) {
    const pad = state.launchpad;
    return (
      x >= pad.x - 6 &&
      x <= pad.x + pad.width + 6 &&
      y >= pad.y - 4 &&
      y <= pad.y + pad.height + 28
    );
  }

  function isPointInAimHandle(x, y, isTouch = false) {
    const anchor = state.slingshotAnchor;
    const sc = state.uiScale || 1;
    const grabRadius = isTouch
      ? HITBOX.AIM_GRAB_RADIUS_TOUCH
      : Math.max(52, HITBOX.AIM_GRAB_RADIUS * sc);
    const charRadius = isTouch ? 72 : Math.max(36, 50 * sc);
    const distAnchor = Math.hypot(x - anchor.x, y - anchor.y);
    const distChar = Math.hypot(
      x - state.character.x,
      y - (state.character.y - 26 * sc)
    );
    return distAnchor <= grabRadius || distChar <= charRadius;
  }

  function handleArenaPress(pos, inputId, isTouch) {
    SoundFX.unlock();

    // Waiting for PDF: tapping/clicking the left platform or character opens file picker
    if (state.gameState === GAME_STATES.WAITING_FOR_PDF) {
      if (isPointInPlatform(pos.x, pos.y)) {
        pdfFileInput.click();
      }
      return false;
    }

    // Ready or keyboard-aiming: grab projectile/character to aim, or tap lower platform to change PDF
    if (
      (state.gameState === GAME_STATES.READY ||
        (state.gameState === GAME_STATES.AIMING && state.aim.pointerId === "keyboard")) &&
      state.loadedPdf
    ) {
      if (isPointInAimHandle(pos.x, pos.y, isTouch)) {
        state.gameState = GAME_STATES.AIMING;
        state.hasDraggedOnce = true;
        state.aim.pointerId = inputId;
        computeAimFromPointer(pos.x, pos.y);
        state.projectile.x = state.aim.pullX;
        state.projectile.y = state.aim.pullY;
        return true;
      }

      if (isPointInLaunchpadClickZone(pos.x, pos.y)) {
        state.aim.pointerId = null;
        resetProjectileToHand();
        state.gameState = GAME_STATES.READY;
        pdfFileInput.click();
      }
      return false;
    }

    // After conversion: tapping/clicking the Insert PDF platform opens file picker for another PDF
    if (state.gameState === GAME_STATES.CONVERTED) {
      if (isPointInPlatform(pos.x, pos.y)) {
        pdfFileInput.click();
      }
    }
    return false;
  }

  function finishActiveAim() {
    state.aim.pointerId = null;

    const pullVectorX = state.aim.pullX - state.slingshotAnchor.x;
    const pullDist = Math.hypot(
      pullVectorX,
      state.aim.pullY - state.slingshotAnchor.y
    );
    const minPull = Math.min(
      PHYSICS.MIN_PULL_DISTANCE,
      getEffectiveMaxPull() * 0.48
    );

    if (pullDist < minPull || pullVectorX >= -10) {
      state.gameState = GAME_STATES.READY;
      resetProjectileToHand();
      canvas.style.cursor = "grab";
      showToast("Pull further back to fire!", "error", 2200);
      announce("Pull further back to fire!");
      return;
    }

    launchProjectile(
      state.aim.pullX,
      state.aim.pullY,
      state.aim.launchVx,
      state.aim.launchVy
    );
    canvas.style.cursor = "default";
  }

  // Unified Pointer Events across Mouse, Touch & Stylus
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const isTouch = e.pointerType !== "mouse";
    const pos = getCanvasCoords(e.clientX, e.clientY);
    const startedAim = handleArenaPress(pos, e.pointerId, isTouch);
    if (startedAim) {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (_) {
        // Ignore environments without active pointer capture
      }
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    const pos = getCanvasCoords(e.clientX, e.clientY);

    if (
      state.gameState === GAME_STATES.AIMING &&
      e.pointerId === state.aim.pointerId
    ) {
      computeAimFromPointer(pos.x, pos.y);
      state.projectile.x = state.aim.pullX;
      state.projectile.y = state.aim.pullY;
      canvas.style.cursor = "grabbing";
      return;
    }

    if (e.pointerType !== "mouse") return;

    // Update hover cursors cleanly for mouse pointers
    if (state.gameState === GAME_STATES.WAITING_FOR_PDF) {
      state.hoverTarget = isPointInPlatform(pos.x, pos.y) ? "platform" : null;
      canvas.style.cursor = state.hoverTarget ? "pointer" : "default";
    } else if (state.gameState === GAME_STATES.READY && state.loadedPdf) {
      if (isPointInAimHandle(pos.x, pos.y, false)) {
        state.hoverTarget = "projectile";
        canvas.style.cursor = "grab";
      } else if (isPointInLaunchpadClickZone(pos.x, pos.y)) {
        state.hoverTarget = "platform";
        canvas.style.cursor = "pointer";
      } else {
        state.hoverTarget = null;
        canvas.style.cursor = "default";
      }
    } else if (state.gameState === GAME_STATES.CONVERTED) {
      state.hoverTarget = isPointInPlatform(pos.x, pos.y)
        ? "platform"
        : null;
      canvas.style.cursor = state.hoverTarget ? "pointer" : "default";
    } else {
      state.hoverTarget = null;
      canvas.style.cursor = "default";
    }
  });

  function finishAimPointer(e) {
    if (
      state.gameState !== GAME_STATES.AIMING ||
      e.pointerId !== state.aim.pointerId
    ) {
      return;
    }
    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch (_) {
      // Ignore pointer capture release edge cases
    }
    finishActiveAim();
  }

  canvas.addEventListener("pointerup", finishAimPointer);
  canvas.addEventListener("pointercancel", finishAimPointer);
  canvas.addEventListener("mouseleave", () => {
    if (state.gameState !== GAME_STATES.AIMING) {
      state.hoverTarget = null;
      canvas.style.cursor = "default";
    }
  });

  function setMode(mode) {
    if (isStateLocked()) {
      showToast("Wait for launch/conversion to finish");
      announce("Wait for launch or conversion to finish before switching modes.");
      return;
    }

    let nextMode = currentMode;
    if (mode === "word-mode") {
      // If currently on pdf-to-docx, toggle to docx-to-pdf; otherwise switch cleanly to pdf-to-docx
      nextMode = currentMode === "pdf-to-docx" ? "docx-to-pdf" : "pdf-to-docx";
    } else if (mode === "ppt-mode") {
      // If currently on pdf-to-pptx, toggle to pptx-to-pdf; otherwise switch cleanly to pdf-to-pptx
      nextMode = currentMode === "pdf-to-pptx" ? "pptx-to-pdf" : "pdf-to-pptx";
    } else if (mode === "img-mode") {
      // If currently on pdf-to-img, toggle to img-to-pdf; otherwise switch cleanly to pdf-to-img
      nextMode = currentMode === "pdf-to-img" ? "img-to-pdf" : "pdf-to-img";
    } else if (
      mode === "compress-pdf" ||
      mode === "merge-pdf" ||
      mode === "pdf-to-docx" ||
      mode === "docx-to-pdf" ||
      mode === "pdf-to-pptx" ||
      mode === "pptx-to-pdf" ||
      mode === "pdf-to-img" ||
      mode === "img-to-pdf"
    ) {
      nextMode = mode;
    } else {
      return;
    }

    flightGenerationId += 1;
    state.activeFlightGenId = flightGenerationId;
    currentMode = nextMode;
    wordReversed = currentMode === "docx-to-pdf";
    pptReversed = currentMode === "pptx-to-pdf";
    imgReversed = currentMode === "img-to-pdf";

    const isWordToPdf = currentMode === "docx-to-pdf";
    const isPdfToPpt = currentMode === "pdf-to-pptx";
    const isPptToPdf = currentMode === "pptx-to-pdf";
    const isCompressPdf = currentMode === "compress-pdf";
    const isPdfToImg = currentMode === "pdf-to-img";
    const isImgToPdf = currentMode === "img-to-pdf";
    const isMergePdf = currentMode === "merge-pdf";
    const isWordActive = currentMode === "pdf-to-docx" || isWordToPdf;
    const isPptActive = isPdfToPpt || isPptToPdf;
    const isImgActive = isPdfToImg || isImgToPdf;

    if (btnWordMode) {
      btnWordMode.classList.toggle("active", isWordActive);
      btnWordMode.classList.toggle("reversed", isWordToPdf);
      const dirTextEl = btnWordMode.querySelector(".pill-dir-text");
      if (dirTextEl) {
        dirTextEl.textContent = isWordToPdf ? "Word \u2192 PDF" : "PDF \u2192 Word";
      } else {
        btnWordMode.textContent = isWordToPdf ? "Word \u2192 PDF" : "PDF \u2192 Word";
      }
    }
    if (btnPptMode) {
      btnPptMode.classList.toggle("active", isPptActive);
      btnPptMode.classList.toggle("reversed", isPptToPdf);
      const dirTextEl = btnPptMode.querySelector(".pill-dir-text");
      if (dirTextEl) {
        dirTextEl.textContent = isPptToPdf ? "PPT \u2192 PDF" : "PDF \u2192 PPT";
      } else {
        btnPptMode.textContent = isPptToPdf ? "PPT \u2192 PDF" : "PDF \u2192 PPT";
      }
    }
    if (btnImgMode) {
      btnImgMode.classList.toggle("active", isImgActive);
      btnImgMode.classList.toggle("reversed", isImgToPdf);
      const dirTextEl = btnImgMode.querySelector(".pill-dir-text");
      if (dirTextEl) {
        dirTextEl.textContent = isImgToPdf ? "IMG \u2192 PDF" : "PDF \u2192 IMG";
      } else {
        btnImgMode.textContent = isImgToPdf ? "IMG \u2192 PDF" : "PDF \u2192 IMG";
      }
    }
    if (btnCompressPdf) {
      btnCompressPdf.classList.toggle("active", isCompressPdf);
    }
    if (btnMergePdf) {
      btnMergePdf.classList.toggle("active", isMergePdf);
    }
    if (compressionSettings) {
      compressionSettings.style.display = isCompressPdf ? "flex" : "none";
      if (isCompressPdf) {
        syncCompressionSliderUI();
        syncCompressionSettingsPosition();
      }
    }

    pdfFileInput.multiple = isMergePdf || isImgToPdf;
    pdfFileInput.accept = isWordToPdf
      ? ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      : isPptToPdf
        ? ".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
        : isImgToPdf
          ? "image/png,image/jpeg,image/webp"
          : ".pdf,application/pdf";
    pdfFileInput.setAttribute(
      "aria-label",
      isWordToPdf
        ? "Upload Word .docx file"
        : isPptToPdf
          ? "Upload PowerPoint .pptx file"
          : isMergePdf
            ? "Upload 2 to 10 PDF files to merge"
            : isImgToPdf
              ? "Upload PNG, JPEG, or WebP images"
              : "Upload PDF file"
    );
    if (downloadBtnLabel) {
      downloadBtnLabel.textContent =
        isWordToPdf || isPptToPdf || isCompressPdf || isMergePdf || isImgToPdf
          ? "Download .pdf"
          : isPdfToPpt
            ? "Download .pptx"
            : isPdfToImg
              ? "Download .zip"
              : "Download .docx";
    }

    if (state.missReloadTimeoutId) {
      clearTimeout(state.missReloadTimeoutId);
      state.missReloadTimeoutId = null;
    }
    if (missToast) {
      missToast.classList.remove("animate");
      missToast.classList.add("hidden");
    }

    clearConvertedResult();
    state.lastDoneMessage = "";
    state.loadedPdf = null;
    state.birdQueue = [];
    state.mergedCount = 0;
    state.imageQueue = [];
    state.crateReaction = { shakeTimer: 0, stackTimer: 0 };
    state.aim.pointerId = null;
    state.floatingNotice = null;
    state.conversionProgress = 0;
    state.conversionError = null;
    state.birdReaction = { mood: "IDLE", timer: 0 };
    state.gameState = GAME_STATES.WAITING_FOR_PDF;
    showDefaultHint();
    resetProjectileToHand();
    pickRandomFortressPreset();

    console.log("Mode set to:", currentMode);
    announce(
      isWordToPdf
        ? "Switched to Word to PDF mode. Click or drop a .docx file on the left platform."
        : isPptToPdf
          ? "Switched to PPT to PDF mode. Click or drop a .pptx file on the left platform."
          : isPdfToPpt
            ? "Switched to PDF to PowerPoint mode. Click or drop a .pdf file on the left platform."
            : isCompressPdf
              ? "Switched to Compress PDF mode. Click or drop a .pdf file on the left platform."
              : isMergePdf
                ? "Switched to Merge PDF mode. Click or drop 2 to 10 .pdf files on the left platform."
                : isPdfToImg
                  ? "Switched to PDF to Images mode. Click or drop a .pdf file on the left platform."
                  : isImgToPdf
                    ? "Switched to Images to PDF mode. Click or drop image files on the left platform."
                    : "Switched to PDF to Word mode. Click or drop a .pdf file on the left platform."
    );
    render(performance.now());
  }

  function syncCompressionSliderUI() {
    if (compressPercentText) {
      compressPercentText.textContent = `${compressTargetPercent}%`;
    }
    if (compressRangeSlider) {
      compressRangeSlider.value = String(compressTargetPercent);
      const fillPct = clamp(((compressTargetPercent - 20) / 75) * 100, 0, 100);
      compressRangeSlider.style.setProperty("--slider-pct", `${fillPct.toFixed(1)}%`);
    }
  }

  if (compressRangeSlider) {
    syncCompressionSliderUI();
    compressRangeSlider.addEventListener("input", () => {
      if (isStateLocked()) {
        syncCompressionSliderUI();
        showToast("Wait for launch/conversion to finish");
        return;
      }
      compressTargetPercent = clamp(Number(compressRangeSlider.value) || 60, 20, 95);
      syncCompressionSliderUI();
    });
    compressRangeSlider.addEventListener("change", () => {
      if (isStateLocked()) {
        syncCompressionSliderUI();
        return;
      }
      announce(`Target file size set to ${compressTargetPercent} percent.`);
    });
  }

  function syncMuteButtonUI() {
    const isMuted = SoundFX.isMuted();
    if (btnMuteToggle) {
      btnMuteToggle.classList.toggle("muted", isMuted);
      btnMuteToggle.setAttribute("aria-pressed", String(isMuted));
      btnMuteToggle.setAttribute(
        "title",
        isMuted ? "Unmute Sound Effects" : "Mute Sound Effects"
      );
      btnMuteToggle.setAttribute(
        "aria-label",
        isMuted ? "Unmute Sound Effects" : "Mute Sound Effects"
      );
    }
    if (iconSoundOn) {
      iconSoundOn.style.display = isMuted ? "none" : "block";
    }
    if (iconSoundOff) {
      iconSoundOff.style.display = isMuted ? "block" : "none";
    }
  }

  syncMuteButtonUI();
  if (btnMuteToggle) {
    btnMuteToggle.addEventListener("click", () => {
      const nextMuted = SoundFX.toggleMute();
      syncMuteButtonUI();
      announce(nextMuted ? "Sound effects muted." : "Sound effects unmuted.");
    });
  }

  function syncThemeToggleUI() {
    const night = Boolean(state.isNightSky);
    document.body.classList.toggle("night-sky", night);
    if (btnThemeToggle) {
      btnThemeToggle.classList.toggle("night", night);
      btnThemeToggle.setAttribute("aria-pressed", String(night));
      btnThemeToggle.setAttribute(
        "title",
        night ? "Switch to Daytime Sky" : "Switch to Starry Night Sky"
      );
      btnThemeToggle.setAttribute(
        "aria-label",
        night ? "Switch to Daytime Sky" : "Switch to Starry Night Sky"
      );
    }
    if (iconMoon) {
      iconMoon.style.display = night ? "none" : "block";
    }
    if (iconSun) {
      iconSun.style.display = night ? "block" : "none";
    }
  }

  syncThemeToggleUI();
  if (btnThemeToggle) {
    btnThemeToggle.addEventListener("click", () => {
      SoundFX.unlock();
      SoundFX.playUiClick();
      state.isNightSky = !state.isNightSky;
      try {
        if (window.localStorage) {
          window.localStorage.setItem(THEME_STORAGE_KEY, state.isNightSky ? "night" : "day");
        }
      } catch (_) { /* storage unavailable */ }
      syncThemeToggleUI();
      announce(state.isNightSky ? "Switched to Starry Night Sky." : "Switched to Daytime Sky.");
      render(performance.now());
    });
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("#btnWordMode, #btnPptMode, #btnImgMode, #btnCompressPdf, #btnMergePdf, .pill-btn");
    if (!btn) return;
    SoundFX.unlock();
    SoundFX.playUiClick();
    if (btn.id === "btnWordMode") {
      setMode("word-mode");
    } else if (btn.id === "btnPptMode") {
      setMode("ppt-mode");
    } else if (btn.id === "btnImgMode" || btn.dataset.category === "img") {
      setMode("img-mode");
    } else {
      setMode(btn.dataset.mode || "compress-pdf");
    }
  });

  // File Picker
  pdfFileInput.addEventListener("change", (e) => {
    const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
    // Reset input so re-selecting the same file still fires 'change'
    pdfFileInput.value = "";
    if (selectedFiles.length === 0) return;
    if (isStateLocked()) {
      showToast("Wait for launch/conversion to finish");
      return;
    }
    handlePdfUpload(selectedFiles);
  });

  // Drag-and-Drop onto the Left Platform / Arena
  window.addEventListener("dragenter", (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
      state.isFileDragOver = true;
    }
  });

  window.addEventListener("dragover", (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      state.isFileDragOver = true;
    }
  });

  window.addEventListener("dragleave", (e) => {
    if (e.relatedTarget === null || e.clientX <= 0 || e.clientY <= 0) {
      state.isFileDragOver = false;
    }
  });

  window.addEventListener("drop", (e) => {
    e.preventDefault();
    state.isFileDragOver = false;
    SoundFX.unlock();

    if (isStateLocked()) {
      showToast("Wait for launch/conversion to finish");
      return;
    }

    const files = e.dataTransfer && e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
    if (files.length > 0) {
      handlePdfUpload(files);
    }
  });

  // Download Button over Target Box
  function handleDownloadButtonClick() {
    if (!state.convertedResult) return;
    SoundFX.unlock();
    triggerBlobDownload(state.convertedResult.url, state.convertedResult.filename);
  }
  if (downloadDocxBtn) {
    downloadDocxBtn.addEventListener("click", handleDownloadButtonClick);
  }

  // Keyboard Accessibility Support on Arena Canvas
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && state.gameState === GAME_STATES.WAITING_FOR_PDF) {
      e.preventDefault();
      pdfFileInput.click();
      return;
    }

    const canKeyboardAim =
      state.loadedPdf &&
      (state.gameState === GAME_STATES.READY ||
        (state.gameState === GAME_STATES.AIMING && state.aim.pointerId === "keyboard"));

    if (canKeyboardAim) {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        state.aim.keyboardAngleDeg = clamp(state.aim.keyboardAngleDeg + 3, 5, 78);
        previewKeyboardAim();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        state.aim.keyboardAngleDeg = clamp(state.aim.keyboardAngleDeg - 3, 5, 78);
        previewKeyboardAim();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        state.aim.keyboardPowerRatio = clamp(state.aim.keyboardPowerRatio + 0.05, 0.2, 1);
        previewKeyboardAim();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        state.aim.keyboardPowerRatio = clamp(state.aim.keyboardPowerRatio - 0.05, 0.2, 1);
        previewKeyboardAim();
      } else if (e.key === "Escape" && state.gameState === GAME_STATES.AIMING) {
        e.preventDefault();
        state.aim.pointerId = null;
        state.gameState = GAME_STATES.READY;
        resetProjectileToHand();
      } else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        SoundFX.unlock();
        previewKeyboardAim();
        state.aim.pointerId = null;
        launchProjectile(
          state.aim.pullX,
          state.aim.pullY,
          state.aim.launchVx,
          state.aim.launchVy
        );
      }
    }
  });

  function previewKeyboardAim() {
    const rad = (state.aim.keyboardAngleDeg * Math.PI) / 180;
    const pullDist = state.aim.keyboardPowerRatio * getEffectiveMaxPull();
    const pullX = state.slingshotAnchor.x - Math.cos(rad) * pullDist;
    const pullY = state.slingshotAnchor.y + Math.sin(rad) * pullDist;
    computeAimFromPointer(pullX, pullY);
    state.projectile.x = state.aim.pullX;
    state.projectile.y = state.aim.pullY;
    state.aim.pointerId = "keyboard";
    state.gameState = GAME_STATES.AIMING;
    state.hasDraggedOnce = true;
  }

  /* ============================================================================
   * 10. CANVAS RENDERING HELPERS
   * ============================================================================ */

  function drawRoundedRect(x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function drawBackground() {
    const w = state.width;
    const h = state.height;
    if (state.isNightSky) {
      // Deep midnight starry gradient sky (oversized for camera screen shake)
      const skyGrad = ctx.createLinearGradient(0, -16, 0, h + 16);
      skyGrad.addColorStop(0.0, "#020617");
      skyGrad.addColorStop(0.45, "#0B132B");
      skyGrad.addColorStop(0.82, "#172554");
      skyGrad.addColorStop(1.0, "#1E293B");
      ctx.fillStyle = skyGrad;
      ctx.fillRect(-16, -16, w + 32, h + 32);

      // Subtle moonlit horizon hills along the bottom
      ctx.fillStyle = "#0F172A";
      ctx.beginPath();
      ctx.moveTo(-16, h + 16);
      ctx.lineTo(-16, h * 0.82);
      ctx.quadraticCurveTo(w * 0.28, h * 0.72, w * 0.58, h * 0.80);
      ctx.quadraticCurveTo(w * 0.84, h * 0.86, w + 16, h * 0.76);
      ctx.lineTo(w + 16, h + 16);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#091E2C";
      ctx.beginPath();
      ctx.moveTo(-16, h + 16);
      ctx.lineTo(-16, h * 0.88);
      ctx.quadraticCurveTo(w * 0.22, h * 0.83, w * 0.50, h * 0.89);
      ctx.quadraticCurveTo(w * 0.80, h * 0.94, w + 16, h * 0.86);
      ctx.lineTo(w + 16, h + 16);
      ctx.closePath();
      ctx.fill();
      return;
    }

    // Sky-blue fallback while background image loads (oversized 16px margin for camera screen shake)
    ctx.fillStyle = THEME.BG;
    ctx.fillRect(-16, -16, w + 32, h + 32);

    if (bgImg.complete && bgImg.naturalWidth > 0) {
      ctx.drawImage(bgImg, -16, -16, w + 32, h + 32);
    }
  }

  /**
   * Renders subtle animated sky details (daytime sun & clouds OR starry night sky,
   * twinkling stars, glowing crescent moon, and drifting moonlit clouds).
   */
  function drawSkyDetails(nowSec) {
    const w = state.width;
    const h = state.height;
    const isNarrow = w < 768;

    ctx.save();
    ctx.shadowBlur = 0;

    if (state.isNightSky) {
      // 1. Twinkling starfield across upper night sky
      for (const star of state.stars) {
        const sx = star.x * w;
        const sy = star.y * h;
        const twinkle = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(nowSec * star.twinkleSpeed + star.phase));
        ctx.globalAlpha = clamp(star.alpha * twinkle, 0.12, 1);
        ctx.fillStyle = star.color;
        ctx.beginPath();
        ctx.arc(sx, sy, star.r, 0, Math.PI * 2);
        ctx.fill();

        if (star.sparkle) {
          const arm = star.r * 2.8 * twinkle;
          ctx.strokeStyle = star.color;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(sx - arm, sy);
          ctx.lineTo(sx + arm, sy);
          ctx.moveTo(sx, sy - arm);
          ctx.lineTo(sx, sy + arm);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;

      // 2. Luminous crescent moon top-left with feathered radial aura
      const moonX = w * 0.14;
      const moonY = Math.max(96, Math.min(138, h * 0.18));
      const moonR = isNarrow ? 24 : 32;
      const auraR = moonR * 4.4;
      const moonAura = ctx.createRadialGradient(moonX, moonY, moonR * 0.4, moonX, moonY, auraR);
      moonAura.addColorStop(0.0, "rgba(254, 249, 195, 0.28)");
      moonAura.addColorStop(0.45, "rgba(186, 230, 253, 0.10)");
      moonAura.addColorStop(1.0, "rgba(15, 23, 42, 0)");
      ctx.fillStyle = moonAura;
      ctx.beginPath();
      ctx.arc(moonX, moonY, auraR, 0, Math.PI * 2);
      ctx.fill();

      // Crescent silhouette using smooth intersecting arcs over any sky stars
      ctx.save();
      ctx.translate(moonX, moonY);
      ctx.rotate(-0.35);
      ctx.fillStyle = "#FEF9C3";
      ctx.beginPath();
      ctx.arc(0, 0, moonR, Math.PI * 0.5, Math.PI * 1.5, false);
      ctx.quadraticCurveTo(-moonR * 0.18, 0, 0, moonR);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 3. Soft moonlit night clouds
      const cloudScaleFactor = isNarrow ? 0.78 : 1;
      ctx.fillStyle = "rgba(30, 41, 59, 0.54)";
      for (const cloud of state.skyClouds) {
        const cx = cloud.x;
        const cy = h * cloud.yRatio;
        const sc = cloud.scale * cloudScaleFactor;

        ctx.beginPath();
        for (const puff of cloud.puffs) {
          const px = cx + puff.dx * sc;
          const py = cy + puff.dy * sc;
          const pr = puff.r * sc;
          ctx.moveTo(px + pr, py);
          ctx.arc(px, py, pr, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      // 4. Silhouetted night flock
      const flock = state.skyFlock;
      if (flock.active && flock.birds.length > 0) {
        const baseY = h * flock.yRatio;
        ctx.strokeStyle = "rgba(148, 163, 184, 0.46)";
        ctx.lineWidth = 1.6;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        for (const bird of flock.birds) {
          const bx = flock.x + bird.dx;
          const by = baseY + bird.dy;
          const wingLift = Math.sin(nowSec * bird.flapSpeed + bird.flapPhase) * (bird.size * 0.45);
          const span = bird.size;
          ctx.beginPath();
          ctx.moveTo(bx - span, by - span * 0.35 + wingLift);
          ctx.quadraticCurveTo(bx - span * 0.45, by - span * 0.55 + wingLift * 0.5, bx, by);
          ctx.quadraticCurveTo(bx + span * 0.45, by - span * 0.55 + wingLift * 0.5, bx + span, by - span * 0.35 + wingLift);
          ctx.stroke();
        }
      }

      ctx.restore();
      return;
    }

    // 1. Top-left atmospheric radial sunlight glow & subtle diagonal sunbeams
    const sunX = w * 0.12;
    const sunY = Math.max(92, Math.min(132, h * 0.165));
    const sunRadius = isNarrow ? 155 : 235;

    // Subtle diagonal sunbeams fanning downward and right, fading before mid-screen
    const rayLen = Math.min(w * 0.42, isNarrow ? 220 : 360);
    const sunbeams = [
      { angle: 0.18, halfSpread: 0.065 },
      { angle: 0.42, halfSpread: 0.085 },
      { angle: 0.68, halfSpread: 0.070 },
      { angle: 0.94, halfSpread: 0.055 },
    ];
    for (const ray of sunbeams) {
      const a1 = ray.angle - ray.halfSpread;
      const a2 = ray.angle + ray.halfSpread;
      const endX = sunX + Math.cos(ray.angle) * rayLen;
      const endY = sunY + Math.sin(ray.angle) * rayLen;
      const rayGrad = ctx.createLinearGradient(sunX, sunY, endX, endY);
      rayGrad.addColorStop(0.0, "rgba(255, 253, 224, 0.08)");
      rayGrad.addColorStop(0.55, "rgba(255, 253, 224, 0.04)");
      rayGrad.addColorStop(1.0, "rgba(255, 253, 224, 0)");

      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(sunX, sunY);
      ctx.lineTo(sunX + Math.cos(a1) * rayLen, sunY + Math.sin(a1) * rayLen);
      ctx.lineTo(sunX + Math.cos(a2) * rayLen, sunY + Math.sin(a2) * rayLen);
      ctx.closePath();
      ctx.fill();
    }

    // Multi-stop radial gradient that feathers seamlessly into the sky
    const sunGrad = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunRadius);
    sunGrad.addColorStop(0.0, "rgba(255, 253, 235, 0.95)");
    sunGrad.addColorStop(0.15, "rgba(254, 240, 138, 0.55)");
    sunGrad.addColorStop(0.45, "rgba(254, 249, 195, 0.18)");
    sunGrad.addColorStop(1.0, "rgba(255, 255, 255, 0)");

    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunRadius, 0, Math.PI * 2);
    ctx.fill();

    // 2. Drifting fluffy layered white clouds in the upper 45% of the sky
    const cloudScaleFactor = isNarrow ? 0.78 : 1;
    ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
    for (const cloud of state.skyClouds) {
      const cx = cloud.x;
      const cy = h * cloud.yRatio;
      const sc = cloud.scale * cloudScaleFactor;

      ctx.beginPath();
      for (const puff of cloud.puffs) {
        const px = cx + puff.dx * sc;
        const py = cy + puff.dy * sc;
        const pr = puff.r * sc;
        ctx.moveTo(px + pr, py);
        ctx.arc(px, py, pr, 0, Math.PI * 2);
      }
      ctx.fill();
    }

    // 3. Occasional distant flock of 3 muted slate-blue V-shaped birds
    const flock = state.skyFlock;
    if (flock.active && flock.birds.length > 0) {
      const baseY = h * flock.yRatio;
      ctx.strokeStyle = "rgba(71, 85, 105, 0.72)";
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      for (const bird of flock.birds) {
        const bx = flock.x + bird.dx;
        const by = baseY + bird.dy;
        const wingLift = Math.sin(nowSec * bird.flapSpeed + bird.flapPhase) * (bird.size * 0.45);
        const span = bird.size;

        ctx.beginPath();
        ctx.moveTo(bx - span, by - span * 0.35 + wingLift);
        ctx.quadraticCurveTo(bx - span * 0.45, by - span * 0.55 + wingLift * 0.5, bx, by);
        ctx.quadraticCurveTo(bx + span * 0.45, by - span * 0.55 + wingLift * 0.5, bx + span, by - span * 0.35 + wingLift);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  /**
   * Draws the sturdy wooden / earthy Left Launchpad ("Insert PDF" Platform)
   * and filename pill with crisp contrast over the grassy landscape.
   */
  function drawLaunchpad(nowSec) {
    const pad = state.launchpad;
    const isDropHighlight = state.isFileDragOver;
    const isHover = state.hoverTarget === "platform";

    ctx.save();
    ctx.shadowBlur = 0;

    // Sturdy wooden support posts extending down into the grass
    const sc = state.uiScale || 1;
    const pillarW = Math.round(18 * sc);
    const pillarInset = Math.round(20 * sc);
    const pillarLeftX = pad.x + pillarInset;
    const pillarRightX = pad.x + pad.width - pillarInset - pillarW;
    const pillarH = state.height - (pad.y + pad.height);

    ctx.fillStyle = THEME.WOOD_DARK;
    ctx.fillRect(pillarLeftX, pad.y + pad.height - 2, pillarW, pillarH + 2);
    ctx.fillRect(pillarRightX, pad.y + pad.height - 2, pillarW, pillarH + 2);

    ctx.strokeStyle = "#24160a";
    ctx.lineWidth = 1;
    ctx.strokeRect(pillarLeftX + 0.5, pad.y + pad.height, pillarW - 1, pillarH);
    ctx.strokeRect(pillarRightX + 0.5, pad.y + pad.height, pillarW - 1, pillarH);

    // Wooden cross-brace truss between pillars
    ctx.strokeStyle = THEME.WOOD_DARK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(pillarLeftX + pillarW, pad.y + pad.height + 10);
    ctx.lineTo(pillarRightX, Math.min(state.height, pad.y + pad.height + 90));
    ctx.moveTo(pillarRightX, pad.y + pad.height + 10);
    ctx.lineTo(pillarLeftX + pillarW, Math.min(state.height, pad.y + pad.height + 90));
    ctx.stroke();

    // Main organic wooden / earthy platform (#4a3728 / #332211)
    drawRoundedRect(pad.x, pad.y, pad.width, pad.height, 8);
    ctx.fillStyle = isDropHighlight ? "#5c4432" : THEME.WOOD_BASE;
    ctx.fill();

    // Top beveled wood plank highlight
    drawRoundedRect(pad.x + 2, pad.y + 2, pad.width - 4, 6, 4);
    ctx.fillStyle = THEME.WOOD_LIGHT;
    ctx.fill();

    // Subtle wood-grain rule line
    ctx.strokeStyle = "rgba(51, 34, 17, 0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.x + 12, pad.y + pad.height - 10);
    ctx.lineTo(pad.x + pad.width - 12, pad.y + pad.height - 10);
    ctx.stroke();

    drawRoundedRect(pad.x, pad.y, pad.width, pad.height, 8);
    ctx.lineWidth = isDropHighlight ? 2.4 : 1.5;
    ctx.strokeStyle = isDropHighlight
      ? "#38BDF8"
      : isHover
        ? "#93C5FD"
        : THEME.WOOD_DARK;
    ctx.stroke();

    // Dashed drop-zone outline when idle/hovering, or glowing animated dashed outline on dragover
    if (
      isDropHighlight ||
      state.gameState === GAME_STATES.WAITING_FOR_PDF ||
      isHover
    ) {
      ctx.save();
      if (isDropHighlight) {
        drawRoundedRect(pad.x - 4, pad.y - 4, pad.width + 8, pad.height + 8, 10);
        ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
        ctx.fill();
        ctx.strokeStyle = "#38BDF8";
        ctx.lineWidth = 2.6;
        ctx.setLineDash([7, 4]);
        ctx.lineDashOffset = -(nowSec * 32);
        ctx.stroke();
      } else {
        drawRoundedRect(pad.x + 4, pad.y + 4, pad.width - 8, pad.height - 8, 6);
        ctx.strokeStyle = isHover
          ? "rgba(248, 250, 252, 0.85)"
          : "rgba(248, 250, 252, 0.36)";
        ctx.lineWidth = isHover ? 1.8 : 1.2;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Platform labels cleanly inside the wooden platform:
    const isWordToPdf = currentMode === "docx-to-pdf";
    const isPptToPdf = currentMode === "pptx-to-pdf";
    const isMergePdf = currentMode === "merge-pdf";
    const isImgToPdf = currentMode === "img-to-pdf";
    const isCompactPad = pad.width < 135;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${isCompactPad ? 12 : 14}px "Space Grotesk", "Inter", sans-serif`;
    const labelText = isDropHighlight
      ? "Drop file here!"
      : isWordToPdf
        ? "Insert Word"
        : isPptToPdf
          ? "Insert PPT"
          : isMergePdf
            ? "Insert 2\u201310 PDFs"
            : isImgToPdf
              ? "Insert Images"
              : "Insert PDF";
    ctx.fillText(labelText, pad.x + pad.width / 2, pad.y + pad.height * 0.36, pad.width - 12);

    ctx.fillStyle = "#F5E6D3";
    ctx.font = `500 ${isCompactPad ? 10 : 11}px "Inter", sans-serif`;
    ctx.fillText(
      isWordToPdf
        ? "Click or drop .docx"
        : isPptToPdf
          ? "Click or drop .pptx"
          : isMergePdf
            ? "Click or drop multiple .pdf files"
            : isImgToPdf
              ? "Click or drop .jpg / .png"
              : "Click or drop .pdf",
      pad.x + pad.width / 2,
      pad.y + pad.height * 0.72,
      pad.width - 12
    );

    ctx.restore();
  }

  /**
   * Draws the stylized bird character standing on the Left Launchpad (with dynamic
   * eye-tracking, celebratory jumps on hit, and shocked expression on miss), plus
   * the forked slingshot and back glowing cyan elastic band.
   */
  function drawCharacterAndSlingshotBack(nowSec) {
    const char = state.character;
    const anchor = state.slingshotAnchor;
    const mood = state.birdReaction.mood;

    let idleBob = 0;
    let jumpOffset = 0;
    let shockShakeX = 0;

    if (mood === "CELEBRATING") {
      // Joyful bouncing jump on target hit
      jumpOffset = Math.abs(Math.sin(state.birdReaction.timer * 10.5)) * 22;
    } else if (mood === "SHOCKED") {
      shockShakeX = Math.sin(state.birdReaction.timer * 48) * 2.5;
    } else if (
      state.gameState === GAME_STATES.WAITING_FOR_PDF ||
      state.gameState === GAME_STATES.READY
    ) {
      idleBob = Math.sin(nowSec * 2.6) * 2.2;
    }

    ctx.save();

    // --- Wooden Y-Fork Slingshot Base & Back Fork ---
    const geom = getSlingshotGeometry();

    // Back (left/taller) elastic band behind PDF projectile
    drawSlingshotElasticLayer(geom, true);

    // Tapered wooden trunk + back (left/taller) fork branch
    drawWoodenTrunkAndBackFork(geom);

    // Draw remaining queued birds lined up neatly behind the slingshot in Merge PDF mode
    if (
      currentMode === "merge-pdf" &&
      state.birdQueue.length > 0 &&
      state.gameState !== GAME_STATES.CONVERTED
    ) {
      drawQueuedMergeBirds(nowSec);
    }

    // --- Classic Angry Birds Character standing on platform (mode-aware palette) ---
    const modePalettes = {
      "docx-to-pdf": {
        highlight: "#3B82F6",
        body: "#2563EB",
        shadow: "#1D4ED8",
        belly: "#DBEAFE",
        bellyShadow: "rgba(147, 197, 253, 0.35)",
        spot: "#1E40AF",
        socket: "rgba(30, 58, 138, 0.42)",
      },
      "pptx-to-pdf": {
        highlight: "#FB923C",
        body: "#EA580C",
        shadow: "#C2410C",
        belly: "#FFEDD5",
        bellyShadow: "rgba(253, 186, 116, 0.32)",
        spot: "#9A3412",
        socket: "rgba(154, 52, 18, 0.42)",
      },
      "compress-pdf": {
        highlight: "#10B981",
        body: "#059669",
        shadow: "#047857",
        belly: "#D1FAE5",
        bellyShadow: "rgba(110, 231, 183, 0.35)",
        spot: "#065F46",
        socket: "rgba(6, 95, 70, 0.42)",
      },
      "merge-pdf": {
        highlight: "#F59E0B",
        body: "#D97706",
        shadow: "#B45309",
        belly: "#FEF3C7",
        bellyShadow: "rgba(253, 230, 138, 0.35)",
        spot: "#92400E",
        socket: "rgba(146, 64, 14, 0.42)",
      },
      "pdf-to-img": {
        highlight: "#6366F1",
        body: "#4F46E5",
        shadow: "#3730A3",
        belly: "#E0E7FF",
        bellyShadow: "rgba(165, 180, 252, 0.35)",
        spot: "#312E81",
        socket: "rgba(49, 46, 129, 0.42)",
      },
      "img-to-pdf": {
        highlight: "#22D3EE",
        body: "#0891B2",
        shadow: "#0E7490",
        belly: "#CFFAFE",
        bellyShadow: "rgba(165, 243, 252, 0.35)",
        spot: "#155E75",
        socket: "rgba(21, 94, 117, 0.42)",
      },
    };
    const birdPalette = modePalettes[currentMode] || {
      highlight: "#EF4444",
      body: "#D92626",
      shadow: "#991B1B",
      belly: "#E6C7A8",
      bellyShadow: "rgba(180, 140, 100, 0.25)",
      spot: "#B91C1C",
      socket: "rgba(153, 27, 27, 0.45)",
    };

    const R = 24;
    const charScale = state.uiScale || 1;
    const cx = char.x + shockShakeX;
    const cy = char.y - R + idleBob - jumpOffset;

    // Subtle lean back when aiming; cheerful hop-tilt when celebrating
    let leanAngle = 0;
    if (state.gameState === GAME_STATES.AIMING) {
      leanAngle = -0.14 * state.aim.powerRatio;
    } else if (mood === "CELEBRATING") {
      leanAngle = Math.sin(state.birdReaction.timer * 10.5) * 0.08;
    }

    ctx.save();
    ctx.shadowBlur = 0;
    ctx.translate(char.x, char.y);
    ctx.scale(charScale, charScale);
    ctx.translate(-char.x, -char.y);
    ctx.translate(cx, char.y - jumpOffset);
    ctx.rotate(leanAngle);
    ctx.translate(-cx, -(char.y - jumpOffset));

    // 1. Three fanned-out matte black tail feathers (#18181B) at back-left
    const tailAnchorX = cx - R + 3;
    const tailAnchorY = cy + 4;
    [
      { angle: -0.45, len: 15, tipW: 4.5 },
      { angle: -0.05, len: 17, tipW: 4.8 },
      { angle: 0.36, len: 14, tipW: 4.2 },
    ].forEach((tf) => {
      ctx.save();
      ctx.translate(tailAnchorX, tailAnchorY);
      ctx.rotate(tf.angle);
      ctx.fillStyle = "#18181B";
      ctx.beginPath();
      ctx.moveTo(2, -1.5);
      ctx.lineTo(-tf.len, -tf.tipW);
      ctx.lineTo(-tf.len + 2, tf.tipW);
      ctx.lineTo(2, 1.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });

    // 2. Two angled crimson-red crest feathers protruding from top-left of head
    [
      { x: cx - 10, y: cy - R + 2, rx: 10.5, ry: 4.2, rot: 0.25 },
      { x: cx - 13, y: cy - R + 6, rx: 8.5, ry: 3.4, rot: -0.08 },
    ].forEach((cf) => {
      ctx.save();
      ctx.translate(cf.x, cf.y);
      ctx.rotate(cf.rot);
      const cGrad = ctx.createLinearGradient(-cf.rx, -cf.ry, cf.rx, cf.ry);
      cGrad.addColorStop(0, birdPalette.highlight);
      cGrad.addColorStop(0.6, birdPalette.body);
      cGrad.addColorStop(1, birdPalette.shadow);
      ctx.fillStyle = cGrad;
      ctx.beginPath();
      ctx.ellipse(-cf.rx * 0.45, 0, cf.rx, cf.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // 3. Round crimson-red sphere (#D92626) with radial shading (#EF4444 -> #991B1B)
    const bodyGrad = ctx.createRadialGradient(
      cx - R * 0.36,
      cy - R * 0.38,
      3,
      cx,
      cy,
      R + 2
    );
    bodyGrad.addColorStop(0, birdPalette.highlight);
    bodyGrad.addColorStop(0.55, birdPalette.body);
    bodyGrad.addColorStop(1, birdPalette.shadow);

    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Clip belly & cheek spots cleanly inside the round body contour
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    // 4. Curved belly patch along lower front curve
    ctx.fillStyle = birdPalette.belly;
    ctx.beginPath();
    ctx.ellipse(cx + 6, cy + R * 0.84, R * 0.9, R * 0.56, -0.08, 0, Math.PI * 2);
    ctx.fill();

    // Subtle shadow along very bottom of belly
    ctx.fillStyle = birdPalette.bellyShadow;
    ctx.beginPath();
    ctx.ellipse(cx + 6, cy + R * 1.04, R * 0.92, R * 0.38, -0.08, 0, Math.PI * 2);
    ctx.fill();

    // 5. Two subtle darker cheek oval spots on left cheek
    ctx.fillStyle = birdPalette.spot;
    ctx.save();
    ctx.translate(cx - 13.5, cy + 5.5);
    ctx.rotate(-0.35);
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.8, 4.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(cx - 18, cy + 11.5);
    ctx.rotate(-0.2);
    ctx.beginPath();
    ctx.ellipse(0, 0, 2.3, 2.9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore(); // End body clip

    // 6. Face: subtle eye-socket shading + expressive side-by-side white eyes
    const eyeY = cy - 1.5;
    const leftEye = { x: cx + 2.5, y: eyeY, rx: 5.8, ry: 6.2 };
    const rightEye = { x: cx + 13, y: eyeY - 0.5, rx: 5.0, ry: 5.7 };

    // Subtle eye-socket contour
    ctx.fillStyle = birdPalette.socket;
    ctx.beginPath();
    ctx.ellipse(cx + 7.5, eyeY + 0.5, 13.5, 7.8, -0.04, 0, Math.PI * 2);
    ctx.fill();

    // Calculate pupil tracking toward dragged/flying PDF
    let lookX = 1.6;
    let lookY = -0.3;
    if (
      state.gameState === GAME_STATES.AIMING ||
      state.gameState === GAME_STATES.FLYING
    ) {
      const dx = state.projectile.x - (cx + 8);
      const dy = state.projectile.y - eyeY;
      const dist = Math.hypot(dx, dy);
      if (dist > 1) {
        const pupilMax = 2.2;
        lookX = (dx / dist) * pupilMax;
        lookY = (dy / dist) * pupilMax;
      }
    }

    if (mood === "CELEBRATING") {
      // Cheerful arched happy eyes during celebratory hop
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      [leftEye, rightEye].forEach((e) => {
        ctx.beginPath();
        ctx.arc(e.x, e.y + 1.5, 4.2, Math.PI * 1.12, Math.PI * 1.88);
        ctx.stroke();
      });
    } else if (state.isBlinking && mood !== "SHOCKED") {
      ctx.strokeStyle = "#111318";
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      [leftEye, rightEye].forEach((e) => {
        ctx.beginPath();
        ctx.moveTo(e.x - e.rx * 0.75, e.y);
        ctx.lineTo(e.x + e.rx * 0.75, e.y);
        ctx.stroke();
      });
    } else {
      // Expressive white eyes with dark brown irises (#451A03), black pupils & white catchlights
      [leftEye, rightEye].forEach((e, idx) => {
        const scale = mood === "SHOCKED" ? 1.14 : 1;
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.ellipse(e.x, e.y, e.rx * scale, e.ry * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = "#991B1B";
        ctx.stroke();

        const irisR = mood === "SHOCKED" ? 2.1 : idx === 0 ? 3.1 : 2.8;
        const ix = e.x + (mood === "SHOCKED" ? 1.2 : lookX);
        const iy = e.y + (mood === "SHOCKED" ? 0.5 : lookY);

        // Dark brown iris (#451A03)
        ctx.fillStyle = "#451A03";
        ctx.beginPath();
        ctx.arc(ix, iy, irisR, 0, Math.PI * 2);
        ctx.fill();

        // Black pupil
        ctx.fillStyle = "#09090B";
        ctx.beginPath();
        ctx.arc(ix, iy, irisR * 0.54, 0, Math.PI * 2);
        ctx.fill();

        // Crisp white catchlight
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(ix - irisR * 0.35, iy - irisR * 0.35, 0.95, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 7. Thick, bold, angled black eyebrows (#111318) furrowing downward into a scowl
    let browDrop = 0;
    if (state.gameState === GAME_STATES.AIMING) {
      browDrop = 2.5 * state.aim.powerRatio;
    } else if (mood === "CELEBRATING") {
      browDrop = -2.2;
    } else if (mood === "SHOCKED") {
      browDrop = -3.2;
    }

    ctx.fillStyle = "#111318";
    // Left thick angled eyebrow
    ctx.beginPath();
    ctx.moveTo(cx - 5.5, eyeY - 9.5 + browDrop);
    ctx.lineTo(cx + 7.5, eyeY - 6.2 + browDrop);
    ctx.lineTo(cx + 6.8, eyeY - 2.6 + browDrop);
    ctx.lineTo(cx - 4.5, eyeY - 4.8 + browDrop);
    ctx.closePath();
    ctx.fill();

    // Right thick angled eyebrow
    ctx.beginPath();
    ctx.moveTo(cx + 8.5, eyeY - 6.2 + browDrop);
    ctx.lineTo(cx + 19.8, eyeY - 10.2 + browDrop);
    ctx.lineTo(cx + 19.2, eyeY - 5.8 + browDrop);
    ctx.lineTo(cx + 9.2, eyeY - 2.8 + browDrop);
    ctx.closePath();
    ctx.fill();

    // 8. Sharp, layered golden-yellow/orange triangular beak (#F59E0B upper, #D97706 lower)
    const squawkOpen =
      mood === "CELEBRATING"
        ? Math.abs(Math.sin(state.birdReaction.timer * 15)) * 3.8
        : mood === "SHOCKED"
          ? 3.2
          : 0;

    // Dark interior when beak opens for squawk / shock
    if (squawkOpen > 0.4) {
      ctx.fillStyle = "#450A0A";
      ctx.beginPath();
      ctx.moveTo(cx + 4.5, cy + 5.5);
      ctx.lineTo(cx + 18.5, cy + 5.5);
      ctx.lineTo(cx + 10.5, cy + 10.5 + squawkOpen);
      ctx.closePath();
      ctx.fill();
    }

    // Lower beak (#D97706)
    ctx.fillStyle = "#D97706";
    ctx.beginPath();
    ctx.moveTo(cx + 4.2, cy + 5.5 + squawkOpen * 0.5);
    ctx.lineTo(cx + 18.5, cy + 5.5 + squawkOpen * 0.5);
    ctx.lineTo(cx + 10.8, cy + 13.0 + squawkOpen);
    ctx.closePath();
    ctx.fill();

    // Upper sharp triangular beak (#F59E0B)
    ctx.fillStyle = "#F59E0B";
    ctx.beginPath();
    ctx.moveTo(cx + 2.2, cy + 5.8);
    ctx.lineTo(cx + 10.5, cy - 1.2);
    ctx.lineTo(cx + 21.5, cy + 5.6);
    ctx.lineTo(cx + 10.2, cy + 7.6);
    ctx.closePath();
    ctx.fill();

    // Subtle ridge highlight on upper beak
    ctx.fillStyle = "#FBBF24";
    ctx.beginPath();
    ctx.moveTo(cx + 10.5, cy - 0.6);
    ctx.lineTo(cx + 19.5, cy + 5.0);
    ctx.lineTo(cx + 10.2, cy + 5.2);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // Active hero bird queue number badge in Merge PDF mode
    if (
      currentMode === "merge-pdf" &&
      state.birdQueue.length > 0 &&
      state.mergedCount < state.birdQueue.length &&
      state.gameState !== GAME_STATES.CONVERTING &&
      state.gameState !== GAME_STATES.CONVERTED
    ) {
      const badgeY = char.y - (2 * R + 13 - idleBob + jumpOffset) * charScale;
      drawBirdNumberBadge(cx, badgeY, String(state.mergedCount + 1), "#D97706");
    }

    ctx.restore();
  }

  function drawBirdNumberBadge(bx, by, label, accentColor) {
    ctx.save();
    ctx.fillStyle = "#0F172A";
    ctx.beginPath();
    ctx.arc(bx, by, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = accentColor || "#F59E0B";
    ctx.stroke();
    ctx.fillStyle = "#F8FAFC";
    ctx.font = '700 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, bx, by + 0.5);
    ctx.restore();
  }

  function drawQueuedMergeBirds(nowSec) {
    const startIdx = state.mergedCount + 1;
    const total = state.birdQueue.length;
    if (startIdx >= total) return;

    const remaining = total - startIdx;
    const sc = state.uiScale || 1;
    const pad = state.launchpad;
    const rightMostX = state.character.x - 30 * sc;
    const leftBoundX = Math.max(14, pad.x - 24 * sc);
    const span = Math.max(20, rightMostX - leftBoundX);
    const step = clamp(span / Math.max(1, remaining), 11 * sc, 24 * sc);
    const miniR = 10.5;
    const scaledMiniR = miniR * sc;

    // Draw back-to-front so rightmost sits cleanly forward
    for (let offset = remaining - 1; offset >= 0; offset--) {
      const birdNumber = startIdx + offset + 1;
      const mx = rightMostX - offset * step;
      const hop = Math.abs(Math.sin(nowSec * 3.1 + offset * 0.9)) * 2.2 * sc;
      const my = pad.y - scaledMiniR - hop;

      ctx.save();
      ctx.shadowBlur = 0;
      ctx.translate(mx, my);
      ctx.scale(sc, sc);
      ctx.translate(-mx, -my);

      // Mini tail
      ctx.fillStyle = "#18181B";
      ctx.beginPath();
      ctx.moveTo(mx - miniR + 2, my);
      ctx.lineTo(mx - miniR - 6, my - 3);
      ctx.lineTo(mx - miniR - 5, my + 3);
      ctx.closePath();
      ctx.fill();

      // Round amber body
      const grad = ctx.createRadialGradient(mx - 3, my - 4, 2, mx, my, miniR + 1);
      grad.addColorStop(0, "#FBBF24");
      grad.addColorStop(0.6, "#D97706");
      grad.addColorStop(1, "#B45309");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(mx, my, miniR, 0, Math.PI * 2);
      ctx.fill();

      // Eyes & beak
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(mx + 2.5, my - 1, 2.7, 0, Math.PI * 2);
      ctx.arc(mx + 6.5, my - 1, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#111318";
      ctx.beginPath();
      ctx.arc(mx + 3.2, my - 1, 1.1, 0, Math.PI * 2);
      ctx.arc(mx + 7.1, my - 1, 1.0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#F59E0B";
      ctx.beginPath();
      ctx.moveTo(mx + 3.5, my + 2.5);
      ctx.lineTo(mx + 10.5, my + 3.5);
      ctx.lineTo(mx + 4.5, my + 5.5);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
      drawBirdNumberBadge(mx, my - scaledMiniR - 10 * sc, String(birdNumber), "#F59E0B");
    }
  }

  function getSlingshotGeometry() {
    const anchor = state.slingshotAnchor;
    const baseY = state.launchpad.y;
    const sc = state.uiScale || 1;

    return {
      sc,
      baseX: anchor.x,
      baseY,
      splitX: anchor.x,
      splitY: anchor.y + 18 * sc,
      backTipX: anchor.x - 14 * sc,
      backTipY: anchor.y - 22 * sc,
      frontTipX: anchor.x + 14 * sc,
      frontTipY: anchor.y - 16 * sc,
      backWrapX: anchor.x - 11.5 * sc,
      backWrapY: anchor.y - 11 * sc,
      frontWrapX: anchor.x + 12 * sc,
      frontWrapY: anchor.y - 6 * sc,
      idlePouchX: anchor.x - 36 * sc,
      idlePouchY: anchor.y - 1 * sc,
    };
  }

  function drawLeatherWrap(cx, cy, width, height, angleRad) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    drawRoundedRect(-width / 2, -height / 2, width, height, 3);
    ctx.fillStyle = "#3E1F0D";
    ctx.fill();
    ctx.strokeStyle = "#1C0D05";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function drawWoodKnot(cx, cy, rx, ry, angleRad) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    ctx.strokeStyle = "#78350F";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, -Math.PI * 0.65, Math.PI * 0.65);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 0.52, ry * 0.52, 0, -Math.PI * 0.6, Math.PI * 0.6);
    ctx.stroke();
    ctx.restore();
  }

  function drawWoodenTrunkAndBackFork(g) {
    const sc = g.sc;
    ctx.save();
    ctx.shadowBlur = 0;

    // Tapered trunk + left/back curved branch silhouette
    ctx.beginPath();
    ctx.moveTo(g.baseX - 6.5 * sc, g.baseY);
    ctx.lineTo(g.baseX - 5 * sc, g.splitY + 2 * sc);
    ctx.quadraticCurveTo(g.splitX - 11 * sc, g.splitY - 12 * sc, g.backTipX - 5 * sc, g.backTipY);
    ctx.lineTo(g.backTipX + 5.5 * sc, g.backTipY);
    ctx.quadraticCurveTo(g.splitX - 1 * sc, g.splitY - 12 * sc, g.splitX + 4.5 * sc, g.splitY + 2 * sc);
    ctx.lineTo(g.baseX + 6.5 * sc, g.baseY);
    ctx.closePath();

    // Base warm medium-brown wood fill
    ctx.fillStyle = "#A16207";
    ctx.fill();

    // Clip shading, highlight strip, and grain inside trunk/back fork
    ctx.save();
    ctx.clip();

    // Golden-tan highlight strip along the left edge
    ctx.strokeStyle = "#D97706";
    ctx.lineWidth = 3.5 * sc;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(g.baseX - 4.2 * sc, g.baseY);
    ctx.lineTo(g.baseX - 3.2 * sc, g.splitY);
    ctx.quadraticCurveTo(g.splitX - 9 * sc, g.splitY - 12 * sc, g.backTipX - 3.2 * sc, g.backTipY);
    ctx.stroke();

    // Darker brown shading along the right edge
    ctx.strokeStyle = "#78350F";
    ctx.lineWidth = 3 * sc;
    ctx.beginPath();
    ctx.moveTo(g.baseX + 5.2 * sc, g.baseY);
    ctx.lineTo(g.baseX + 3.8 * sc, g.splitY);
    ctx.stroke();

    // Curved wood-grain knot rings
    drawWoodKnot(g.baseX + 2.5 * sc, g.baseY - 14 * sc, 3.5 * sc, 5 * sc, 0.05);
    drawWoodKnot(g.backTipX + 0.5 * sc, g.backTipY + 22 * sc, 3 * sc, 4 * sc, -0.25);

    ctx.restore();

    // Crisp 2.5px dark-brown/black outline
    ctx.strokeStyle = "#291509";
    ctx.lineWidth = 2.5;
    ctx.lineJoin = "round";
    ctx.stroke();

    // Light cream cut-wood oval cap at the top of the back fork
    ctx.fillStyle = "#FEF3C7";
    ctx.strokeStyle = "#291509";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(g.backTipX + 0.2 * sc, g.backTipY, 5.4 * sc, 2.3 * sc, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Thick dark espresso-brown leather wrap near top of back fork
    drawLeatherWrap(g.backWrapX, g.backWrapY, 12.5 * sc, 9.5 * sc, -0.18);

    ctx.restore();
  }

  function drawWoodenFrontFork(g) {
    const sc = g.sc;
    ctx.save();
    ctx.shadowBlur = 0;

    // Curved right/front branch extending from Y-split
    ctx.beginPath();
    ctx.moveTo(g.splitX - 2.5 * sc, g.splitY + 4 * sc);
    ctx.quadraticCurveTo(g.splitX + 6 * sc, g.splitY - 12 * sc, g.frontTipX - 4.8 * sc, g.frontTipY);
    ctx.lineTo(g.frontTipX + 4.8 * sc, g.frontTipY);
    ctx.quadraticCurveTo(g.splitX + 14 * sc, g.splitY - 10 * sc, g.splitX + 5.2 * sc, g.splitY + 4 * sc);
    ctx.closePath();

    ctx.fillStyle = "#B45309";
    ctx.fill();

    ctx.save();
    ctx.clip();

    // Golden-tan highlight along left edge of front fork
    ctx.strokeStyle = "#D97706";
    ctx.lineWidth = 3 * sc;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(g.splitX - 0.5 * sc, g.splitY + 2 * sc);
    ctx.quadraticCurveTo(g.splitX + 7.5 * sc, g.splitY - 12 * sc, g.frontTipX - 2.8 * sc, g.frontTipY);
    ctx.stroke();

    // Darker right-edge shading
    ctx.strokeStyle = "#78350F";
    ctx.lineWidth = 2.8 * sc;
    ctx.beginPath();
    ctx.moveTo(g.splitX + 4.4 * sc, g.splitY + 2 * sc);
    ctx.quadraticCurveTo(g.splitX + 13 * sc, g.splitY - 10 * sc, g.frontTipX + 3.8 * sc, g.frontTipY);
    ctx.stroke();

    drawWoodKnot(g.frontTipX - 2.5 * sc, g.frontTipY + 18 * sc, 2.8 * sc, 4 * sc, 0.2);
    ctx.restore();

    // Crisp 2.5px dark outline
    ctx.strokeStyle = "#291509";
    ctx.lineWidth = 2.5;
    ctx.lineJoin = "round";
    ctx.stroke();

    // Cut-wood oval cap at top of front fork
    ctx.fillStyle = "#FEF3C7";
    ctx.strokeStyle = "#291509";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(g.frontTipX, g.frontTipY, 4.9 * sc, 2.1 * sc, 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Thick dark espresso-brown leather wrap near top of front fork
    drawLeatherWrap(g.frontWrapX, g.frontWrapY, 11.5 * sc, 9 * sc, 0.14);

    ctx.restore();
  }

  function getSlingshotBandTarget() {
    if (
      state.gameState === GAME_STATES.READY ||
      state.gameState === GAME_STATES.AIMING
    ) {
      return { x: state.projectile.x, y: state.projectile.y + 2 };
    }
    if (state.bandSnap.active) {
      return {
        x: state.slingshotAnchor.x + state.bandSnap.offsetX,
        y: state.slingshotAnchor.y + state.bandSnap.offsetY,
      };
    }
    return null;
  }

  /**
   * Draws a 5px dark espresso-brown elastic band (#3E1F0D) either stretched
   * to the PDF pouch or hanging in a gentle curve when idle.
   */
  function drawSlingshotElasticLayer(g, isBack) {
    const bandTarget = getSlingshotBandTarget();
    const fx = isBack ? g.backWrapX : g.frontWrapX;
    const fy = isBack ? g.backWrapY : g.frontWrapY;

    ctx.save();
    ctx.shadowBlur = 0;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (bandTarget) {
      const tx =
        !isBack &&
          (state.gameState === GAME_STATES.READY || state.gameState === GAME_STATES.AIMING)
          ? bandTarget.x - 14 * g.sc
          : bandTarget.x;
      const ty = bandTarget.y;
      const stretch = Math.hypot(tx - fx, ty - fy);
      const tension = clamp(stretch / getEffectiveMaxPull(), 0, 1);

      ctx.strokeStyle = "#1C0D05";
      ctx.lineWidth = Math.max(3.6, (6.8 - tension * 1.4) * g.sc);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();

      ctx.strokeStyle = "#3E1F0D";
      ctx.lineWidth = Math.max(2.6, (5.0 - tension * 1.4) * g.sc);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    } else {
      // Idle gentle hanging curve to the left of the forks
      const px = g.idlePouchX;
      const py = g.idlePouchY;
      const ctrlX = isBack ? fx - 14 * g.sc : fx - 18 * g.sc;
      const ctrlY = isBack ? py + 2 * g.sc : py + 15 * g.sc;

      ctx.strokeStyle = "#1C0D05";
      ctx.lineWidth = Math.max(4.0, 6.8 * g.sc);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(ctrlX, ctrlY, px, py);
      ctx.stroke();

      ctx.strokeStyle = "#3E1F0D";
      ctx.lineWidth = Math.max(3.0, 5.0 * g.sc);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(ctrlX, ctrlY, px, py);
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * Draws the dark leather slingshot pouch cradling the PDF icon when loaded/aiming,
   * plus the front elastic band and front wooden fork branch.
   */
  function drawSlingshotFront() {
    const anchor = state.slingshotAnchor;
    const g = getSlingshotGeometry();

    ctx.save();
    ctx.shadowBlur = 0;

    // Tactile dark leather pouch wrapping the back edge of the PDF
    if (
      state.loadedPdf &&
      (state.gameState === GAME_STATES.READY ||
        state.gameState === GAME_STATES.AIMING)
    ) {
      const p = state.projectile;
      const pullAngle =
        state.gameState === GAME_STATES.AIMING
          ? Math.atan2(anchor.y - p.y, anchor.x - p.x)
          : 0;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(g.sc, g.sc);
      ctx.rotate(pullAngle);

      drawRoundedRect(-21, -13, 12, 28, 4);
      ctx.fillStyle = "#3E1F0D";
      ctx.fill();
      ctx.strokeStyle = "#1C0D05";
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }

    // Front elastic band (#3E1F0D, 5px thick)
    drawSlingshotElasticLayer(g, false);

    // Front wooden fork branch + leather wrap
    drawWoodenFrontFork(g);

    ctx.restore();
  }

  /**
   * Draws the dynamic dashed parabolic trajectory arc with alternating
   * black and white/cyan segments during aiming.
   */
  function drawTrajectoryArc() {
    if (state.gameState !== GAME_STATES.AIMING) return;

    const pullVectorX = state.aim.pullX - state.slingshotAnchor.x;
    const pullDist = Math.hypot(
      pullVectorX,
      state.slingshotAnchor.y - state.aim.pullY
    );
    if (pullDist < PHYSICS.MIN_PULL_DISTANCE || pullVectorX >= -12) return;

    const points = computeTrajectoryPoints();
    if (points.length < 2) return;

    ctx.save();
    ctx.shadowBlur = 0;
    ctx.lineCap = "round";

    // Walk along the simulated parabola in uniform arc-length steps
    // and alternate clean, flat WHITE (#f8fafc) and MUTED SLATE (#64748b) dashes
    const dashLen = PHYSICS.TRAJECTORY_DASH_LEN;
    const gapLen = PHYSICS.TRAJECTORY_GAP_LEN;
    const period = dashLen + gapLen;

    let totalArcLen = 0;
    const arcLengths = [0];
    for (let i = 1; i < points.length; i++) {
      totalArcLen += Math.hypot(
        points[i].x - points[i - 1].x,
        points[i].y - points[i - 1].y
      );
      arcLengths.push(totalArcLen);
    }

    let segmentIndex = 0;
    let cursorDist = 8;
    let ptIdx = 0;

    function sampleAtDist(d) {
      while (ptIdx < arcLengths.length - 2 && arcLengths[ptIdx + 1] < d) {
        ptIdx++;
      }
      const d0 = arcLengths[ptIdx];
      const d1 = arcLengths[ptIdx + 1];
      const span = Math.max(0.0001, d1 - d0);
      const t = clamp((d - d0) / span, 0, 1);
      return {
        x: points[ptIdx].x + (points[ptIdx + 1].x - points[ptIdx].x) * t,
        y: points[ptIdx].y + (points[ptIdx + 1].y - points[ptIdx].y) * t,
      };
    }

    while (cursorDist + dashLen < totalArcLen) {
      const pStart = sampleAtDist(cursorDist);
      const pEnd = sampleAtDist(cursorDist + dashLen);
      const fade = 1 - Math.pow(cursorDist / Math.max(1, totalArcLen), 1.8) * 0.65;

      const isCharcoal = segmentIndex % 2 === 0;
      ctx.globalAlpha = fade;

      if (isCharcoal) {
        ctx.strokeStyle = state.isNightSky ? "#94A3B8" : "#334155";
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(pStart.x, pStart.y);
        ctx.lineTo(pEnd.x, pEnd.y);
        ctx.stroke();
      } else {
        // Crisp white dashed highlight with subtle dark outline for sky readability
        ctx.strokeStyle = state.isNightSky ? "rgba(15, 23, 42, 0.7)" : "rgba(51, 65, 85, 0.55)";
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.moveTo(pStart.x, pStart.y);
        ctx.lineTo(pEnd.x, pEnd.y);
        ctx.stroke();

        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(pStart.x, pStart.y);
        ctx.lineTo(pEnd.x, pEnd.y);
        ctx.stroke();
      }

      cursorDist += period;
      segmentIndex++;
    }

    ctx.restore();
  }

  /**
   * Draws the glowing coral/red "PDF" document projectile (in hand or flying).
   */
  function drawPdfProjectile(nowSec) {
    if (state.gameState === GAME_STATES.WAITING_FOR_PDF) {
      return;
    }

    if (
      state.gameState === GAME_STATES.CONVERTING ||
      state.gameState === GAME_STATES.CONVERTED ||
      state.gameState === GAME_STATES.MISSED
    ) {
      return;
    }

    const p = state.projectile;
    const sc = state.uiScale || 1;

    // Fading flight motion trail
    if (state.gameState === GAME_STATES.FLYING && p.trail.length > 1) {
      ctx.save();
      for (let i = 1; i < p.trail.length; i++) {
        const t = i / p.trail.length;
        ctx.strokeStyle = `rgba(239, 68, 68, ${(t * 0.48).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.5, t * 7 * sc);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p.trail[i - 1].x, p.trail[i - 1].y);
        ctx.lineTo(p.trail[i].x, p.trail[i].y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Gentle idle bobbing offset when bird is loaded and ready to pull
    const readyBob = state.gameState === GAME_STATES.READY ? Math.sin(nowSec * 3.2) * 2.5 * sc : 0;
    const drawY = p.y + readyBob;

    // Ready-to-aim pulsing dashed ring
    if (state.gameState === GAME_STATES.READY) {
      const ringPulse = 0.5 + 0.5 * Math.sin(nowSec * 3.8);
      const isHoverProj = state.hoverTarget === "projectile";
      const ringAlpha = isHoverProj ? 0.92 : 0.42 + ringPulse * 0.42;
      const ringRadius = (29 + ringPulse * 4.5) * sc;

      ctx.save();
      ctx.strokeStyle = state.isNightSky
        ? `rgba(186, 230, 253, ${ringAlpha.toFixed(2)})`
        : isHoverProj
          ? `rgba(29, 78, 216, ${ringAlpha.toFixed(2)})`
          : `rgba(15, 23, 42, ${ringAlpha.toFixed(2)})`;
      ctx.lineWidth = isHoverProj ? 2.2 : 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(p.x, drawY, ringRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      if (!state.hasDraggedOnce) {
        // Animated dotted pull-back aim guide behind the slingshot pouch until drag starts
        const pulse = (Math.sin(nowSec * 4.5) + 1) * 0.5;
        const guideStartX = p.x - 16 * sc;
        const guideStartY = drawY + 4 * sc;
        const guideEndX = p.x - (78 + pulse * 10) * sc;
        const guideEndY = drawY + (30 + pulse * 4) * sc;

        ctx.save();
        ctx.strokeStyle = state.isNightSky
          ? "rgba(226, 232, 240, 0.88)"
          : "rgba(15, 23, 42, 0.78)";
        ctx.fillStyle = state.isNightSky
          ? "rgba(226, 232, 240, 0.88)"
          : "rgba(15, 23, 42, 0.78)";
        ctx.lineWidth = 2.6;
        ctx.lineCap = "round";
        ctx.setLineDash([4, 6]);
        ctx.lineDashOffset = -(nowSec * 36);
        ctx.beginPath();
        ctx.moveTo(guideStartX, guideStartY);
        ctx.lineTo(guideEndX, guideEndY);
        ctx.stroke();
        ctx.setLineDash([]);

        const angle = Math.atan2(guideEndY - guideStartY, guideEndX - guideStartX);
        ctx.beginPath();
        ctx.moveTo(guideEndX, guideEndY);
        ctx.lineTo(guideEndX - 8 * Math.cos(angle - 0.5), guideEndY - 8 * Math.sin(angle - 0.5));
        ctx.lineTo(guideEndX - 8 * Math.cos(angle + 0.5), guideEndY - 8 * Math.sin(angle + 0.5));
        ctx.closePath();
        ctx.fill();

        const cueText = "Drag back to aim";
        ctx.font = '600 11px "Inter", sans-serif';
        const cw = ctx.measureText(cueText).width + 16;
        const cxCue = clamp(state.slingshotAnchor.x - cw / 2, 8, state.width - cw - 8);
        const cyCue = Math.max(8, state.slingshotAnchor.y - 56 * sc);
        drawRoundedRect(cxCue, cyCue, cw, 20, 999);
        ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
        ctx.fill();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#f8fafc";
        ctx.fillText(cueText, cxCue + cw / 2, cyCue + 10.5);
        ctx.restore();
      }
    }

    // Render flat matte crimson/brick-red PDF card projectile (#b91c1c, zero glow)
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.translate(p.x, drawY);
    ctx.rotate(p.rotation);
    ctx.scale(p.scale * sc, p.scale * sc);

    const w = 34;
    const h = 42;
    const fold = 9;

    // Document card silhouette with folded top-right dog-ear
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 5, -h / 2);
    ctx.lineTo(w / 2 - fold, -h / 2);
    ctx.lineTo(w / 2, -h / 2 + fold);
    ctx.lineTo(w / 2, h / 2 - 5);
    ctx.quadraticCurveTo(w / 2, h / 2, w / 2 - 5, h / 2);
    ctx.lineTo(-w / 2 + 5, h / 2);
    ctx.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - 5);
    ctx.lineTo(-w / 2, -h / 2 + 5);
    ctx.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + 5, -h / 2);
    ctx.closePath();

    const cardPaletteMap = {
      "docx-to-pdf": { body: "#1D4ED8", fold: "#93C5FD", label: "DOCX" },
      "pptx-to-pdf": { body: "#EA580C", fold: "#FED7AA", label: "PPTX" },
      "compress-pdf": { body: "#059669", fold: "#A7F3D0", label: "PDF" },
      "merge-pdf": { body: "#D97706", fold: "#FDE68A", label: "PDF" },
      "pdf-to-img": { body: "#4F46E5", fold: "#C7D2FE", label: "PDF" },
      "img-to-pdf": { body: "#0891B2", fold: "#A5F3FC", label: "IMG" },
    };
    const cardPalette = cardPaletteMap[currentMode] || {
      body: THEME.CORAL,
      fold: "#fee2e2",
      label: "PDF",
    };
    const cardBodyColor = cardPalette.body;
    const cardFoldColor = cardPalette.fold;
    const cardLabelText = cardPalette.label;

    ctx.fillStyle = cardBodyColor;
    ctx.fill();

    ctx.lineWidth = 1;
    ctx.strokeStyle = cardBodyColor;
    ctx.stroke();

    // Dog-ear fold corner
    ctx.beginPath();
    ctx.moveTo(w / 2 - fold, -h / 2);
    ctx.lineTo(w / 2 - fold, -h / 2 + fold);
    ctx.lineTo(w / 2, -h / 2 + fold);
    ctx.closePath();
    ctx.fillStyle = cardFoldColor;
    ctx.fill();

    // Crisp badge text
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 ${cardLabelText.length > 3 ? 9.5 : 11.5}px "Space Grotesk", "Inter", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(cardLabelText, 0, 2);

    // Subtle document rule lines beneath label
    ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
    ctx.fillRect(-10, 10, 20, 2);
    ctx.fillRect(-10, 14, 14, 2);

    ctx.restore();

    // High-altitude off-screen indicator when PDF arcs above top of screen
    if (state.gameState === GAME_STATES.FLYING && p.y < HITBOX.HEADER_HEIGHT + 8) {
      const indX = clamp(p.x, 30, state.width - 30);
      const indY = HITBOX.HEADER_HEIGHT + 18;
      ctx.save();
      ctx.fillStyle = THEME.CORAL;
      ctx.beginPath();
      ctx.moveTo(indX, indY - 10);
      ctx.lineTo(indX - 7, indY);
      ctx.lineTo(indX + 7, indY);
      ctx.closePath();
      ctx.fill();
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillText("PDF", indX, indY + 12);
      ctx.restore();
    }
  }

  /**
   * Draws the Right Target Box as a reinforced wooden delivery crate matching
   * the Angry Birds wood & stone blocks, with a pinned off-white parchment
   * plaque ("Get Word Documents" + ".DOCX" stamp badge).
   */
  function drawTargetBox(nowSec) {
    const box = state.targetBox;
    const cx = box.x + box.width / 2;
    const isConverting = state.gameState === GAME_STATES.CONVERTING;
    const isConverted = state.gameState === GAME_STATES.CONVERTED;

    ctx.save();
    ctx.shadowBlur = 0;

    // Intermediate Merge PDF crate shake reaction on each hit
    if (state.crateReaction && state.crateReaction.shakeTimer > 0) {
      const shakeFade = clamp(state.crateReaction.shakeTimer / 0.48, 0, 1);
      const sx = Math.sin(nowSec * 62) * 5.5 * shakeFade;
      const sy = Math.cos(nowSec * 48) * 3.0 * shakeFade;
      ctx.translate(sx, sy);
    }

    // 1. Crate Body: Warm oak/amber wood fill (#D97706)
    drawRoundedRect(box.x, box.y, box.width, box.height, 6);
    ctx.fillStyle = "#D97706";
    ctx.fill();

    // Horizontal wood plank seams & subtle grain lines
    const plankCount = 4;
    const plankH = box.height / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const py = box.y + i * plankH;
      if (i % 2 === 1) {
        ctx.fillStyle = "rgba(180, 83, 9, 0.28)";
        ctx.fillRect(box.x + 3, py, box.width - 6, plankH);
      }
      if (i > 0) {
        ctx.strokeStyle = "#78350F";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(box.x + 2, py);
        ctx.lineTo(box.x + box.width - 2, py);
        ctx.stroke();
      }
      // Subtle wood-grain lines
      ctx.strokeStyle = "rgba(120, 53, 15, 0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(box.x + 10, py + plankH * 0.45);
      ctx.lineTo(box.x + box.width - 12, py + plankH * 0.45);
      ctx.stroke();
    }

    // Thick dark-brown wooden frame (#78350F, 3px border)
    drawRoundedRect(box.x, box.y, box.width, box.height, 6);
    ctx.lineWidth = 3;
    ctx.strokeStyle = isConverting || isConverted ? "#1D4ED8" : "#78350F";
    ctx.stroke();

    // Inner recessed wood frame bevel
    ctx.strokeStyle = "#92400E";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(box.x + 4, box.y + 4, box.width - 8, box.height - 8);

    // Corner metal/wood reinforcement brackets + rivets
    const bSize = 15;
    const corners = [
      { x: box.x + 2, y: box.y + 2, dx: 1, dy: 1 },
      { x: box.x + box.width - 2, y: box.y + 2, dx: -1, dy: 1 },
      { x: box.x + 2, y: box.y + box.height - 2, dx: 1, dy: -1 },
      { x: box.x + box.width - 2, y: box.y + box.height - 2, dx: -1, dy: -1 },
    ];
    for (const c of corners) {
      ctx.fillStyle = "#475569";
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(c.x + c.dx * bSize, c.y);
      ctx.lineTo(c.x, c.y + c.dy * bSize);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = "#1E293B";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = "#CBD5E1";
      ctx.beginPath();
      ctx.arc(c.x + c.dx * 4.5, c.y + c.dy * 4.5, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Inner White Target Card bounds strictly framed inside the 4 wooden borders
    const padX = box.width < 140 ? 11 : 15;
    const padY = box.height < 110 ? 9 : 10;
    const innerX = box.x + padX;
    const innerY = box.y + padY;
    const innerW = box.width - padX * 2;
    const innerH = box.height - padY * 2;
    const innerCenterX = innerX + innerW / 2;

    drawRoundedRect(innerX, innerY, innerW, innerH, 6);
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Small pin/tack dots in the 4 corners of the inner card
    ctx.fillStyle = "#64748B";
    [
      [innerX + 6, innerY + 6],
      [innerX + innerW - 6, innerY + 6],
      [innerX + 6, innerY + innerH - 6],
      [innerX + innerW - 6, innerY + innerH - 6],
    ].forEach(([px, py]) => {
      ctx.beginPath();
      ctx.arc(px, py, 1.5, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const isWordToPdf = currentMode === "docx-to-pdf";
    const isPdfToPpt = currentMode === "pdf-to-pptx";
    const isPptToPdf = currentMode === "pptx-to-pdf";
    const isCompressPdf = currentMode === "compress-pdf";
    const isMergePdf = currentMode === "merge-pdf";
    const isPdfToImg = currentMode === "pdf-to-img";
    const isImgToPdf = currentMode === "img-to-pdf";

    const targetMeta = isWordToPdf || isPptToPdf || isImgToPdf
      ? { heading: "PDF File", accent: "#DC2626" }
      : isPdfToPpt
        ? { heading: "PowerPoint", accent: "#EA580C" }
        : isCompressPdf
          ? { heading: "Compressed", accent: "#059669" }
          : isMergePdf
            ? { heading: "Merged PDF", accent: "#D97706" }
            : isPdfToImg
              ? { heading: "PNG Images", accent: "#4F46E5" }
              : { heading: "Word Doc", accent: "#1D4ED8" };
    const targetHeading = targetMeta.heading;
    const targetAccent = targetMeta.accent;

    if (isConverting) {
      ctx.font = `700 ${box.width < 140 ? 12 : 14}px "Inter", sans-serif`;
      ctx.fillStyle = "#0F172A";
      ctx.fillText(targetHeading, innerCenterX, innerY + 18, innerW - 14);

      const pillText = state.conversionStatusText || "Converting...";
      ctx.font = `600 ${box.width < 140 ? 10 : 11}px "Inter", sans-serif`;
      const pillW = Math.min(innerW - 10, Math.max(84, ctx.measureText(pillText).width + 18));
      const pillH = 22;
      const pillX = innerCenterX - pillW / 2;
      const pillY = innerY + innerH * 0.49 - pillH / 2;
      drawRoundedRect(pillX, pillY, pillW, pillH, 999);
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fill();
      ctx.fillStyle = "#F8FAFC";
      ctx.fillText(pillText, innerCenterX, pillY + pillH / 2 + 0.5, pillW - 12);

      const barW = innerW - 24;
      const barH = 9;
      const barX = innerX + 12;
      const barY = innerY + innerH - 22;

      drawRoundedRect(barX, barY, barW, barH, 999);
      ctx.fillStyle = "#E2E8F0";
      ctx.fill();

      const fillW = Math.max(8, barW * clamp(state.conversionProgress, 0, 1));
      drawRoundedRect(barX, barY, fillW, barH, 999);
      ctx.fillStyle = targetAccent;
      ctx.fill();

      ctx.fillStyle = "#475569";
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillText(`${Math.round(state.conversionProgress * 100)}%`, innerCenterX, innerY + innerH - 7);
    } else if (isConverted) {
      const compactConv = box.width < 140;
      ctx.font = compactConv ? '700 12.5px "Inter", sans-serif' : '700 15px "Inter", sans-serif';
      ctx.fillStyle = targetAccent;
      ctx.fillText(isMergePdf ? "Merged!" : "Converted!", innerCenterX, innerY + (compactConv ? 15 : 20), innerW - 10);
    } else {
      const compact = box.width < 140;
      const headingY = innerY + (compact ? 18 : 22);
      ctx.fillStyle = "#0F172A";
      ctx.font = compact ? '700 13.5px "Inter", sans-serif' : '700 17px "Inter", sans-serif';
      ctx.fillText(targetHeading, innerCenterX, headingY, innerW - 14);

      const hasBottomBadge = isMergePdf || (isImgToPdf && state.imageQueue.length > 0);
      const topSpacer = compact ? 28 : 34;
      const bottomSpacer = hasBottomBadge ? 24 : compact ? 6 : 8;
      const availH = Math.max(24, innerH - topSpacer - bottomSpacer);
      const availW = Math.max(28, innerW - 20);
      const maxBox = compact ? 44 : hasBottomBadge ? 52 : 62;
      const logoCenterX = innerCenterX;
      const logoCenterY = hasBottomBadge
        ? innerY + topSpacer + availH / 2
        : innerY + (compact ? 28 : 34) + (innerH - (compact ? 32 : 38)) / 2;

      if (isMergePdf) {
        // Amber (#D97706) stacked-pages vector icon
        const pageH = Math.min(maxBox * 0.74, availH - 4);
        const pageW = pageH * 0.78;
        const baseX = logoCenterX - pageW / 2;
        const baseY = logoCenterY - pageH / 2;
        const stackPop = state.crateReaction && state.crateReaction.stackTimer > 0
          ? Math.sin((state.crateReaction.stackTimer / 0.72) * Math.PI) * 5
          : 0;

        // Back page
        drawRoundedRect(baseX - 5, baseY - 4 - stackPop * 0.6, pageW, pageH, 4);
        ctx.fillStyle = "#FDE68A";
        ctx.fill();
        ctx.strokeStyle = "#B45309";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Middle page
        drawRoundedRect(baseX, baseY - 1 - stackPop * 0.3, pageW, pageH, 4);
        ctx.fillStyle = "#F59E0B";
        ctx.fill();
        ctx.strokeStyle = "#B45309";
        ctx.stroke();

        // Front page
        drawRoundedRect(baseX + 5, baseY + 3, pageW, pageH, 4);
        ctx.fillStyle = "#D97706";
        ctx.fill();
        ctx.strokeStyle = "#92400E";
        ctx.stroke();

        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(baseX + 10, baseY + pageH * 0.38, pageW - 10, 2.2);
        ctx.fillRect(baseX + 10, baseY + pageH * 0.56, pageW - 14, 2.2);
      } else if (isPdfToImg) {
        // Indigo (#4F46E5) crisp picture-frame vector icon
        const frameH = Math.min(maxBox * 0.76, availH - 2);
        const frameW = frameH * 1.18;
        const fx = logoCenterX - frameW / 2;
        const fy = logoCenterY - frameH / 2;

        drawRoundedRect(fx, fy, frameW, frameH, 6);
        ctx.fillStyle = "#4F46E5";
        ctx.fill();
        ctx.strokeStyle = "#312E81";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Inner canvas matte
        drawRoundedRect(fx + 4, fy + 4, frameW - 8, frameH - 8, 3);
        ctx.fillStyle = "#E0E7FF";
        ctx.fill();

        // Mountain silhouette inside frame
        ctx.fillStyle = "#6366F1";
        ctx.beginPath();
        ctx.moveTo(fx + 5, fy + frameH - 5);
        ctx.lineTo(fx + frameW * 0.34, fy + frameH * 0.42);
        ctx.lineTo(fx + frameW * 0.58, fy + frameH * 0.72);
        ctx.lineTo(fx + frameW * 0.76, fy + frameH * 0.50);
        ctx.lineTo(fx + frameW - 5, fy + frameH - 5);
        ctx.closePath();
        ctx.fill();

        // Sun dot
        ctx.fillStyle = "#F59E0B";
        ctx.beginPath();
        ctx.arc(fx + frameW * 0.74, fy + frameH * 0.28, 3.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const crateLogo = isCompressPdf
          ? compressLogoImg
          : isPdfToPpt
            ? pptLogoImg
            : isWordToPdf || isPptToPdf || isImgToPdf
              ? pdfLogoImg
              : wordLogoImg;

        if (crateLogo.complete && crateLogo.naturalWidth > 0) {
          const scale = Math.min(
            maxBox / crateLogo.naturalWidth,
            maxBox / crateLogo.naturalHeight,
            availW / crateLogo.naturalWidth,
            availH / crateLogo.naturalHeight
          );
          const drawW = crateLogo.naturalWidth * scale;
          const drawH = crateLogo.naturalHeight * scale;
          const iconX = logoCenterX - drawW / 2;
          const iconY = logoCenterY - drawH / 2;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(crateLogo, iconX, iconY, drawW, drawH);
        } else {
          const docH = Math.min(maxBox * 0.65, availH);
          const docW = docH * 0.82;
          const docX = logoCenterX - docW / 2;
          const docY = logoCenterY - docH / 2;
          drawRoundedRect(docX, docY, docW, docH, 4);
          ctx.fillStyle = targetAccent;
          ctx.fill();
        }
      }

      // Live progress / queue count badge inside crate card
      if (isMergePdf) {
        const totalQueue = state.birdQueue.length;
        const mergeBadge = `${state.mergedCount} / ${totalQueue} Merged`;
        ctx.font = '700 10px "JetBrains Mono", monospace';
        const bw = Math.min(innerW - 12, Math.max(76, ctx.measureText(mergeBadge).width + 14));
        const bh = 16;
        const bxBadge = logoCenterX - bw / 2;
        const byBadge = innerY + innerH - bh - 4;
        drawRoundedRect(bxBadge, byBadge, bw, bh, 999);
        ctx.fillStyle = totalQueue > 0 && state.mergedCount > 0 ? "#D97706" : "#0F172A";
        ctx.fill();
        ctx.fillStyle = "#FFFFFF";
        ctx.fillText(mergeBadge, logoCenterX, byBadge + bh / 2 + 0.5, bw - 8);
      } else if (isImgToPdf && state.imageQueue.length > 0) {
        const imgCount = state.imageQueue.length;
        const imgBadge = `${imgCount} ${imgCount === 1 ? "Image" : "Images"}`;
        ctx.font = '700 10px "JetBrains Mono", monospace';
        const bw = Math.min(innerW - 12, Math.max(66, ctx.measureText(imgBadge).width + 14));
        const bh = 16;
        const bxBadge = logoCenterX - bw / 2;
        const byBadge = innerY + innerH - bh - 4;
        drawRoundedRect(bxBadge, byBadge, bw, bh, 999);
        ctx.fillStyle = "#0891B2";
        ctx.fill();
        ctx.fillStyle = "#FFFFFF";
        ctx.fillText(imgBadge, logoCenterX, byBadge + bh / 2 + 0.5, bw - 8);
      }
    }

    ctx.restore();
  }

  /**
   * Draws all multi-material Angry Birds fortress blocks (wood, ice, stone)
   * and cute green DOCX piggies inside the fortress bays.
   */
  function drawFortress(nowSec) {
    ctx.save();
    ctx.shadowBlur = 0;

    for (const blk of state.fortressBlocks) {
      if (blk.destroyed) continue;

      ctx.save();
      const cx = blk.x + blk.w / 2;
      const cy = blk.y + blk.h / 2;
      ctx.translate(cx, cy);
      ctx.rotate(blk.rotation);
      const x = -blk.w / 2;
      const y = -blk.h / 2;
      const w = blk.w;
      const h = blk.h;

      if (blk.shape === "triangle") {
        // Stone roof triangle with bevel highlight & crack detail
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(x, y + h);
        ctx.closePath();
        ctx.fillStyle = "#64748B";
        ctx.fill();

        // Right-side shadow facet
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(0, y + h);
        ctx.closePath();
        ctx.fillStyle = "#475569";
        ctx.fill();

        ctx.strokeStyle = "#1E293B";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(x, y + h);
        ctx.closePath();
        ctx.stroke();

        // Stone crack line
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(-w * 0.1, y + h * 0.55);
        ctx.lineTo(w * 0.05, y + h * 0.72);
        ctx.lineTo(-w * 0.02, y + h * 0.88);
        ctx.stroke();
      } else if (blk.material === "ice") {
        // Translucent light-blue ice / glass pillar (0.55 alpha) with white streaks
        drawRoundedRect(x, y, w, h, 3);
        ctx.fillStyle = "rgba(56, 189, 248, 0.55)";
        ctx.fill();
        ctx.strokeStyle = "#0284C7";
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Inner frost highlight & diagonal white reflection streaks
        ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x + 3, y + Math.min(h * 0.45, 16));
        ctx.lineTo(x + Math.min(w - 3, 14), y + 3);
        if (h > 28) {
          ctx.moveTo(x + 3, y + h - 6);
          ctx.lineTo(x + Math.min(w - 3, 14), y + h - 18);
        }
        ctx.stroke();
      } else if (blk.material === "stone") {
        // Matte slate-gray stone block (#64748B / #475569) with bevel & cracks
        drawRoundedRect(x, y, w, h, 3);
        ctx.fillStyle = "#64748B";
        ctx.fill();

        // Bottom/right stone bevel shadow
        ctx.fillStyle = "#475569";
        ctx.fillRect(x + 2, y + h - 5, w - 4, 4);

        // Top highlight edge
        ctx.fillStyle = "#94A3B8";
        ctx.fillRect(x + 2, y + 1, w - 4, 2.5);

        ctx.strokeStyle = "#1E293B";
        ctx.lineWidth = 1.5;
        drawRoundedRect(x, y, w, h, 3);
        ctx.stroke();

        // Stone crack detail
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x + w * 0.25, y + 3);
        ctx.lineTo(x + w * 0.42, y + h * 0.45);
        ctx.lineTo(x + w * 0.32, y + h * 0.72);
        ctx.stroke();
      } else {
        // Warm golden-amber wood plank / block (#D97706 / #B45309) with grain
        drawRoundedRect(x, y, w, h, 3);
        ctx.fillStyle = "#D97706";
        ctx.fill();

        ctx.fillStyle = "#B45309";
        if (w >= h) {
          ctx.fillRect(x + 1, y + h * 0.55, w - 2, h * 0.42);
        } else {
          ctx.fillRect(x + w * 0.55, y + 1, w * 0.42, h - 2);
        }

        ctx.strokeStyle = "#78350F";
        ctx.lineWidth = 1.4;
        drawRoundedRect(x, y, w, h, 3);
        ctx.stroke();

        // Wood-grain lines
        ctx.strokeStyle = "rgba(120, 53, 15, 0.55)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (w >= h) {
          ctx.moveTo(x + 4, y + h * 0.35);
          ctx.lineTo(x + w - 4, y + h * 0.35);
          ctx.moveTo(x + 8, y + h * 0.68);
          ctx.lineTo(x + w - 6, y + h * 0.68);
        } else {
          ctx.moveTo(x + w * 0.35, y + 4);
          ctx.lineTo(x + w * 0.35, y + h - 4);
          ctx.moveTo(x + w * 0.68, y + 8);
          ctx.lineTo(x + w * 0.68, y + h - 6);
        }
        ctx.stroke();
      }

      ctx.restore();
    }

    // Draw cute green target piggies inside open bays
    for (const pig of state.fortressPigs) {
      if (pig.popped) continue;
      const bob = Math.sin(nowSec * 3.2 + pig.x) * 1.4;
      const px = pig.x;
      const py = pig.y + bob;
      const r = pig.r;

      // Ears
      ctx.fillStyle = "#65A30D";
      ctx.beginPath();
      ctx.arc(px - r * 0.65, py - r * 0.72, r * 0.28, 0, Math.PI * 2);
      ctx.arc(px + r * 0.65, py - r * 0.72, r * 0.28, 0, Math.PI * 2);
      ctx.fill();

      // Round green pig body
      ctx.fillStyle = "#84CC16";
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#3F6212";
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Eyes
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(px - r * 0.42, py - r * 0.14, r * 0.24, 0, Math.PI * 2);
      ctx.arc(px + r * 0.42, py - r * 0.14, r * 0.24, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#09090B";
      ctx.beginPath();
      ctx.arc(px - r * 0.42, py - r * 0.14, r * 0.11, 0, Math.PI * 2);
      ctx.arc(px + r * 0.42, py - r * 0.14, r * 0.11, 0, Math.PI * 2);
      ctx.fill();

      // Cute snout
      ctx.fillStyle = "#BEF264";
      ctx.beginPath();
      ctx.ellipse(px, py + r * 0.12, r * 0.36, r * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#4D7C0F";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = "#365314";
      ctx.beginPath();
      ctx.arc(px - r * 0.14, py + r * 0.12, r * 0.08, 0, Math.PI * 2);
      ctx.arc(px + r * 0.14, py + r * 0.12, r * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * Draws two depth layers of gently swaying curved grass blades and small
   * 5-petal light-blue flowers anchored along the bottom edge of the canvas.
   */
  function drawForegroundGrass(nowMs) {
    if (!state.grassBlades.length) return;

    const baseY = state.height + 16;
    ctx.save();
    ctx.shadowBlur = 0;

    for (let layer = 0; layer <= 1; layer++) {
      for (const blade of state.grassBlades) {
        if (blade.layer !== layer) continue;

        const sway =
          Math.sin(nowMs * 0.0018 + blade.x * 0.015) * blade.swayAmplitude;
        const halfW = blade.width * 0.5;
        const tipX = blade.x + blade.lean + sway;
        const tipY = baseY - blade.height;
        const ctrlX = blade.x + blade.lean * 0.45 + sway * 0.38;
        const ctrlY = baseY - blade.height * 0.55;

        ctx.fillStyle = state.isNightSky
          ? (blade.layer === 0 ? "#14532D" : "#166534")
          : blade.color;
        ctx.beginPath();
        ctx.moveTo(blade.x - halfW, baseY);
        ctx.quadraticCurveTo(ctrlX - halfW * 0.35, ctrlY, tipX, tipY);
        ctx.quadraticCurveTo(ctrlX + halfW * 0.35, ctrlY, blade.x + halfW, baseY);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Small 5-petal light-blue flowers (#BAE6FD petals, #FDE047 yellow centers)
    for (const fl of state.grassFlowers) {
      const sway = Math.sin(nowMs * 0.0018 + fl.x * 0.015) * fl.swayAmplitude;
      const tipX = fl.x + fl.lean + sway;
      const tipY = baseY - fl.height;
      const ctrlX = fl.x + fl.lean * 0.45 + sway * 0.38;
      const ctrlY = baseY - fl.height * 0.55;

      // Swaying stem
      ctx.strokeStyle = "#689F38";
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(fl.x, baseY);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
      ctx.stroke();

      // 5 light-blue petals
      const pr = fl.petalRadius;
      ctx.fillStyle = "#BAE6FD";
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2 + sway * 0.025;
        const px = tipX + Math.cos(angle) * pr * 0.95;
        const py = tipY + Math.sin(angle) * pr * 0.95;
        ctx.beginPath();
        ctx.arc(px, py, pr * 0.68, 0, Math.PI * 2);
        ctx.fill();
      }

      // Sunny yellow center
      ctx.fillStyle = "#FDE047";
      ctx.beginPath();
      ctx.arc(tipX, tipY, pr * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawParticlesAndEffects() {
    ctx.save();

    // Expanding shockwaves
    for (const sw of state.shockwaves) {
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = Math.max(0, sw.alpha);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Celebratory / trail / miss particles
    for (const pt of state.particles) {
      const alpha = 1 - pt.life / pt.maxLife;
      if (alpha <= 0) continue;

      ctx.save();
      ctx.globalAlpha = pt.isDust ? alpha * 0.58 : alpha;
      ctx.fillStyle = pt.color;
      ctx.translate(pt.x, pt.y);
      if (pt.isPlank) {
        ctx.rotate(pt.rotation);
        const pw = pt.plankW || pt.size;
        const ph = pt.plankH || Math.max(4, pt.size * 0.35);
        ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
        ctx.strokeStyle = "#451A03";
        ctx.lineWidth = 1;
        ctx.strokeRect(-pw / 2, -ph / 2, pw, ph);
        ctx.fillStyle = "rgba(254, 243, 199, 0.32)";
        ctx.fillRect(-pw / 2 + 2, -ph / 2 + 1, pw - 4, 1.3);
      } else if (pt.isShard) {
        ctx.rotate(pt.rotation);
        ctx.beginPath();
        ctx.moveTo(0, -pt.size * 0.65);
        ctx.lineTo(pt.size * 0.55, pt.size * 0.5);
        ctx.lineTo(-pt.size * 0.55, pt.size * 0.35);
        ctx.closePath();
        ctx.fill();
      } else if (pt.isSquare) {
        ctx.rotate(pt.rotation);
        ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, pt.size / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    drawScorePopups();
    ctx.restore();
  }

  function drawScorePopups() {
    for (const pop of state.scorePopups) {
      const t = pop.life / Math.max(0.01, pop.maxLife);
      const alpha = t < 0.12 ? t / 0.12 : t > 0.7 ? (1 - t) / 0.3 : 1;
      const scale = t < 0.16 ? 0.65 + (t / 0.16) * 0.48 : 1.0;

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(pop.x, pop.y);
      ctx.scale(scale, scale);
      ctx.font = '800 18px "Space Grotesk", "Inter", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#0F172A";
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color || "#FBBF24";
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
  }

  function drawFloatingNotice() {
    const notice = state.floatingNotice;
    if (!notice) return;

    const progress = notice.timer / Math.max(0.01, notice.duration);
    const alpha =
      progress < 0.15
        ? progress / 0.15
        : progress > 0.8
          ? (1 - progress) / 0.2
          : 1;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);

    const cx = state.width * 0.5;
    const cy = Math.max(HITBOX.HEADER_HEIGHT + 75, state.height * 0.28) - progress * 14;

    ctx.font = '700 18px "Space Grotesk", "Inter", sans-serif';
    const mainW = ctx.measureText(notice.text).width;
    const boxW = Math.max(250, mainW + 48);
    const boxH = notice.subtext ? 58 : 42;

    drawRoundedRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH, 10);
    ctx.fillStyle = THEME.SURFACE;
    ctx.fill();
    ctx.strokeStyle = notice.color;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fecaca";
    ctx.fillText(notice.text, cx, cy - (notice.subtext ? 9 : 0));

    if (notice.subtext) {
      ctx.font = '500 12px "Inter", sans-serif';
      ctx.fillStyle = THEME.TEXT_MUTED;
      ctx.fillText(notice.subtext, cx, cy + 13);
    }

    ctx.restore();
  }

  /* ============================================================================
   * 11. MAIN ANIMATION LOOP
   * ============================================================================ */

  function updateSkyDetails(dt) {
    const w = state.width;
    const isNarrow = w < 768;
    const cloudScaleFactor = isNarrow ? 0.78 : 1;

    for (const cloud of state.skyClouds) {
      cloud.x += cloud.speedPerFrame * dt * 60;
      const halfW = cloud.halfWidth * cloudScaleFactor;
      if (cloud.x - halfW > w + 12) {
        cloud.x = -halfW - 18;
      }
    }

    const flock = state.skyFlock;
    if (flock.active) {
      flock.x += flock.speed * dt;
      if (flock.x > w + 70) {
        flock.active = false;
        flock.cooldown = 4.5 + Math.random() * 4.5;
      }
    } else {
      flock.cooldown -= dt;
      if (flock.cooldown <= 0) {
        flock.active = true;
        flock.x = -55;
        flock.yRatio = 0.12 + Math.random() * 0.16;
      }
    }
  }

  function update(dt) {
    updateSkyDetails(dt);
    // Dynamic bird mood timer & crate reaction decay
    if (state.crateReaction) {
      if (state.crateReaction.shakeTimer > 0) {
        state.crateReaction.shakeTimer = Math.max(0, state.crateReaction.shakeTimer - dt);
      }
      if (state.crateReaction.stackTimer > 0) {
        state.crateReaction.stackTimer = Math.max(0, state.crateReaction.stackTimer - dt);
      }
    }
    if (state.birdReaction.mood !== "IDLE") {
      state.birdReaction.timer += dt;
      if (
        state.birdReaction.mood === "CELEBRATING" &&
        ((state.gameState === GAME_STATES.CONVERTED && state.birdReaction.timer > 2.6) ||
          (state.gameState === GAME_STATES.READY && state.birdReaction.timer > 0.9))
      ) {
        state.birdReaction = { mood: "IDLE", timer: 0 };
      }
    }

    // Character idle blink cycle
    state.blinkTimer += dt;
    if (!state.isBlinking && state.blinkTimer > 3.4) {
      state.isBlinking = true;
      state.blinkTimer = 0;
    } else if (state.isBlinking && state.blinkTimer > 0.13) {
      state.isBlinking = false;
      state.blinkTimer = 0;
    }

    // Damped spring snapback for elastic slingshot bands after release
    if (state.bandSnap.active) {
      const stiffness = 260;
      const damping = 14;
      const ax = -stiffness * state.bandSnap.offsetX - damping * state.bandSnap.vx;
      const ay = -stiffness * state.bandSnap.offsetY - damping * state.bandSnap.vy;
      state.bandSnap.vx += ax * dt;
      state.bandSnap.vy += ay * dt;
      state.bandSnap.offsetX += state.bandSnap.vx * dt;
      state.bandSnap.offsetY += state.bandSnap.vy * dt;

      if (
        Math.hypot(state.bandSnap.offsetX, state.bandSnap.offsetY) < 0.6 &&
        Math.hypot(state.bandSnap.vx, state.bandSnap.vy) < 6
      ) {
        state.bandSnap.active = false;
        state.bandSnap.offsetX = 0;
        state.bandSnap.offsetY = 0;
      }
    }

    // Fixed-timestep projectile simulation
    if (state.gameState === GAME_STATES.FLYING) {
      state.physicsAccumulator += dt;
      let hitOrMiss = false;
      while (state.physicsAccumulator >= PHYSICS.FIXED_TIMESTEP) {
        hitOrMiss = stepProjectilePhysics(PHYSICS.FIXED_TIMESTEP);
        state.physicsAccumulator -= PHYSICS.FIXED_TIMESTEP;
        if (hitOrMiss) break;
      }

      if (!hitOrMiss && state.gameState === GAME_STATES.FLYING) {
        const p = state.projectile;
        const last = p.trail[p.trail.length - 1];
        if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= 8) {
          p.trail.push({ x: p.x, y: p.y });
          if (p.trail.length > PHYSICS.TRAIL_MAX_POINTS) {
            p.trail.shift();
          }
          if (Math.random() < 0.65) {
            spawnTrailParticle(p.x, p.y);
          }
        }
      }
    }

    // Falling / collapsing fortress blocks
    for (const blk of state.fortressBlocks) {
      if (!blk.falling || blk.destroyed) continue;
      blk.fallTime += dt;
      blk.vy += PHYSICS.GRAVITY * 0.85 * dt;
      blk.x += blk.vx * dt;
      blk.y += blk.vy * dt;
      blk.rotation += blk.rotSpeed * dt;

      if (blk.y + blk.h >= state.height - 16 || blk.fallTime > 0.62) {
        blk.destroyed = true;
        blk.falling = false;
        spawnBlockDebris(blk, blk.vx * 0.4, blk.vy * 0.25);
      }
    }

    // Particles & expanding dust
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        state.particles.splice(i, 1);
        continue;
      }
      if (pt.growRate) {
        pt.size += pt.growRate * dt;
      }
      pt.vy += pt.gravity * dt;
      pt.vx *= Math.pow(pt.drag, dt * 60);
      pt.vy *= Math.pow(pt.drag, dt * 60);
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.rotation += pt.rotSpeed * dt;
    }

    // Floating score popups
    for (let i = state.scorePopups.length - 1; i >= 0; i--) {
      const pop = state.scorePopups[i];
      pop.life += dt;
      if (pop.life >= pop.maxLife) {
        state.scorePopups.splice(i, 1);
        continue;
      }
      pop.y += pop.vy * dt;
      pop.vy *= Math.pow(0.95, dt * 60);
    }

    // Camera screen shake decay
    if (state.cameraShake && state.cameraShake.timer > 0) {
      state.cameraShake.timer = Math.max(0, state.cameraShake.timer - dt);
    }

    // Shockwaves
    for (let i = state.shockwaves.length - 1; i >= 0; i--) {
      const sw = state.shockwaves[i];
      sw.radius += 340 * dt;
      sw.alpha -= 1.65 * dt;
      if (sw.alpha <= 0 || sw.radius >= sw.maxRadius) {
        state.shockwaves.splice(i, 1);
      }
    }

    // Floating miss notice
    if (state.floatingNotice) {
      state.floatingNotice.timer += dt;
      if (state.floatingNotice.timer >= state.floatingNotice.duration) {
        state.floatingNotice = null;
      }
    }
  }

  function render(nowMs) {
    const nowSec = nowMs * 0.001;
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    ctx.save();
    ctx.shadowBlur = 0;

    if (state.cameraShake && state.cameraShake.timer > 0) {
      const ratio = state.cameraShake.timer / Math.max(0.01, state.cameraShake.duration);
      const amp = state.cameraShake.intensity * ratio * ratio;
      const sx = (Math.sin(nowSec * 92) + Math.cos(nowSec * 67) * 0.5) * amp;
      const sy = (Math.cos(nowSec * 84) + Math.sin(nowSec * 58) * 0.5) * amp;
      ctx.translate(sx, sy);
    }

    drawBackground(nowSec);
    drawSkyDetails(nowSec);
    drawLaunchpad(nowSec);
    drawFortress(nowSec);
    drawTargetBox(nowSec);
    drawTrajectoryArc();
    drawCharacterAndSlingshotBack(nowSec);
    drawPdfProjectile(nowSec);
    drawSlingshotFront();
    drawForegroundGrass(nowMs);
    drawParticlesAndEffects();
    drawFloatingNotice();

    ctx.restore();
  }

  function loop(nowMs) {
    const dt = Math.min((nowMs - state.lastFrameTime) / 1000, PHYSICS.MAX_FRAME_DT);
    state.lastFrameTime = nowMs;

    update(dt);
    render(nowMs);
    requestAnimationFrame(loop);
  }

  /* ============================================================================
   * 12. INITIALIZATION
   * ============================================================================ */

  function handleImmediateResize() {
    resizeCanvas();
    render(performance.now());
  }

  syncScoreHudUI(false);
  showDefaultHint();
  initAmbientStars();
  pickRandomFortressPreset();
  resizeCanvas();
  initSkyDetails();
  window.addEventListener("resize", handleImmediateResize);
  window.addEventListener("orientationchange", handleImmediateResize);
  requestAnimationFrame(loop);
})();
