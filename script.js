"use strict";

const videos = [...document.querySelectorAll("video")];
const course = document.getElementById("course-video");
const chapters = document.querySelector(".course-chapters");
const viewer = document.getElementById("media-viewer");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const playback = new Map();
const autoplayAllowed = () => !document.hidden && !viewer.open && !reducedMotion.matches && !navigator.connection?.saveData;

function syncPlayback() {
  for (const [target, state] of playback) {
    if ((!state.visible && target !== document.fullscreenElement) || document.hidden || viewer.open) state.pause();
    else if (autoplayAllowed() && !state.userPaused) state.play();
  }
}
function pauseAll() {
  playback.forEach(state => state.pause());
}
const playbackObserver = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
  for (const entry of entries) playback.get(entry.target).visible = entry.isIntersecting;
  syncPlayback();
}) : null;
function observePlayback(target, state) {
  state.visible = !playbackObserver;
  playback.set(target, state);
  if (playbackObserver) playbackObserver.observe(target);
  else syncPlayback();
}

// Muted films loop together while visible; a visitor's explicit pause is kept.
for (const video of videos.filter(video => !video.hasAttribute("data-transfer-video"))) {
  let automaticPause = false;
  video.muted = true;
  video.loop = true;
  const state = {
    userPaused: false,
    play() {
      if (video.paused) video.play().catch(() => { /* Native controls allow retry. */ });
    },
    pause() {
      if (!video.paused) {
        automaticPause = true;
        video.pause();
      }
    }
  };
  video.addEventListener("play", () => { state.userPaused = false; });
  video.addEventListener("pause", () => {
    if (automaticPause) automaticPause = false;
    else if (video.paused && !video.ended) state.userPaused = true;
  });
  observePlayback(video, state);
}
document.addEventListener("visibilitychange", syncPlayback);
document.addEventListener("fullscreenchange", syncPlayback);
reducedMotion.addEventListener("change", () => {
  if (reducedMotion.matches) pauseAll();
  syncPlayback();
});
navigator.connection?.addEventListener("change", () => {
  if (navigator.connection.saveData) pauseAll();
  syncPlayback();
});

for (const button of chapters.querySelectorAll("[data-seek]")) {
  button.addEventListener("click", () => {
    course.currentTime = Number(button.dataset.seek);
    course.play().catch(() => { /* Native play controls remain available. */ });
  });
}
chapters.hidden = false;

if (typeof viewer.showModal === "function") {
  const title = viewer.querySelector("#viewer-title");
  const caption = viewer.querySelector(".viewer-caption");
  const stage = viewer.querySelector(".viewer-stage");
  const zoom = viewer.querySelector("#zoom-figure");
  const close = viewer.querySelector("#close-viewer");
  let opener;

  function setZoom(active) {
    stage.classList.toggle("is-zoomed", active);
    zoom.setAttribute("aria-pressed", String(active));
    zoom.textContent = active ? "Fit to screen" : "Actual size";
    stage.scrollTo(0, 0);
  }
  zoom.addEventListener("click", () => {
    setZoom(!stage.classList.contains("is-zoomed"));
    stage.focus({ preventScroll: true });
  });
  close.addEventListener("click", () => viewer.close());
  viewer.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      viewer.close();
    }
  });
  viewer.addEventListener("click", event => {
    if (event.target !== viewer) return;
    const rect = viewer.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) viewer.close();
  });
  viewer.addEventListener("close", () => {
    stage.replaceChildren();
    opener.focus({ preventScroll: true });
    syncPlayback();
  });
  for (const link of document.querySelectorAll("[data-figure]")) {
    link.setAttribute("aria-haspopup", "dialog");
    link.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      opener = link;
      pauseAll();
      setZoom(false);
      const image = new Image();
      image.alt = link.querySelector("img").alt;
      image.src = link.href;
      title.textContent = link.dataset.figure;
      caption.textContent = image.alt;
      stage.replaceChildren(image);
      viewer.showModal();
      close.focus({ preventScroll: true });
    });
  }
}

