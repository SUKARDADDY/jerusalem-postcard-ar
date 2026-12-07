import * as THREE from "three";
import { MindARThree } from "./lib/mindar/mindar-image-three.prod.js";

// The postcards, in the order they were compiled into assets/cards.mind (target i = anchor i).
// Each has assets/cards/<slug>/clip.mp4 and overlay.png (title and QR panel on transparent).
const CARDS = [
  "jerusalem", "tel-aviv", "dead-sea", "eilat", "masada", "haifa",
  "galilee", "jaffa", "shuk", "negev", "hermon",
];
const cardAsset = (slug, file) => `assets/cards/${slug}/${file}`;

// Card geometry, measured from the printed artwork (height / width).
const CARD_ASPECT = 9 / 16;
// Where the video frame sits on the card, in card UV space (0..1).
// The photo fills the whole card, so the video covers it edge to edge.
const VIDEO_RECT = { x: 0, y: 0, w: 1, h: 1 };
const FADE_SECONDS = 0.35;
// Every clip plays the sunset once, then loops its night section (it is built to loop
// seamlessly from LOOP_START to the end). Its first frame matches the printed photo.
const LOOP_START = 10.5;
// Looking away for longer than this replays the sunset from the start next time.
const REPLAY_AFTER_SECONDS = 3;
// Pose smoothing (MindAR one-euro filter, time in ms). Cutoff 0.001 = 1 Hz when still;
// beta raises the cutoff with speed so the overlay keeps up when the phone moves.
// Both can be overridden from the URL (?minCF=…&beta=…) for testing on a phone.
const params = new URLSearchParams(location.search);
const num = (key, fallback) => (params.has(key) ? Number(params.get(key)) : fallback);
const FILTER_MIN_CF = num("minCF", 0.001);
const FILTER_BETA = num("beta", 1000);
// Screen-space stabilizer on top of MindAR's filter. Tracker noise and hand tremor make the
// raw pose wobble by a pixel or two; inside DEADBAND_PX the overlay holds perfectly still,
// past FULL_PX it follows at FOLLOW_RATE (per second), and it eases between the two.
const STABILIZE = params.get("stab") !== "0";
const DEADBAND_PX = num("dead", 2);
const FULL_PX = num("full", 7);
const FOLLOW_RATE = num("rate", 80);
// Ask for a sharper camera feed than the browser default (often 640x480).
const CAMERA_IDEAL = { width: { ideal: 1280 }, height: { ideal: 720 } };

const $ = (id) => document.getElementById(id);
const intro = $("intro");
const loading = $("loading");
const errorScreen = $("error");
const hint = $("hint");

const state = { found: 0, lost: 0, tracking: false };
window.__ar = state; // read by the automated test

function show(screen) {
  for (const s of [intro, loading, errorScreen]) s.hidden = s !== screen;
}

function fail(message) {
  if (message) $("error-text").textContent = message;
  hint.classList.add("off");
  show(errorScreen);
}

function makeVideo() {
  const video = document.createElement("video");
  // A one-frame placeholder, so the tap can unlock playback before we know which card it is.
  video.src = "assets/blank.mp4";
  video.crossOrigin = "anonymous";
  video.loop = false;
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  video.preload = "auto";
  // Safari (and every iPhone browser) freezes a video that is not in the page:
  // it reports "playing" but never advances. Keep it in the DOM, tiny and invisible.
  video.setAttribute("aria-hidden", "true");
  video.style.cssText =
    "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1";
  document.body.appendChild(video);
  return video;
}

