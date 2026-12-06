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
    MIN_PULL_DISTANCE: 16,         // Minimum pullback needed to launch; releases below this cancel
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
    MISS_RELOAD_DELAY_MS: 1200,    // Time before missed PDF reloads into launcher hand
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
  const toastMessage = document.getElementById("toastMessage");
  const missToast = document.getElementById("missToast");
  const srStatus = document.getElementById("srStatus");

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
  }

  // Sunny sky and grassy landscape background image
  const bgImg = new Image();
  bgImg.src = "84cf01438a4a.jpg";

  /* ============================================================================
   * 3. SUBTLE WEB AUDIO SYNTHESIZER
   * ============================================================================ */

  const SoundFX = (() => {
    let audioCtx = null;

    function ensureContext() {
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

    function playLaunch(powerRatio = 0.6) {
      const ac = ensureContext();
      if (!ac) return;
      const now = ac.currentTime;

      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "triangle";
      const startFreq = 160 + powerRatio * 120;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.14);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.075, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.17);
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

    return {
      unlock: ensureContext,
      playLaunch,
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

    // File & conversion payload
    loadedPdf: null, // { name, bytes, numPages }
    convertedResult: null, // { blob, url, filename, pageCount, paragraphCount }
    conversionProgress: 0,
    conversionStatusText: "Converting...",
    conversionStartTime: 0,
    conversionError: null,
    hasDraggedOnce: false,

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
    lastFrameTime: performance.now(),
    physicsAccumulator: 0,
    blinkTimer: 0,
    isBlinking: false,
    stars: [],
  };

  /* ============================================================================
   * 5. HELPER UTILITIES & RESPONSIVE LAYOUT
   * ============================================================================ */

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function announce(message) {
    srStatus.textContent = message;
  }

  function showToast(message, type = "error", durationMs = 3600) {
    toastMessage.textContent = message;
    toastMessage.classList.remove("hidden", "info");
    if (type === "info") {
      toastMessage.classList.add("info");
    }
    if (state.toastTimeoutId) clearTimeout(state.toastTimeoutId);
    state.toastTimeoutId = setTimeout(() => {
      toastMessage.classList.add("hidden");
    }, durationMs);
  }

  /**
   * Scales maximum pullback radius proportionally on smaller mobile screens
   * so a short thumb drag still feels responsive and comfortable.
   */
  function getEffectiveMaxPull() {
    return clamp(
      PHYSICS.MAX_PULL_DISTANCE * (state.width / PHYSICS.REFERENCE_WIDTH),
      72,
      PHYSICS.MAX_PULL_DISTANCE
    );
  }

  /**
   * Scales launch velocity multiplier with canvas width and effective max pull
   * so targets on mobile, tablet, and desktop are all comfortably reachable.
   */
  function getEffectivePowerMultiplier() {
    const maxPull = getEffectiveMaxPull();
    const targetMaxSpeed = Math.sqrt(1.55 * state.width * PHYSICS.GRAVITY);
    return targetMaxSpeed / maxPull;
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
          // Ice beams protecting the base in front of the box
          { x: bx - 32 * s, y: by + bh - 82 * s, w: 15 * s, h: 82 * s, material: "ice", shape: "rect" },
          { x: bx - 54 * s, y: by + bh - 62 * s, w: 15 * s, h: 62 * s, material: "ice", shape: "rect" },
          { x: bx - 58 * s, y: by + bh - 76 * s, w: 46 * s, h: 14 * s, material: "ice", shape: "rect" },
          // Lower wooden pillars flanking the target box
          { x: bx - 14 * s, y: by - 14 * s, w: 16 * s, h: bh + 14 * s, material: "wood", shape: "rect" },
          { x: bx + bw - 2 * s, y: by - 14 * s, w: 16 * s, h: bh + 14 * s, material: "wood", shape: "rect" },
          // Middle horizontal wooden platform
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
          // Left bay outer & center pillars + right bay outer pillar
          { x: bx - 88 * s, y: by + bh - 106 * s, w: 18 * s, h: 106 * s, material: "wood", shape: "rect" },
          { x: bx - 20 * s, y: by + bh - 106 * s, w: 18 * s, h: 106 * s, material: "wood", shape: "rect" },
          { x: bx + bw + 2 * s, y: by + bh - 106 * s, w: 18 * s, h: 106 * s, material: "wood", shape: "rect" },
          // Ice shield in front of the left arch
          { x: bx - 108 * s, y: by + bh - 64 * s, w: 14 * s, h: 64 * s, material: "ice", shape: "rect" },
          // Castle crossbeam roof spanning both bays
          { x: bx - 94 * s, y: by + bh - 122 * s, w: bw + 118 * s, h: 16 * s, material: "wood", shape: "rect" },
          { x: bx - 16 * s, y: by - 16 * s, w: bw + 32 * s, h: 14 * s, material: "wood", shape: "rect" },
          // Battlement blocks along the roof
          { x: bx - 88 * s, y: by + bh - 148 * s, w: 26 * s, h: 26 * s, material: "stone", shape: "rect" },
          { x: bx - 34 * s, y: by + bh - 148 * s, w: 26 * s, h: 26 * s, material: "wood", shape: "rect" },
          { x: bx + bw * 0.45, y: by + bh - 148 * s, w: 28 * s, h: 26 * s, material: "stone", shape: "rect" },
          { x: bx + bw - 6 * s, y: by + bh - 148 * s, w: 26 * s, h: 26 * s, material: "wood", shape: "rect" },
        ];
        const pigs = [
          { x: bx - 54 * s, y: by + bh - 14 * s, r: 14 * s },
          { x: bx + bw * 0.25, y: by - 30 * s, r: 12 * s },
        ];
        return { blocks, pigs };
      },
    },
    {
      name: "Tall Glass & Wood Spire",
      build(bx, by, bw, bh, s) {
        const blocks = [
          // Stepped wooden base platform beneath the target & spire
          { x: bx - 32 * s, y: by + bh, w: bw + 64 * s, h: 15 * s, material: "wood", shape: "rect" },
          { x: bx - 50 * s, y: by + bh + 15 * s, w: bw + 100 * s, h: 15 * s, material: "stone", shape: "rect" },
          // Twin vertical blue ice columns framing the front/center bay
          { x: bx - 22 * s, y: by + bh - 98 * s, w: 18 * s, h: 98 * s, material: "ice", shape: "rect" },
          { x: bx - 52 * s, y: by + bh - 72 * s, w: 16 * s, h: 72 * s, material: "ice", shape: "rect" },
          { x: bx + bw + 4 * s, y: by + bh - 98 * s, w: 18 * s, h: 98 * s, material: "ice", shape: "rect" },
          // Wooden lintel over lower bay
          { x: bx - 28 * s, y: by - 16 * s, w: bw + 56 * s, h: 14 * s, material: "wood", shape: "rect" },
          // Tall narrow wooden tower on top
          { x: bx + 28 * s, y: by - 88 * s, w: 16 * s, h: 72 * s, material: "wood", shape: "rect" },
          { x: bx + bw - 44 * s, y: by - 88 * s, w: 16 * s, h: 72 * s, material: "wood", shape: "rect" },
          { x: bx + 22 * s, y: by - 104 * s, w: bw - 44 * s, h: 16 * s, material: "wood", shape: "rect" },
          // Stone spire capstone
          { x: bx + bw * 0.5 - 24 * s, y: by - 144 * s, w: 48 * s, h: 40 * s, material: "stone", shape: "triangle" },
        ];
        const pigs = [
          { x: bx + bw * 0.5, y: by - 30 * s, r: 13 * s },
        ];
        return { blocks, pigs };
      },
    },
    {
      name: "Pyramid Bunker",
      build(bx, by, bw, bh, s) {
        const blocks = [
          // Row 1: Wide stone & wood base shield in front of the box
          { x: bx - 74 * s, y: by + bh - 34 * s, w: 34 * s, h: 34 * s, material: "stone", shape: "rect" },
          { x: bx - 40 * s, y: by + bh - 34 * s, w: 32 * s, h: 34 * s, material: "wood", shape: "rect" },
          { x: bx + bw + 4 * s, y: by + bh - 34 * s, w: 30 * s, h: 34 * s, material: "stone", shape: "rect" },
          // Row 2: Stepped wood & ice mid-tier
          { x: bx - 58 * s, y: by + bh - 68 * s, w: 30 * s, h: 34 * s, material: "wood", shape: "rect" },
          { x: bx - 28 * s, y: by + bh - 86 * s, w: 22 * s, h: 52 * s, material: "ice", shape: "rect" },
          // Row 3: Heavy stone bunker roof slab above box
          { x: bx - 24 * s, y: by - 22 * s, w: bw + 42 * s, h: 18 * s, material: "stone", shape: "rect" },
          { x: bx + 16 * s, y: by - 54 * s, w: 30 * s, h: 32 * s, material: "wood", shape: "rect" },
          { x: bx + bw - 46 * s, y: by - 54 * s, w: 30 * s, h: 32 * s, material: "wood", shape: "rect" },
          { x: bx + 12 * s, y: by - 68 * s, w: bw - 24 * s, h: 14 * s, material: "stone", shape: "rect" },
          // Pyramid peak stone triangle
          { x: bx + bw * 0.5 - 26 * s, y: by - 108 * s, w: 52 * s, h: 40 * s, material: "stone", shape: "triangle" },
        ];
        const pigs = [
          { x: bx + bw * 0.5, y: by - 35 * s, r: 12 * s },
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
    const s = state.width < 768 ? 0.62 : 1;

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
    const count = 42;
    state.stars = [];
    for (let i = 0; i < count; i++) {
      state.stars.push({
        x: Math.random(),
        y: Math.random(),
        r: 0.7 + Math.random() * 1.4,
        alpha: 0.12 + Math.random() * 0.25,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  function computeLayout() {
    const w = state.width;
    const h = state.height;
    const isNarrow = w < 768;

    // Left Launchpad ("Insert PDF" Platform): 15% from left on desktop, 18% on <768px
    const platWidth = isNarrow
      ? clamp(w * 0.25, 96, 152)
      : clamp(w * 0.145, 148, 212);
    const platHeight = isNarrow ? 48 : 54;
    const platCenterX = w * (isNarrow ? 0.18 : 0.15);
    const platX = clamp(platCenterX - platWidth / 2, 10, Math.max(10, w * 0.36 - platWidth));
    const platY = clamp(h * 0.68, 128, h - (isNarrow ? 70 : 82));

    state.launchpad = {
      x: Math.round(platX),
      y: Math.round(platY),
      width: Math.round(platWidth),
      height: platHeight,
    };

    // Character & Slingshot Anchor resting atop the launchpad
    state.character = {
      x: Math.round(platX + platWidth * 0.30),
      y: Math.round(platY),
    };

    state.slingshotAnchor = {
      x: Math.round(platX + platWidth * 0.68),
      y: Math.round(platY - (isNarrow ? 58 : 68)),
    };

    // Right Target Box ("Get Word Documents"): 82% from left on desktop, 80% on <768px
    const boxW = isNarrow
      ? clamp(w * 0.29, 106, 160)
      : clamp(w * 0.16, 174, 224);
    const boxH = isNarrow ? 104 : 126;

    const targetCenterX = w * (isNarrow ? 0.80 : 0.82);
    const rightPadding = isNarrow ? 12 : 24;
    const targetX = clamp(
      targetCenterX - boxW / 2,
      platX + platWidth + (isNarrow ? 44 : 110),
      Math.max(platX + platWidth + 44, w - boxW - rightPadding)
    );

    const minTargetY = HITBOX.HEADER_HEIGHT + (isNarrow ? 118 : 165);
    const maxTargetY = Math.max(minTargetY + 18, h - boxH - HITBOX.TARGET_BOTTOM_BUFFER);
    const targetY = clamp(h * 0.54, minTargetY, maxTargetY);

    state.targetBox = {
      x: Math.round(targetX),
      y: Math.round(targetY),
      width: Math.round(boxW),
      height: boxH,
    };

    if (
      state.gameState === GAME_STATES.WAITING_FOR_PDF ||
      state.gameState === GAME_STATES.READY ||
      state.gameState === GAME_STATES.AIMING
    ) {
      buildFortressFromPreset();
    }

    // Keep projectile anchored when waiting/ready
    if (
      state.gameState === GAME_STATES.WAITING_FOR_PDF ||
      state.gameState === GAME_STATES.READY
    ) {
      resetProjectileToHand();
    }

    syncTargetOverlayPosition();
  }

  function resizeCanvas() {
    const headerH = appHeader ? appHeader.getBoundingClientRect().height : 60;
    const availH = arenaContainer
      ? arenaContainer.clientHeight
      : Math.max(260, window.innerHeight - headerH);

    state.width = window.innerWidth;
    state.height = Math.max(260, availH);
    state.dpr = window.devicePixelRatio || 1;

    canvas.width = Math.round(state.width * state.dpr);
    canvas.height = Math.round(state.height * state.dpr);
    canvas.style.width = `${state.width}px`;
    canvas.style.height = `${state.height}px`;

    computeLayout();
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

  /**
   * Loads & validates an uploaded PDF file into memory.
   */
  async function handlePdfUpload(file) {
    if (!file) return;

    const isPdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");

    if (!isPdf) {
      showToast("Please upload a valid .pdf file.");
      announce("Invalid file type. Please upload a PDF file.");
      return;
    }

    if (!window.pdfjsLib || !window.docx) {
      showToast("PDF or Word conversion libraries are still loading or unreachable.");
      return;
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      // Pass a sliced Uint8Array copy so PDF.js never detaches our cached ArrayBuffer
      const loadingTask = window.pdfjsLib.getDocument({
        data: new Uint8Array(arrayBuffer.slice(0)),
      });
      const pdfDoc = await loadingTask.promise;
      const numPages = pdfDoc.numPages;
      await pdfDoc.destroy();

      if (state.missReloadTimeoutId) {
        clearTimeout(state.missReloadTimeoutId);
        state.missReloadTimeoutId = null;
      }

      clearConvertedResult();
      pickRandomFortressPreset();
      state.loadedPdf = {
        name: file.name,
        bytes: arrayBuffer,
        numPages,
      };
      state.birdReaction = { mood: "IDLE", timer: 0 };
      state.floatingNotice = null;
      state.conversionProgress = 0;
      state.conversionError = null;
      resetProjectileToHand();

      announce(`Loaded ${file.name} with ${numPages} page${numPages === 1 ? "" : "s"}.`);

      state.gameState = GAME_STATES.READY;
      showToast(
        `Loaded "${file.name}" (${numPages} ${numPages === 1 ? "page" : "pages"}) — drag back from PDF to launch!`,
        "info",
        2800
      );
    } catch (err) {
      console.error("Failed to parse PDF:", err);
      const msg =
        err && err.name === "PasswordException"
          ? "Password-protected PDFs are not supported."
          : "Could not read this PDF file. Please verify it isn't corrupted.";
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

    const baseName = loadedPdf.name.replace(/\.pdf$/i, "") || "converted-document";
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
      state.particles.push({
        x: block.x + Math.random() * block.w,
        y: block.y + Math.random() * block.h,
        vx: Math.cos(angle) * speed + impactVx * 0.14,
        vy: Math.sin(angle) * speed - 85 + impactVy * 0.08,
        size: 4.5 + Math.random() * 6,
        color: colors[i % colors.length],
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        gravity: 540,
        drag: 0.98,
        isSquare: !isIce,
        isShard: isIce,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 14,
      });
    }
  }

  function triggerFortressCollapse(hitX, hitY, impactVx, impactVy, directBlock = null) {
    if (directBlock && !directBlock.destroyed) {
      directBlock.destroyed = true;
      spawnBlockDebris(directBlock, impactVx, impactVy);
      SoundFX.playShatter(directBlock.material);
    } else if (state.fortressBlocks.length > 0) {
      SoundFX.playShatter("wood");
    }

    // Knock nearby and upper fortress blocks downward with realistic rotation
    for (const blk of state.fortressBlocks) {
      if (blk.destroyed || blk.falling) continue;
      const bx = blk.x + blk.w / 2;
      const by = blk.y + blk.h / 2;
      const dist = Math.hypot(bx - hitX, by - hitY);

      if (dist < 110) {
        blk.destroyed = true;
        spawnBlockDebris(blk, impactVx * 0.6, impactVy * 0.6);
      } else {
        blk.falling = true;
        blk.vx = (bx - hitX) * 0.85 + impactVx * 0.1;
        blk.vy = by < hitY ? -45 + Math.random() * 50 : 20;
        blk.rotSpeed = (Math.random() - 0.5) * 7.5;
        blk.fallTime = 0;
      }
    }

    // Pop any cute green pigs inside the fortress bays
    for (const pig of state.fortressPigs) {
      if (pig.popped) continue;
      pig.popped = true;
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

  async function beginConversionSequence(hitX, hitY) {
    if (!state.loadedPdf) return;
    if (state.gameState === GAME_STATES.CONVERTING) return;

    clearConvertedResult();
    state.gameState = GAME_STATES.CONVERTING;
    state.conversionProgress = 0.04;
    state.conversionStatusText = "Converting...";
    state.conversionStartTime = performance.now();
    state.conversionError = null;
    state.floatingNotice = null;

    // Trigger celebratory bird jump on impact
    state.birdReaction = { mood: "CELEBRATING", timer: 0 };

    const box = state.targetBox;
    const burstX = typeof hitX === "number" ? hitX : box.x + box.width / 2;
    const burstY = typeof hitY === "number" ? hitY : box.y + box.height / 2;

    spawnCelebrationBurst(burstX, burstY);
    SoundFX.playSuccessChime();
    announce(`Hit Document crate! Converting ${state.loadedPdf.name} to .docx.`);

    let actualProgress = 0.08;
    let realDone = false;
    let conversionOutput = null;
    let conversionFailure = null;

    const conversionPromise = convertPdfToDocx(
      state.loadedPdf,
      (pageNum, totalPages) => {
        actualProgress = 0.1 + 0.85 * (pageNum / Math.max(1, totalPages));
        state.conversionStatusText =
          totalPages > 1
            ? `Converting (${pageNum}/${totalPages})...`
            : "Converting...";
      }
    )
      .then((result) => {
        conversionOutput = result;
        realDone = true;
      })
      .catch((err) => {
        conversionFailure = err;
        realDone = true;
      });

    // Smooth visual animation loop synced with minimum duration so user sees
    // the "Converting..." progress animation inside the target box.
    const updateProgress = () => {
      if (state.gameState !== GAME_STATES.CONVERTING) return;

      const elapsed = performance.now() - state.conversionStartTime;
      const animRatio = clamp(elapsed / HITBOX.MIN_CONVERSION_ANIM_MS, 0, 1);

      if (!realDone) {
        state.conversionProgress = Math.min(0.92, Math.max(actualProgress * 0.85, animRatio * 0.88));
        requestAnimationFrame(updateProgress);
        return;
      }

      if (conversionFailure) {
        console.error("DOCX conversion failed:", conversionFailure);
        state.birdReaction = { mood: "IDLE", timer: 0 };
        state.gameState = GAME_STATES.READY;
        resetProjectileToHand();
        showToast("Conversion failed while reading PDF text.");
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
      state.gameState = GAME_STATES.CONVERTED;
      setTargetOverlayVisible(true);

      // Auto-download the converted .docx file
      triggerBlobDownload(url, conversionOutput.filename);
      announce(
        `Conversion complete! ${conversionOutput.filename} downloaded. Download button is ready.`
      );
    };

    requestAnimationFrame(updateProgress);
    await conversionPromise;
  }

  function handleMiss(lastX, lastY) {
    if (state.gameState !== GAME_STATES.FLYING) return;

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

    announce("Missed — Reloading PDF...");

    if (state.missReloadTimeoutId) clearTimeout(state.missReloadTimeoutId);
    state.missReloadTimeoutId = setTimeout(() => {
      state.missReloadTimeoutId = null;
      if (missToast) {
        missToast.classList.remove("animate");
        missToast.classList.add("hidden");
      }
      if (state.gameState === GAME_STATES.MISSED && state.loadedPdf) {
        resetProjectileToHand();
        state.floatingNotice = null;
        state.birdReaction = { mood: "IDLE", timer: 0 };
        state.gameState = GAME_STATES.READY;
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

    // Forgiving collision: hitting any fortress block OR the "Get Word Documents" box
    // triggers fortress collapse, debris shatter, and automatic .docx conversion!
    for (const blk of state.fortressBlocks) {
      if (blk.destroyed || blk.falling) continue;
      const rect = { x: blk.x, y: blk.y, width: blk.w, height: blk.h };
      if (circleIntersectsRect(p.x, p.y, HITBOX.PROJECTILE_RADIUS, rect)) {
        triggerFortressCollapse(p.x, p.y, p.vx, p.vy, blk);
        beginConversionSequence(p.x, p.y);
        return true;
      }
    }

    const paddedBox = {
      x: state.targetBox.x - HITBOX.TARGET_PADDING,
      y: state.targetBox.y - HITBOX.TARGET_PADDING,
      width: state.targetBox.width + HITBOX.TARGET_PADDING * 2,
      height: state.targetBox.height + HITBOX.TARGET_PADDING * 2,
    };

    if (circleIntersectsRect(p.x, p.y, HITBOX.PROJECTILE_RADIUS, paddedBox)) {
      triggerFortressCollapse(p.x, p.y, p.vx, p.vy, null);
      beginConversionSequence(p.x, p.y);
      return true;
    }

    // Check off-screen miss (bottom, right, or left; high arcs above top fall back down!)
    const margin = HITBOX.SCREEN_OUT_MARGIN;
    if (
      p.y - HITBOX.PROJECTILE_RADIUS > state.height + margin ||
      p.x - HITBOX.PROJECTILE_RADIUS > state.width + margin ||
      p.x + HITBOX.PROJECTILE_RADIUS < -margin
    ) {
      handleMiss(p.x, p.y);
      return true;
    }

    return false;
  }

  function launchProjectile(startX, startY, vx, vy) {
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
    const charLeft = state.character.x - 36;
    const charTop = state.character.y - 94;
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
    const grabRadius = isTouch ? HITBOX.AIM_GRAB_RADIUS_TOUCH : HITBOX.AIM_GRAB_RADIUS;
    const charRadius = isTouch ? 72 : 50;
    const distAnchor = Math.hypot(x - anchor.x, y - anchor.y);
    const distChar = Math.hypot(
      x - state.character.x,
      y - (state.character.y - 26)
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

    const pullDist = Math.hypot(
      state.slingshotAnchor.x - state.aim.pullX,
      state.slingshotAnchor.y - state.aim.pullY
    );

    if (pullDist < PHYSICS.MIN_PULL_DISTANCE) {
      state.gameState = GAME_STATES.READY;
      resetProjectileToHand();
      canvas.style.cursor = "grab";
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

  // Mouse & Pen Pointer Events (touch handled separately with { passive: false })
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const pos = getCanvasCoords(e.clientX, e.clientY);
    const startedAim = handleArenaPress(pos, e.pointerId, false);
    if (startedAim) {
      canvas.setPointerCapture(e.pointerId);
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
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

    // Update hover cursors cleanly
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
    if (e.pointerType === "touch") return;
    if (
      state.gameState !== GAME_STATES.AIMING ||
      e.pointerId !== state.aim.pointerId
    ) {
      return;
    }
    if (canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    finishActiveAim();
  }

  canvas.addEventListener("pointerup", finishAimPointer);
  canvas.addEventListener("pointercancel", finishAimPointer);

  // Mobile Touch Support ({ passive: false } prevents page scroll / pull-to-refresh)
  canvas.addEventListener(
    "touchstart",
    (e) => {
      if (!e.changedTouches || !e.changedTouches.length) return;
      const touch = e.changedTouches[0];
      const pos = getCanvasCoords(touch.clientX, touch.clientY);

      if (
        isPointInAimHandle(pos.x, pos.y, true) ||
        isPointInPlatform(pos.x, pos.y)
      ) {
        e.preventDefault();
      }
      handleArenaPress(pos, `touch-${touch.identifier}`, true);
    },
    { passive: false }
  );

  canvas.addEventListener(
    "touchmove",
    (e) => {
      if (
        state.gameState !== GAME_STATES.AIMING ||
        typeof state.aim.pointerId !== "string" ||
        !state.aim.pointerId.startsWith("touch-")
      ) {
        return;
      }

      const touchId = Number(state.aim.pointerId.slice(6));
      const touch = Array.from(e.touches).find((t) => t.identifier === touchId);
      if (!touch) return;

      e.preventDefault();
      const pos = getCanvasCoords(touch.clientX, touch.clientY);
      computeAimFromPointer(pos.x, pos.y);
      state.projectile.x = state.aim.pullX;
      state.projectile.y = state.aim.pullY;
    },
    { passive: false }
  );

  function finishAimTouch(e) {
    if (
      state.gameState !== GAME_STATES.AIMING ||
      typeof state.aim.pointerId !== "string" ||
      !state.aim.pointerId.startsWith("touch-")
    ) {
      return;
    }

    const touchId = Number(state.aim.pointerId.slice(6));
    const ended = Array.from(e.changedTouches).find((t) => t.identifier === touchId);
    if (!ended) return;

    e.preventDefault();
    finishActiveAim();
  }

  canvas.addEventListener("touchend", finishAimTouch, { passive: false });
  canvas.addEventListener("touchcancel", finishAimTouch, { passive: false });

  // File Picker
  pdfFileInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
      handlePdfUpload(file);
    }
    // Reset input so re-selecting the same file still fires 'change'
    pdfFileInput.value = "";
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

    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length > 0) {
      handlePdfUpload(files[0]);
    }
  });

  // Download .docx Button over Target Box
  downloadDocxBtn.addEventListener("click", () => {
    if (!state.convertedResult) return;
    SoundFX.unlock();
    triggerBlobDownload(state.convertedResult.url, state.convertedResult.filename);
  });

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
    // Sky-blue fallback while background image loads
    ctx.fillStyle = THEME.BG;
    ctx.fillRect(0, 0, state.width, state.height);

    if (bgImg.complete && bgImg.naturalWidth > 0) {
      ctx.drawImage(bgImg, 0, 0, state.width, state.height);
    }
  }

  /**
   * Renders subtle animated sky details (warm top-left sun, drifting fluffy
   * clouds, and occasional distant birds) behind all gameplay elements.
   */
  function drawSkyDetails(nowSec) {
    const w = state.width;
    const h = state.height;
    const isNarrow = w < 768;

    ctx.save();
    ctx.shadowBlur = 0;

    // 1. Top-left atmospheric radial sunlight glow & subtle diagonal sunbeams
    const sunX = w * 0.12;
    const sunY = Math.min(75, h * 0.18);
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
    const pillarW = 18;
    const pillarLeftX = pad.x + 22;
    const pillarRightX = pad.x + pad.width - 22 - pillarW;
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
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = isDropHighlight || isHover ? "#1e293b" : THEME.WOOD_DARK;
    ctx.stroke();

    // Platform labels cleanly inside the wooden platform:
    // Top line: bold white "Insert PDF" (or "Drop PDF Here!")
    // Bottom line: smaller muted cream "Click or drop .pdf"
    const isCompactPad = pad.width < 135;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${isCompactPad ? 12 : 14}px "Space Grotesk", "Inter", sans-serif`;
    const labelText = isDropHighlight ? "Drop PDF Here!" : "Insert PDF";
    ctx.fillText(labelText, pad.x + pad.width / 2, pad.y + pad.height * 0.36);

    ctx.fillStyle = "#F5E6D3";
    ctx.font = `500 ${isCompactPad ? 10 : 11}px "Inter", sans-serif`;
    ctx.fillText("Click or drop .pdf", pad.x + pad.width / 2, pad.y + pad.height * 0.72);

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

    // --- Classic Angry Birds Red Character standing on platform (facing right) ---
    const R = 24;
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
      cGrad.addColorStop(0, "#EF4444");
      cGrad.addColorStop(0.6, "#D92626");
      cGrad.addColorStop(1, "#991B1B");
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
    bodyGrad.addColorStop(0, "#EF4444");
    bodyGrad.addColorStop(0.55, "#D92626");
    bodyGrad.addColorStop(1, "#991B1B");

    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Clip belly & cheek spots cleanly inside the round body contour
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    // 4. Curved warm tan/cream belly patch (#E6C7A8) along lower front curve
    ctx.fillStyle = "#E6C7A8";
    ctx.beginPath();
    ctx.ellipse(cx + 6, cy + R * 0.84, R * 0.9, R * 0.56, -0.08, 0, Math.PI * 2);
    ctx.fill();

    // Subtle warm shadow along very bottom of belly
    ctx.fillStyle = "rgba(180, 140, 100, 0.25)";
    ctx.beginPath();
    ctx.ellipse(cx + 6, cy + R * 1.04, R * 0.92, R * 0.38, -0.08, 0, Math.PI * 2);
    ctx.fill();

    // 5. Two subtle darker-red oval spots (#B91C1C) on left cheek
    ctx.fillStyle = "#B91C1C";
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

    // Subtle darker-red eye-socket contour
    ctx.fillStyle = "rgba(153, 27, 27, 0.45)";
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
    ctx.restore();
  }

  function getSlingshotGeometry() {
    const anchor = state.slingshotAnchor;
    const baseY = state.launchpad.y;
    const isNarrow = state.width < 768;
    const sc = isNarrow ? 0.88 : 1;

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
          ? bandTarget.x - 14
          : bandTarget.x;
      const ty = bandTarget.y;
      const stretch = Math.hypot(tx - fx, ty - fy);
      const tension = clamp(stretch / getEffectiveMaxPull(), 0, 1);

      ctx.strokeStyle = "#1C0D05";
      ctx.lineWidth = Math.max(4.6, 6.8 - tension * 1.4);
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();

      ctx.strokeStyle = "#3E1F0D";
      ctx.lineWidth = Math.max(3.2, 5.0 - tension * 1.4);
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
      ctx.lineWidth = 6.8;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(ctrlX, ctrlY, px, py);
      ctx.stroke();

      ctx.strokeStyle = "#3E1F0D";
      ctx.lineWidth = 5.0;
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

    const pullDist = Math.hypot(
      state.slingshotAnchor.x - state.aim.pullX,
      state.slingshotAnchor.y - state.aim.pullY
    );
    if (pullDist < PHYSICS.MIN_PULL_DISTANCE) return;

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
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(pStart.x, pStart.y);
        ctx.lineTo(pEnd.x, pEnd.y);
        ctx.stroke();
      } else {
        // Crisp white dashed highlight with subtle dark outline for sky readability
        ctx.strokeStyle = "rgba(51, 65, 85, 0.55)";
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

    // Fading flight motion trail
    if (state.gameState === GAME_STATES.FLYING && p.trail.length > 1) {
      ctx.save();
      for (let i = 1; i < p.trail.length; i++) {
        const t = i / p.trail.length;
        ctx.strokeStyle = `rgba(239, 68, 68, ${(t * 0.48).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.5, t * 7);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p.trail[i - 1].x, p.trail[i - 1].y);
        ctx.lineTo(p.trail[i].x, p.trail[i].y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Ready-to-aim subtle dashed ring
    if (state.gameState === GAME_STATES.READY) {
      ctx.save();
      ctx.strokeStyle = "rgba(51, 65, 85, 0.5)";
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 30, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      if (!state.hasDraggedOnce) {
        // Subtle animated pull-back arrow + "Drag back to aim" hint until first drag
        const slide = (Math.sin(performance.now() * 0.0045) + 1) * 0.5;
        const arrowStartX = p.x - 16 - slide * 14;
        const arrowStartY = p.y + 4 + slide * 6;
        const arrowEndX = arrowStartX - 24;
        const arrowEndY = arrowStartY + 10;

        ctx.save();
        ctx.strokeStyle = "rgba(15, 23, 42, 0.78)";
        ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(arrowStartX, arrowStartY);
        ctx.lineTo(arrowEndX, arrowEndY);
        ctx.stroke();

        const angle = Math.atan2(arrowEndY - arrowStartY, arrowEndX - arrowStartX);
        ctx.beginPath();
        ctx.moveTo(arrowEndX, arrowEndY);
        ctx.lineTo(arrowEndX - 8 * Math.cos(angle - 0.5), arrowEndY - 8 * Math.sin(angle - 0.5));
        ctx.lineTo(arrowEndX - 8 * Math.cos(angle + 0.5), arrowEndY - 8 * Math.sin(angle + 0.5));
        ctx.closePath();
        ctx.fill();

        const cueText = "Drag back to aim";
        ctx.font = '600 11px "Inter", sans-serif';
        const cw = ctx.measureText(cueText).width + 16;
        const cxCue = clamp(state.slingshotAnchor.x - cw / 2, 8, state.width - cw - 8);
        const cyCue = Math.max(8, state.slingshotAnchor.y - 56);
        drawRoundedRect(cxCue, cyCue, cw, 20, 999);
        ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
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
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);
    ctx.scale(p.scale, p.scale);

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

    ctx.fillStyle = THEME.CORAL;
    ctx.fill();

    ctx.lineWidth = 1;
    ctx.strokeStyle = THEME.CORAL;
    ctx.stroke();

    // Dog-ear fold corner
    ctx.beginPath();
    ctx.moveTo(w / 2 - fold, -h / 2);
    ctx.lineTo(w / 2 - fold, -h / 2 + fold);
    ctx.lineTo(w / 2, -h / 2 + fold);
    ctx.closePath();
    ctx.fillStyle = "#fee2e2";
    ctx.fill();

    // Crisp "PDF" badge text
    ctx.fillStyle = "#ffffff";
    ctx.font = '800 11.5px "Space Grotesk", "Inter", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("PDF", 0, 2);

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

    // Downward arrow hovering above the crate
    if (!isConverted) {
      const bobOffset = Math.sin(nowSec * 4.2) * 7;
      const pulseAlpha = 0.85 + 0.15 * Math.sin(nowSec * 4.2);
      const arrowY = box.y - 34 + bobOffset;

      ctx.save();
      ctx.globalAlpha = pulseAlpha;
      ctx.fillStyle = "#1D4ED8";
      ctx.strokeStyle = "#0F172A";
      ctx.lineWidth = 1.5;

      ctx.beginPath();
      ctx.moveTo(cx - 6, arrowY - 20);
      ctx.lineTo(cx + 6, arrowY - 20);
      ctx.lineTo(cx + 6, arrowY - 4);
      ctx.lineTo(cx + 15, arrowY - 4);
      ctx.lineTo(cx, arrowY + 13);
      ctx.lineTo(cx - 15, arrowY - 4);
      ctx.lineTo(cx - 6, arrowY - 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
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

    // 2. Center Label Plate: Clean off-white paper/parchment plaque (#F8FAFC)
    const padX = box.width < 140 ? 12 : 16;
    const padY = box.height < 110 ? 12 : 14;
    const plaqueX = box.x + padX;
    const plaqueY = box.y + padY;
    const plaqueW = box.width - padX * 2;
    const plaqueH = box.height - padY * 2;

    drawRoundedRect(plaqueX, plaqueY, plaqueW, plaqueH, 6);
    ctx.fillStyle = "#F8FAFC";
    ctx.fill();
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Small pin/tack dots in the 4 corners of the parchment plaque
    ctx.fillStyle = "#64748B";
    [
      [plaqueX + 6, plaqueY + 6],
      [plaqueX + plaqueW - 6, plaqueY + 6],
      [plaqueX + 6, plaqueY + plaqueH - 6],
      [plaqueX + plaqueW - 6, plaqueY + plaqueH - 6],
    ].forEach(([px, py]) => {
      ctx.beginPath();
      ctx.arc(px, py, 1.6, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (isConverting) {
      ctx.font = `700 ${box.width < 140 ? 12 : 13.5}px "Space Grotesk", "Inter", sans-serif`;
      ctx.fillStyle = "#0F172A";
      ctx.fillText("Document", cx, plaqueY + 18);

      ctx.fillStyle = "#334155";
      ctx.font = '600 12px "Inter", sans-serif';
      ctx.fillText(state.conversionStatusText, cx, plaqueY + plaqueH * 0.5);

      const barW = plaqueW - 24;
      const barH = 9;
      const barX = plaqueX + 12;
      const barY = plaqueY + plaqueH - 24;

      drawRoundedRect(barX, barY, barW, barH, 999);
      ctx.fillStyle = "#E2E8F0";
      ctx.fill();

      const fillW = Math.max(8, barW * clamp(state.conversionProgress, 0, 1));
      drawRoundedRect(barX, barY, fillW, barH, 999);
      ctx.fillStyle = "#1D4ED8";
      ctx.fill();

      ctx.fillStyle = "#475569";
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      ctx.fillText(`${Math.round(state.conversionProgress * 100)}%`, cx, plaqueY + plaqueH - 8);
    } else if (isConverted) {
      ctx.font = '700 14px "Space Grotesk", "Inter", sans-serif';
      ctx.fillStyle = "#1D4ED8";
      ctx.fillText("Converted!", cx, plaqueY + 18);
    } else {
      const compact = box.width < 140;
      ctx.fillStyle = "#0F172A";
      ctx.font = `700 ${compact ? 14 : 16.5}px "Space Grotesk", "Inter", sans-serif`;
      ctx.fillText("Document", cx, plaqueY + plaqueH * 0.27);

      // Crisp Word-blue vector document page symbol (#1D4ED8) with dog-ear fold
      const docW = compact ? 23 : 28;
      const docH = compact ? 28 : 34;
      const docX = cx - docW / 2;
      const docY = plaqueY + plaqueH * 0.67 - docH / 2;
      const fold = compact ? 6 : 7.5;
      const cr = 3.5;

      ctx.beginPath();
      ctx.moveTo(docX + cr, docY);
      ctx.lineTo(docX + docW - fold, docY);
      ctx.lineTo(docX + docW, docY + fold);
      ctx.lineTo(docX + docW, docY + docH - cr);
      ctx.quadraticCurveTo(docX + docW, docY + docH, docX + docW - cr, docY + docH);
      ctx.lineTo(docX + cr, docY + docH);
      ctx.quadraticCurveTo(docX, docY + docH, docX, docY + docH - cr);
      ctx.lineTo(docX, docY + cr);
      ctx.quadraticCurveTo(docX, docY, docX + cr, docY);
      ctx.closePath();
      ctx.fillStyle = "#1D4ED8";
      ctx.fill();

      // Folded top-right dog-ear corner (#93C5FD triangle)
      ctx.beginPath();
      ctx.moveTo(docX + docW - fold, docY);
      ctx.lineTo(docX + docW - fold, docY + fold);
      ctx.lineTo(docX + docW, docY + fold);
      ctx.closePath();
      ctx.fillStyle = "#93C5FD";
      ctx.fill();

      // Three horizontal white text lines (#FFFFFF, 2px thick, rounded caps)
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      const lineInset = compact ? 5 : 6;
      const lineYs = [docY + docH * 0.54, docY + docH * 0.69, docY + docH * 0.84];
      lineYs.forEach((ly, idx) => {
        const rightEnd = idx === 2 ? docX + docW - lineInset - 4 : docX + docW - lineInset;
        ctx.beginPath();
        ctx.moveTo(docX + lineInset, ly);
        ctx.lineTo(rightEnd, ly);
        ctx.stroke();
      });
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

    const baseY = state.height + 2;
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

        ctx.fillStyle = blade.color;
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
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.translate(pt.x, pt.y);
      if (pt.isShard) {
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

    ctx.restore();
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
    // Dynamic bird mood timer
    if (state.birdReaction.mood !== "IDLE") {
      state.birdReaction.timer += dt;
      if (
        state.birdReaction.mood === "CELEBRATING" &&
        state.gameState === GAME_STATES.CONVERTED &&
        state.birdReaction.timer > 2.6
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

    // Particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        state.particles.splice(i, 1);
        continue;
      }
      pt.vy += pt.gravity * dt;
      pt.vx *= Math.pow(pt.drag, dt * 60);
      pt.vy *= Math.pow(pt.drag, dt * 60);
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.rotation += pt.rotSpeed * dt;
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
    ctx.save();
    ctx.scale(state.dpr, state.dpr);
    ctx.shadowBlur = 0;

    drawBackground(nowSec);
    drawSkyDetails(nowSec);
    drawLaunchpad(nowSec);
    drawTargetBox(nowSec);
    drawFortress(nowSec);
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

  let resizeDebounceTimer = null;
  function handleDebouncedResize() {
    if (resizeDebounceTimer) clearTimeout(resizeDebounceTimer);
    resizeDebounceTimer = setTimeout(() => {
      resizeDebounceTimer = null;
      resizeCanvas();
    }, 120);
  }

  initAmbientStars();
  pickRandomFortressPreset();
  resizeCanvas();
  initSkyDetails();
  window.addEventListener("resize", handleDebouncedResize);
  window.addEventListener("orientationchange", handleDebouncedResize);
  requestAnimationFrame(loop);
})();