// Repeat the whole comparison together; shorter episodes hold their final frame.
const transfer = document.getElementById("transfer");
if (transfer) {
  const formatTime = seconds => {
    const value = Math.max(0, Math.floor(seconds || 0));
    return Math.floor(value / 60) + ":" + String(value % 60).padStart(2, "0");
  };

  for (const panel of transfer.querySelectorAll("[data-transfer-comparison]")) {
    const clips = [...panel.querySelectorAll("video")];
    const playButton = panel.querySelector("[data-transfer-play]");
    const replayButton = panel.querySelector("[data-transfer-replay]");
    const timeline = panel.querySelector("[data-transfer-time]");
    const clock = panel.querySelector("[data-transfer-clock]");
    const message = panel.querySelector(".transfer-playback-message");
    let playing = false;
    let animation;
    let generation = 0;
    const state = { userPaused: false, play, pause };
    const duration = () => Math.max(Number(panel.dataset.duration), ...clips.map(video => Number.isFinite(video.duration) ? video.duration : 0));
    const master = () => clips.reduce((longest, video) => (video.duration || 0) > (longest.duration || 0) ? video : longest);

    function paint(time) {
      timeline.max = String(duration());
      timeline.value = String(time);
      timeline.setAttribute("aria-valuetext", formatTime(time) + " of " + formatTime(duration()));
      clock.value = formatTime(time) + " / " + formatTime(duration());
      for (const video of clips) {
        video.closest("figure").classList.toggle("is-ended", Number.isFinite(video.duration) && time >= video.duration - 0.04);
      }
    }
    function pause() {
      playing = false;
      generation += 1;
      cancelAnimationFrame(animation);
      clips.forEach(video => video.pause());
      playButton.textContent = "Play all six videos";
    }
    function seek(time) {
      for (const video of clips) {
        if (!Number.isFinite(video.duration)) continue;
        video.currentTime = Math.min(time, video.duration);
        if (playing && time < video.duration - 0.04 && video.paused) video.play().catch(pause);
      }
      paint(time);
    }
    function tick() {
      if (!playing) return;
      const lead = master();
      const time = lead.currentTime;
      if (!lead.seeking) {
        for (const video of clips) {
          if (!video.seeking && !video.ended && time < video.duration - 0.04 && Math.abs(video.currentTime - time) > 0.18) video.currentTime = time;
        }
        paint(time);
      }
      if (lead.ended) finish();
      else animation = requestAnimationFrame(tick);
    }
    function finish() {
      if (!playing) return;
      paint(duration());
      const repeat = state.visible && autoplayAllowed() && !state.userPaused;
      pause();
      if (repeat) { seek(0); play(); }
    }
    async function play() {
      if (playing) return;
      const time = Number(timeline.value);
      if (time >= duration() - 0.08) seek(0);
      else seek(time);
      playing = true;
      const request = ++generation;
      playButton.textContent = "Pause all six videos";
      message.hidden = true;
      try {
        await Promise.all(clips.filter(video => !Number.isFinite(video.duration) || video.currentTime < video.duration - 0.04).map(video => video.play()));
        if (request !== generation || !playing) return;
        seek(Number(timeline.value));
        animation = requestAnimationFrame(tick);
      } catch {
        if (request !== generation) return;
        pause();
        message.textContent = "Playback could not start. Press Play all six videos to try again.";
        message.hidden = false;
      }
    }

    playButton.addEventListener("click", () => {
      state.userPaused = playing;
      if (playing) pause();
      else play();
    });
    replayButton.addEventListener("click", () => { state.userPaused = false; pause(); seek(0); play(); });
    timeline.addEventListener("input", () => seek(Number(timeline.value)));
    for (const video of clips) {
      video.muted = true;
      video.controls = false;
      video.removeAttribute("loading");
      video.addEventListener("loadedmetadata", () => {
        video.currentTime = Math.min(Number(timeline.value), video.duration);
      });
      video.addEventListener("ended", () => {
        if (!video.ended) return;
        video.closest("figure").classList.add("is-ended");
        if (video === master()) finish();
      });
      video.addEventListener("pause", () => {
        if (video.paused && playing && !video.ended && !video.seeking && video.currentTime < video.duration - 0.04) {
          state.userPaused = true;
          pause();
        }
      });
    }
    panel.querySelector(".transfer-transport").hidden = false;
    paint(0);
    observePlayback(panel, state);
  }
}

const copyCitation = document.getElementById("copy-citation");
if (copyCitation) {
  const code = document.getElementById("bibtex");
  const status = document.getElementById("citation-status");
  copyCitation.hidden = false;
  copyCitation.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(code.textContent.trim() + "\n");
      status.textContent = "BibTeX copied.";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = "Citation selected. Copy it with Ctrl+C or Command+C.";
    }
  });
}