function makeMaterial(videoTexture, overlayTexture) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uVideo: { value: videoTexture },
      uOverlay: { value: overlayTexture },
      uRect: { value: new THREE.Vector4(VIDEO_RECT.x, VIDEO_RECT.y, VIDEO_RECT.w, VIDEO_RECT.h) },
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uVideo;
      uniform sampler2D uOverlay;
      uniform vec4 uRect;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 vuv = (vUv - uRect.xy) / uRect.zw;
        float inside = step(0.0, vuv.x) * step(vuv.x, 1.0) * step(0.0, vuv.y) * step(vuv.y, 1.0);
        vec4 video = texture2D(uVideo, clamp(vuv, 0.0, 1.0));
        vec4 overlay = texture2D(uOverlay, vUv);
        // The title and QR panel stay crisp and still on top of the moving photo.
        vec3 color = mix(video.rgb, overlay.rgb, overlay.a);
        float alpha = max(inside, overlay.a) * uOpacity;
        gl_FragColor = vec4(color, alpha);
      }
    `,
  });
}

async function start() {
  show(loading);

  // Call play() inside the tap so mobile browsers allow playback later.
  const video = makeVideo();
  try {
    await video.play();
    video.pause();
    video.currentTime = 0;
  } catch (err) {
    console.warn("video unlock failed", err);
  }

  const mindar = new MindARThree({
    container: $("ar"),
    imageTargetSrc: "assets/cards.mind",
    maxTrack: 1,
    uiLoading: "no",
    uiScanning: "no",
    uiError: "no",
    filterMinCF: FILTER_MIN_CF,
    filterBeta: FILTER_BETA,
    warmupTolerance: 2,
    missTolerance: 6,
  });
  const { renderer, scene, camera } = mindar;
  window.__mindar = mindar; // read by the automated test
  window.__arVideo = video;

  const videoTexture = new THREE.VideoTexture(video);
  videoTexture.minFilter = THREE.LinearFilter;
  videoTexture.magFilter = THREE.LinearFilter;
  videoTexture.generateMipmaps = false;

  // Overlays load on first sight of each card and stay cached.
  const loader = new THREE.TextureLoader();
  const overlays = new Map();
  const overlayFor = (slug) => {
    if (!overlays.has(slug)) {
      overlays.set(slug, loader.loadAsync(cardAsset(slug, "overlay.png")).then((tex) => {
        tex.minFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        return tex;
      }));
    }
    return overlays.get(slug);
  };

  const material = makeMaterial(videoTexture, null);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, CARD_ASPECT), material);

  // One plane, shown on whichever card is in view. It follows that card's anchor, but keeps
  // its last pose when tracking drops, so a brief loss fades the video out in place.
  const anchors = CARDS.map((_, i) => mindar.addAnchor(i));
  let active = -1; // index of the card the plane belongs to
  let ready = false; // the active card's overlay is loaded and its clip is set
  const holder = new THREE.Group();
  holder.matrixAutoUpdate = false;
  holder.add(plane);
  scene.add(holder);
  let hasPose = false;
  let snap = true;

  // Pose shown on screen, eased toward MindAR's pose each frame.
  const shown = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
  const raw = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
  const shownMatrix = new THREE.Matrix4();
  const halfH = CARD_ASPECT / 2;
  const cardCorners = [[-0.5, -halfH], [0.5, -halfH], [0.5, halfH], [-0.5, halfH]].map(
    ([x, y]) => new THREE.Vector3(x, y, 0),
  );
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  // Largest on-screen distance (CSS px) between the card corners under two poses.
  const cornerGap = (ma, mb) => {
    const w = renderer.domElement.clientWidth / 2;
    const h = renderer.domElement.clientHeight / 2;
    let gap = 0;
    for (const c of cardCorners) {
      va.copy(c).applyMatrix4(ma).project(camera);
      vb.copy(c).applyMatrix4(mb).project(camera);
      gap = Math.max(gap, Math.hypot((va.x - vb.x) * w, (va.y - vb.y) * h));
    }
    return gap;
  };
  const smooth01 = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const stabilize = (dt) => {
    const target = anchors[active].group.matrix;
    target.decompose(raw.p, raw.q, raw.s);
    if (snap || !STABILIZE) {
      shown.p.copy(raw.p);
      shown.q.copy(raw.q);
      shown.s.copy(raw.s);
      snap = false;
    } else {
      shownMatrix.compose(shown.p, shown.q, shown.s);
      const gap = cornerGap(target, shownMatrix);
      const rate = FOLLOW_RATE * smooth01(DEADBAND_PX, FULL_PX, gap);
      const k = 1 - Math.exp(-rate * dt);
      if (k > 0) {
        shown.p.lerp(raw.p, k);
        shown.q.slerp(raw.q, k);
        shown.s.lerp(raw.s, k);
      }
    }
    holder.matrix.compose(shown.p, shown.q, shown.s);
    holder.matrixWorldNeedsUpdate = true;
  };

  let targetOpacity = 0;
  let lostAt = 0;
  // Switches the plane to card i: its overlay, and its clip from the start.
  const switchTo = async (i) => {
    active = i;
    ready = false;
    state.card = CARDS[i];
    snap = true;
    material.uniforms.uOpacity.value = 0;
    video.pause();
    // Draw nothing until the new clip has a frame: an empty video upload is a WebGL error in Safari.
    const firstFrame = new Promise((resolve) => video.addEventListener("loadeddata", resolve, { once: true }));
    video.src = cardAsset(CARDS[i], "clip.mp4");
    video.load();
    const [tex] = await Promise.all([overlayFor(CARDS[i]), firstFrame]);
    if (active !== i) return; // another card took over while this one loaded
    material.uniforms.uOverlay.value = tex;
    ready = true;
    if (state.tracking) video.play().catch((err) => console.warn("play failed", err));
  };
  anchors.forEach((anchor, i) => {
    anchor.onTargetFound = () => {
      state.found += 1;
      state.tracking = true;
      targetOpacity = 1;
      hint.classList.add("off");
      if (i !== active) {
        switchTo(i).catch((err) => console.error("card switch failed", err));
        return;
      }
      // After a real loss, jump straight to the new pose instead of sliding across the screen.
      if (!lostAt || performance.now() - lostAt > 400) snap = true;
      if (lostAt && performance.now() - lostAt > REPLAY_AFTER_SECONDS * 1000) video.currentTime = 0;
      if (ready) video.play().catch((err) => console.warn("play failed", err));
    };
    anchor.onTargetLost = () => {
      if (i !== active) return;
      state.lost += 1;
      state.tracking = false;
      targetOpacity = 0;
      lostAt = performance.now();
      hint.classList.remove("off");
      video.pause();
    };
  });

  // Loop the night section. Jump a moment before the end to avoid a stall on "ended".
  const loopNight = () => {
    if (!ready) return;
    video.currentTime = LOOP_START;
    if (state.tracking) video.play().catch(() => {});
  };
  video.addEventListener("ended", loopNight);

  const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = (constraints) => {
    if (constraints && constraints.video && typeof constraints.video === "object") {
      constraints = { ...constraints, video: { ...CAMERA_IDEAL, ...constraints.video } };
    }
    return getUserMedia(constraints).catch((err) => {
      if (err && err.name === "OverconstrainedError") {
        return getUserMedia({ audio: false, video: { facingMode: "environment" } });
      }
      throw err;
    });
  };

  try {
    await mindar.start();
  } catch (err) {
    console.error(err);
    fail("Allow camera access for this page, then tap Try again.");
    return;
  }

  // Some browsers leave the camera preview paused despite autoplay; it must run for tracking.
  mindar.video.muted = true;
  mindar.video.play().catch((err) => console.warn("camera play failed", err));

  show(null);
  hint.classList.remove("off");

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = clock.getDelta();
    const u = material.uniforms.uOpacity;
    const step = dt / FADE_SECONDS;
    const goal = ready ? targetOpacity : 0;
    u.value = goal > u.value ? Math.min(1, u.value + step) : Math.max(0, u.value - step);
    if (state.tracking && active >= 0) {
      stabilize(Math.min(dt, 0.1));
      hasPose = true;
    }
    holder.visible = hasPose && u.value > 0;
    if (video.duration && video.currentTime > video.duration - 0.04) loopNight();
    renderer.render(scene, camera);
  });

  // Add ?debug to the URL to see live tracking and video state on the phone.
  if (new URLSearchParams(location.search).has("debug")) {
    const panel = document.createElement("pre");
    panel.style.cssText =
      "position:fixed;top:8px;left:8px;z-index:20;margin:0;padding:8px 10px;border-radius:8px;" +
      "background:rgba(0,0,0,0.7);color:#9f9;font:12px/1.4 ui-monospace,monospace;pointer-events:none";
    document.body.appendChild(panel);
    setInterval(() => {
      const cam = mindar.video;
      panel.textContent =
        `camera ${cam.videoWidth}x${cam.videoHeight} ${cam.paused ? "PAUSED" : "live"}\n` +
        `card   ${state.card ?? "-"} ${state.tracking ? "TRACKING" : "searching"} (found ${state.found}, lost ${state.lost})\n` +
        `clip   t=${video.currentTime.toFixed(2)}s ${video.paused ? "paused" : "playing"} rs=${video.readyState}` +
        `${video.error ? " ERR " + video.error.code : ""}\n` +
        `fade   ${material.uniforms.uOpacity.value.toFixed(2)}`;
    }, 250);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) video.pause();
    else if (state.tracking) video.play().catch(() => {});
  });
}

if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
  $("start").addEventListener("click", () =>
    fail("This browser can't open the camera here. Try Safari or Chrome."),
  );
} else {
  $("start").addEventListener("click", () => {
    start().catch((err) => {
      console.error(err);
      fail("Something went wrong starting AR. Reload to try again.");
    });
  });
}
