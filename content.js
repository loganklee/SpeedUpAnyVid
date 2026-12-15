(() => {
  const FAST_RATE = 2;

  let activeVideo = null;
  let originalRate = 1;
  let isHolding = false;
  let badge = null;
  let badgeFrame = 0;

  function findAllVideos(root) {
    const videos = [];
    try {
      root.querySelectorAll("video").forEach((v) => videos.push(v));
      root.querySelectorAll("*").forEach((el) => {
        if (el.shadowRoot) {
          findAllVideos(el.shadowRoot).forEach((v) => videos.push(v));
        }
      });
    } catch (e) {}
    return videos;
  }

  function getTargetVideo() {
    const videos = [...new Set(findAllVideos(document))];

    if (videos.length === 0) return null;
    if (videos.length === 1) return videos[0];

    const playing = videos.filter((v) => !v.paused && !v.ended);
    if (playing.length === 1) return playing[0];

    const candidates = playing.length > 0 ? playing : videos;
    let best = null;
    let bestScore = -1;

    for (const v of candidates) {
      const rect = v.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;

      const visibleTop = Math.max(0, rect.top);
      const visibleBottom = Math.min(window.innerHeight, rect.bottom);
      const visibleLeft = Math.max(0, rect.left);
      const visibleRight = Math.min(window.innerWidth, rect.right);

      if (visibleBottom <= visibleTop || visibleRight <= visibleLeft) continue;

      const visibleArea =
        (visibleBottom - visibleTop) * (visibleRight - visibleLeft);
      const score = visibleArea / (rect.width * rect.height);

      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }

    return best || candidates[0];
  }

  function isTyping() {
    let el = document.activeElement;
    if (!el) return false;

    // Traverse into shadow root active elements
    while (el.shadowRoot && el.shadowRoot.activeElement) {
      el = el.shadowRoot.activeElement;
    }

    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
  }

  function isSpace(e) {
    return e.code === "Space" || e.key === " ";
  }

  function blockSpace(e) {
    if (!isHolding || !isSpace(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  // --- Speed indicator ---
  // Built with DOM/CSSOM calls only (no innerHTML or <style>), so it also works
  // on sites with a strict Content Security Policy or Trusted Types.
  function createBadge() {
    const el = document.createElement("div");
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = `
      all: initial;
      position: fixed;
      inset: 0 auto auto 0;
      z-index: 2147483647;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      border-radius: 999px;
      background: rgba(0, 0, 0, 0.6);
      color: #fff;
      font: 500 15px/1 Roboto, Arial, sans-serif;
      white-space: nowrap;
      pointer-events: none;
      user-select: none;
    `;

    const label = document.createElement("span");
    label.textContent = `${FAST_RATE}x`;

    const ns = "http://www.w3.org/2000/svg";
    const icon = document.createElementNS(ns, "svg");
    icon.setAttribute("viewBox", "0 0 20 12");
    icon.setAttribute("width", "20");
    icon.setAttribute("height", "12");
    const arrows = document.createElementNS(ns, "path");
    arrows.setAttribute("d", "M0 0l10 6-10 6zM10 0l10 6-10 6z");
    arrows.setAttribute("fill", "#fff");
    icon.append(arrows);

    el.append(label, icon);
    return el;
  }

  // Keep the badge at the top center of the visible part of the video
  function positionBadge() {
    if (!badge || !activeVideo) return;
    const rect = activeVideo.getBoundingClientRect();
    const top = Math.max(0, rect.top);
    const bottom = Math.min(window.innerHeight, rect.bottom);
    const left = Math.max(0, rect.left);
    const right = Math.min(window.innerWidth, rect.right);
    const visible = bottom > top && right > left;

    badge.style.visibility = visible ? "visible" : "hidden";
    if (visible) {
      const x = (left + right) / 2;
      const y = top + Math.min(48, (bottom - top) * 0.08);
      badge.style.transform = `translate(${x}px, ${y}px) translateX(-50%)`;
    }
    badgeFrame = requestAnimationFrame(positionBadge);
  }

  function showBadge() {
    hideBadge();
    badge = createBadge();
    document.documentElement.append(badge);
    // A popover renders in the top layer, so it stays visible in fullscreen
    try {
      badge.popover = "manual";
      badge.showPopover();
    } catch (e) {
      badge.removeAttribute("popover");
    }
    positionBadge();
  }

  function hideBadge() {
    cancelAnimationFrame(badgeFrame);
    if (badge) badge.remove();
    badge = null;
  }

  function stopHolding() {
    isHolding = false;
    if (activeVideo) {
      activeVideo.playbackRate = originalRate;
      activeVideo = null;
    }
    hideBadge();
  }

  // Keyup never arrives if focus leaves mid-hold (e.g. Alt+Tab), so end it here
  window.addEventListener("blur", () => {
    if (isHolding) stopHolding();
  });

  // Entering fullscreen mid-hold would cover the badge; put it back on top
  document.addEventListener("fullscreenchange", () => {
    if (isHolding) showBadge();
  });

  // Primary handler: intercept spacebar at window level (capture phase)
  window.addEventListener(
    "keydown",
    (e) => {
      if (!isSpace(e) || e.repeat || isTyping()) return;

      const video = getTargetVideo();
      if (!video) return;

      if (isHolding) stopHolding();

      isHolding = true;
      activeVideo = video;
      originalRate = video.playbackRate;
      video.playbackRate = FAST_RATE;
      showBadge();

      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true
  );

  window.addEventListener(
    "keyup",
    (e) => {
      if (!isSpace(e) || !isHolding) return;

      stopHolding();

      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true
  );

  // Block spacebar events at document/element level to prevent scroll and site handlers
  function addBlockers(target) {
    for (const event of ["keydown", "keyup", "keypress"]) {
      target.addEventListener(event, blockSpace, true);
    }
  }

  addBlockers(document);
  if (document.documentElement) addBlockers(document.documentElement);

  // Block on body once it exists
  const obs = new MutationObserver(() => {
    if (document.body) {
      addBlockers(document.body);
      obs.disconnect();
    }
  });
  obs.observe(document.documentElement || document, {
    childList: true,
    subtree: true,
  });

  // Prevent spacebar scroll while holding
  window.addEventListener(
    "scroll",
    (e) => {
      if (isHolding) e.preventDefault();
    },
    { capture: true, passive: false }
  );
})();
