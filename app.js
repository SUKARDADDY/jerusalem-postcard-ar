import * as THREE from "three";
import { MindARThree } from "./lib/mindar/mindar-image-three.prod.js";

// Card geometry, measured from the printed artwork (height / width).
const CARD_ASPECT = 9 / 16;
// Where the video frame sits on the card, in card UV space (0..1).
// The photo fills the whole card, so the video covers it edge to edge.
const VIDEO_RECT = { x: 0, y: 0, w: 1, h: 1 };
const FADE_SECONDS = 0.35;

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
  video.src = "assets/jerusalem.mp4";
  video.crossOrigin = "anonymous";
  video.loop = true;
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
    imageTargetSrc: "assets/postcard.mind",
    uiLoading: "no",
    uiScanning: "no",
    uiError: "no",
    filterMinCF: 0.0001,
    filterBeta: 0.001,
    warmupTolerance: 3,
    missTolerance: 8,
  });
  const { renderer, scene, camera } = mindar;
  window.__mindar = mindar; // read by the automated test
  window.__arVideo = video;

  const videoTexture = new THREE.VideoTexture(video);
  videoTexture.minFilter = THREE.LinearFilter;
  videoTexture.magFilter = THREE.LinearFilter;
  videoTexture.generateMipmaps = false;

  const overlayTexture = await new THREE.TextureLoader().loadAsync("assets/overlay.png");
  overlayTexture.minFilter = THREE.LinearFilter;
  overlayTexture.generateMipmaps = false;

  const material = makeMaterial(videoTexture, overlayTexture);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, CARD_ASPECT), material);

  const anchor = mindar.addAnchor(0);
  anchor.group.add(plane);

  let targetOpacity = 0;
  anchor.onTargetFound = () => {
    state.found += 1;
    state.tracking = true;
    targetOpacity = 1;
    hint.classList.add("off");
    video.play().catch((err) => console.warn("play failed", err));
  };
  anchor.onTargetLost = () => {
    state.lost += 1;
    state.tracking = false;
    targetOpacity = 0;
    hint.classList.remove("off");
    video.pause();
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
    u.value = targetOpacity > u.value ? Math.min(1, u.value + step) : Math.max(0, u.value - step);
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
        `card   ${state.tracking ? "TRACKING" : "searching"} (found ${state.found}, lost ${state.lost})\n` +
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
