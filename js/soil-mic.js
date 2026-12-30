// The microphone for Streetview Voice Memos: opening it (the one picked in the lobby's test), hearing whether a voice
// comes through, the level meter, and the lobby's microphone test. The test listens and records with the same code as
// the game, so what works there works in a round. window.SoilMic.
window.SoilMic = window.SoilMic || (function () {
  "use strict";
  var KEY = "soilguessr-mic";
  var live = [], epoch = 0;                              // the open microphones, so leaving the page lets go of them
  function chosen() { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function choose(id) { try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch (e) {} }

  // ---------- opening and closing ----------
  // the microphone picked in the test; the device's own default when none was picked, or when that one is gone
  function open() {
    var md = navigator.mediaDevices, at = epoch, id = chosen();
    if (!md || !md.getUserMedia) return Promise.reject(new Error("no microphone support"));
    var ask = function (dev) {
      var a = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
      if (dev) a.deviceId = { exact: dev };
      return md.getUserMedia({ audio: a });
    };
    var got = !id ? ask() : ask(id).catch(function (e) {
      if (/Overconstrained|NotFound|NotReadable/.test(String(e && e.name))) return ask();
      throw e;
    });
    return got.then(function (s) {
      if (at !== epoch) { s.getTracks().forEach(function (t) { t.stop(); }); throw new Error("The page was left."); }
      live.push(s); return s;
    });
  }
  function close(s) {
    if (!s) return;
    s.getTracks().forEach(function (t) { t.stop(); });
    live = live.filter(function (x) { return x !== s; });
  }
  // every microphone this page opened (js/route.js calls it when another page is written in)
  function closeAll() { epoch++; endTest(); live.slice().forEach(close); }

  // ---------- hearing ----------
  // Listens to an open microphone and calls on(h) for every frame drawn:
  //   h.db       how loud it is right now, in dB (-100 to 0)
  //   h.state    "voice"    a voice (or another clear sound) came through in the last 4 seconds
  //              "still"    the microphone works, but nobody is talking
  //              "nothing"  no sound comes through at all: the wrong microphone, or a mute switch
  //              "muted"    the device or another app took the sound away
  //              "ended"    unplugged, or stopped by the browser
  //              "asleep"   the browser keeps this page's sound asleep until it's tapped, so there's no telling
  //   h.heard    a voice came through at least once
  //   h.soundMs  how long ago the last sound was; h.deadMs how long nothing at all has come through
  // Time only counts while it can really listen, so a hidden tab or a sleeping page never looks like a silent microphone.
  var CLEAR = -50, LOUD = -30, FAINT = -66, OVER = 9, GONE = -78;
  function listen(stream, on) {
    var AC = window.AudioContext || window.webkitAudioContext, track = stream.getAudioTracks()[0];
    var A = null, src = null, an = null, zero = null, buf = null, bytes = null, stopped = false, raf = 0;
    var last = 0, active = 0, askedAt = 0, floor = null, first = [], run = 0, heard = false, lastVoice = 0, lastSound = 0, lastAlive = 0;
    // a page's sound can start asleep (nobody has clicked it yet, or it was refreshed): keep waking it
    function wakeUp() { if (A && !stopped && A.state !== "running" && A.state !== "closed") { try { var p = A.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) {} } }
    try {
      A = new AC(); an = A.createAnalyser(); an.fftSize = 2048;
      src = A.createMediaStreamSource(stream); src.connect(an);
      // some browsers only run what reaches the speakers: it goes there at zero volume
      zero = A.createGain(); zero.gain.value = 0; an.connect(zero); zero.connect(A.destination);
      if (an.getFloatTimeDomainData) buf = new Float32Array(an.fftSize); else bytes = new Uint8Array(an.fftSize);
      A.onstatechange = wakeUp; wakeUp();
    } catch (e) { an = null; }
    var TAPS = ["pointerdown", "touchend", "keydown"];
    TAPS.forEach(function (ev) { window.addEventListener(ev, wakeUp, true); });

    function level() {
      var n = an.fftSize, i, v, sum = 0, sq = 0;
      if (buf) { an.getFloatTimeDomainData(buf); for (i = 0; i < n; i++) { v = buf[i]; sum += v; sq += v * v; } }
      else { an.getByteTimeDomainData(bytes); for (i = 0; i < n; i++) { v = (bytes[i] - 128) / 128; sum += v; sq += v * v; } }
      var p = sq / n - (sum / n) * (sum / n);            // a cheap microphone's constant offset isn't sound
      return p > 1e-10 ? 10 * Math.log10(p) : -100;
    }
    function tick() {
      if (stopped) return;
      raf = requestAnimationFrame(tick);
      var t = performance.now(), dt = last ? Math.min(300, t - last) : 0; last = t;   // (a phone may draw only a few times a second)
      var up = !!an && A.state === "running", db = up ? level() : -100;
      if (!up && t - askedAt > 1000) { askedAt = t; wakeUp(); }
      if (up) {
        active += dt;
        if (db > GONE) lastAlive = active;
        if (active < 400) first.push(db);                // a microphone can pop as it opens: only the room's level is taken
        else {
          // the room's own level: it drops at once and creeps up 3 dB a second, so a fan counts as the room and a voice stands out
          if (floor === null) { first.sort(function (a, b) { return a - b; }); floor = Math.max(-72, Math.min(-35, first.length ? first[Math.floor(first.length * 0.3)] : -60)); }
          floor = db < floor ? Math.max(-72, floor + (db - floor) * 0.25) : Math.min(-35, floor + dt * 0.003);
          var voice = db > LOUD || (db > FAINT && db > floor + OVER);
          if (voice || db > CLEAR) lastSound = active;
          run = voice ? Math.min(400, run + Math.min(dt, 60)) : Math.max(0, run - dt / 2);
          if (run > 100) { heard = true; lastVoice = active; }   // longer than a click
        }
      }
      var state = !track || track.readyState === "ended" ? "ended" : track.muted ? "muted" : !up ? "asleep"
        : heard && active - lastVoice < 4000 ? "voice" : active - lastAlive > 2500 ? "nothing" : "still";
      try { on({ db: db, state: state, heard: heard, soundMs: active - lastSound, deadMs: active - lastAlive, ms: active }); } catch (e) { console.error(e); }
    }
    raf = requestAnimationFrame(tick);
    return {
      stop: function () {
        if (stopped) return; stopped = true;
        cancelAnimationFrame(raf);
        TAPS.forEach(function (ev) { window.removeEventListener(ev, wakeUp, true); });
        try { if (src) src.disconnect(); if (A) { A.onstatechange = null; A.close(); } } catch (e) {}
      },
      audio: A
    };
  }
  // what to tell someone who is recording, or "" when all is well
  function warning(h) {
    if (h.state === "ended") return "Your microphone was disconnected.";
    if (h.state === "muted") return "Your microphone is muted: check its switch.";
    if (h.state === "asleep") return "";
    if (!h.heard) return h.soundMs < 4000 ? "" : h.state === "nothing" ? "No sound from your microphone: check its mute switch." : "Can't hear you: speak up, or check your microphone.";
    return h.state === "nothing" && h.deadMs > 7000 ? "Can't hear you any more: is your microphone muted?" : "";
  }

  // ---------- the level meter ----------
  // A scrolling strip of bars, newest on the right: how loud each moment was (green, then amber, then red when it's very
  // loud), on a dB scale, with a peak line that falls back slowly; all red when something is wrong. Returns draw(h, bad).
  var LO = -60, HI = -6;
  function lvlOf(db) { return Math.max(0, Math.min(1, (db - LO) / (HI - LO))); }
  function meter(cv) {
    var hist = [], peak = 0, last = 0;
    return function (h, bad) {
      var lvl = lvlOf(h.db), t = performance.now();
      if (t - last > 33) { last = t; hist.push(lvl); }
      peak = Math.max(lvl, peak - 0.008);
      var dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
      if (!W || !H) return lvl;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      var g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      var L = 26, R = 4, T = 14, B = 4, PW = W - L - R, PH = H - T - B, yOf = function (db) { return T + PH * (1 - (db - LO) / (HI - LO)); };
      g.font = "9px system-ui, sans-serif"; g.textAlign = "right"; g.textBaseline = "middle";
      [-10, -20, -30, -40, -50].forEach(function (db) {
        var gy = Math.round(yOf(db)) + 0.5;
        g.fillStyle = "rgba(255,255,255,.14)"; g.fillRect(L, gy, PW, 1);
        g.fillStyle = "rgba(255,255,255,.6)"; g.fillText(String(db), L - 4, gy);
      });
      var BW = 3, GAP = 1, n = Math.floor(PW / (BW + GAP));
      if (hist.length > n) hist.splice(0, hist.length - n);
      for (var b = 0; b < hist.length; b++) {
        var v = hist[b], bh = Math.max(2, v * PH);
        g.fillStyle = bad ? "#d93a3a" : v > 0.88 ? "#e03131" : v > 0.68 ? "#f0b429" : "#2f9e44";
        g.globalAlpha = 0.45 + 0.55 * (b / Math.max(1, hist.length - 1));   // older bars fade
        g.fillRect(L + (n - hist.length + b) * (BW + GAP), T + PH - bh, BW, bh);
      }
      g.globalAlpha = 1;
      if (!bad && peak > 0) { g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(L, Math.round(T + PH * (1 - peak)), PW, 1); }
      // along the top: how loud now, and the peak
      g.textBaseline = "top"; g.font = "600 10px system-ui, sans-serif";
      g.textAlign = "left"; g.fillStyle = "#fff"; g.fillText((h.db <= LO ? "-\u221e" : Math.round(h.db)) + " dB", L, 1);
      g.textAlign = "right"; g.fillStyle = "rgba(255,255,255,.7)"; g.fillText("peak " + (peak > 0 ? Math.round(peak * (HI - LO) + LO) : "-\u221e") + " dB", W - R, 1);
      g.textAlign = "left"; g.fillStyle = "rgba(255,255,255,.45)"; g.font = "9px system-ui, sans-serif"; g.fillText("dB", 3, 1);
      return lvl;
    };
  }

  // ---------- speech to text while recording ----------
  // Only in Chrome and Edge on a computer. Phones, tablets and Safari give the microphone to one listener at a time, so
  // there it would silence the recording: those memos get their words from the player's Transcribe button instead.
  function liveText() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition, ua = navigator.userAgent;
    var small = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
    var safari = /Safari\//.test(ua) && !/Chrom(e|ium)\/|Edg/.test(ua);
    return SR && !small && !safari ? SR : null;
  }

  // ---------- why it didn't open, and what to do about it ----------
  function why(e) {
    var n = String((e && e.name) || ""), m = String((e && e.message) || e || ""), ua = navigator.userAgent;
    if (n === "NotAllowedError" || n === "SecurityError" || /denied|permission/i.test(m)) {
      if (/by system/i.test(m)) return "Your " + (/Android|iPhone|iPad/.test(ua) ? "phone" : "computer") + " blocks the microphone for this browser. Allow it in the system's privacy settings, under Microphone.";
      return "The microphone is blocked for soilguessr.com. " + (/iPhone|iPad|iPod/.test(ua) ? "Tap the icon beside the address, then Website Settings, and set Microphone to Allow."
        : "Click the icon left of the address and allow Microphone.");
    }
    if (n === "NotFoundError" || n === "OverconstrainedError") return "No microphone found on this device. Plug one in.";
    if (n === "NotReadableError" || n === "AbortError") return "The microphone couldn't start. Another app may be using it: close that app.";
    if (/no microphone support/.test(m)) return "This browser can't use a microphone here.";
    return "Couldn't use the microphone" + (m ? ": " + m : ".");
  }

  // ---------- the lobby's test ----------
  // box: the lobby's own markup (voicememo.html, #micTest), which stays put while the lobby around it is redrawn.
  // Test microphone opens it and shows the level and whether a voice comes through; the menu switches to another
  // microphone (kept for the game); Record 3 seconds plays a take back, made and checked the way the game does it.
  var running = null;
  function endTest() { if (running) running(); }
  function test(box) {
    if (!box || box.dataset.ready) return; box.dataset.ready = "1";
    var q = function (c) { return box.querySelector(c); };
    var go = q(".mt-go"), body = q(".mt-body"), pick = q(".mt-pick"), rec = q(".mt-rec"), out = q(".mt-say"), cv = q("canvas"), au = null;
    var stream = null, ear = null, recording = false, worked = false, note = null, offAt = 0, turn = 0;
    function tell(text, tone) { if (out.textContent !== text) out.textContent = text; out.dataset.tone = tone || ""; out.hidden = !text; }
    function let_go() { if (ear) { ear.stop(); ear = null; } if (stream) { close(stream); stream = null; } if (au) { try { au.pause(); } catch (e) {} au = null; } recording = false; }
    function stop() {
      turn++; let_go(); clearTimeout(offAt); running = null;
      body.hidden = true; box.classList.remove("on"); go.textContent = worked ? "Test again" : "Test microphone"; go.disabled = false;
      rec.disabled = false; rec.textContent = "Record 3 seconds and play it back"; note = null;
      tell(worked ? "Your microphone works." : "", worked ? "good" : "");
    }
    function verdict(h) {
      if (h.heard && h.state !== "muted" && h.state !== "ended" && !(h.state === "nothing" && h.deadMs > 7000)) { worked = true; return ["We can hear you. Your microphone works.", "good"]; }
      if (h.state === "ended") return ["That microphone was disconnected. Pick another one.", "bad"];
      if (h.state === "muted") return ["Your microphone is muted. Check the switch on your headset or laptop.", "bad"];
      if (h.state === "asleep") return ["Tap anywhere on the page to start the level.", ""];
      if (h.state === "nothing" && h.deadMs > 3000) return ["No sound at all. Check the mute switch, or pick another microphone.", "bad"];
      if (h.ms > 7000) return ["It's on, but we can't hear you. Speak up, move closer, or pick another microphone.", "bad"];
      return ["Say something\u2026", ""];
    }
    function fill() {
      if (!navigator.mediaDevices.enumerateDevices) return;
      navigator.mediaDevices.enumerateDevices().then(function (list) {
        if (!stream) return;
        var mics = list.filter(function (d) { return d.kind === "audioinput" && d.deviceId && d.deviceId !== "communications"; });
        var st = stream.getAudioTracks()[0], now = (st && st.getSettings && st.getSettings().deviceId) || "";
        pick.textContent = "";
        var add = function (v, t) { var o = document.createElement("option"); o.value = v; o.textContent = t; pick.appendChild(o); };
        if (!mics.some(function (d) { return d.deviceId === "default"; })) add("", "This device's default");
        mics.forEach(function (d, i) { add(d.deviceId === "default" ? "" : d.deviceId, d.label || "Microphone " + (i + 1)); });
        var want = chosen();
        pick.value = want && (!now || want === now) ? want : "";
        pick.hidden = mics.length < 2;
      }).catch(function () {});
    }
    function start() {
      var mine = ++turn; let_go(); note = null;
      go.disabled = true; tell("", "");
      var slow = setTimeout(function () { if (mine === turn) tell("Your browser is asking for the microphone: press Allow.", ""); }, 700);
      return open().then(function (s) {
        clearTimeout(slow);
        if (mine !== turn) { close(s); return; }
        stream = s; running = stop; body.hidden = false; box.classList.add("on"); go.disabled = false; go.textContent = "Stop";
        var draw = meter(cv); tell("Say something\u2026", "");
        ear = listen(s, function (h) {
          var v = verdict(h), bad = v[1] === "bad";
          cv.parentNode.classList.toggle("quiet", bad); box.dataset.level = Math.round(100 * draw(h, bad)); box.dataset.state = h.state;
          if (note) tell(note[0], note[1]); else tell(v[0], v[1]);
        });
        fill();
        clearTimeout(offAt); offAt = setTimeout(stop, 90000);   // forgotten: the microphone doesn't stay open
      }, function (e) {
        clearTimeout(slow);
        if (mine !== turn) return;
        stop(); worked = false; go.textContent = "Test again"; tell(why(e), "bad");
      });
    }
    // three seconds through the same recorder as the game, checked and played back
    function take() {
      if (!stream || recording) return;
      var mr, parts = [], mine = turn, left = 3;
      try { mr = new MediaRecorder(stream); } catch (e) { note = ["This browser can't record sound. Try Chrome, Edge, Firefox or Safari.", "bad"]; return; }
      recording = true; rec.disabled = true; note = ["Recording: say a few words.", ""]; rec.textContent = "Recording\u2026 " + left;
      var count = setInterval(function () { if (--left > 0 && mine === turn) rec.textContent = "Recording\u2026 " + left; else clearInterval(count); }, 1000);
      mr.ondataavailable = function (e) { if (e.data && e.data.size) parts.push(e.data); };
      mr.onstop = function () {
        clearInterval(count); recording = false;
        if (mine !== turn) return;
        var blob = new Blob(parts, { type: mr.mimeType || "audio/webm" });
        rec.disabled = false; rec.textContent = "Record again";
        loudest(blob).then(function (db) {
          if (mine !== turn) return;
          if (!blob.size || (db !== null && db < -45)) { worked = false; note = ["The recording came out silent. Pick another microphone, or close apps that use this one.", "bad"]; return; }
          if (db !== null) worked = true;
          var url = URL.createObjectURL(blob); au = new Audio(url);
          au.onended = function () { URL.revokeObjectURL(url); if (mine === turn) note = ["That's how the others hear you.", "good"]; };
          note = ["Playing it back\u2026", ""];
          au.play().catch(function () { note = ["The recording works.", "good"]; });
        });
      };
      mr.start(250); setTimeout(function () { try { if (mr.state !== "inactive") mr.stop(); } catch (e) {} }, 3000);
    }
    go.addEventListener("click", function () { if (stream) stop(); else start(); });
    pick.addEventListener("change", function () { choose(pick.value); worked = false; start(); });
    rec.addEventListener("click", take);
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener("devicechange", function () { if (stream && box.isConnected) fill(); });
  }
  // the loudest moment of a recording in dB, or null when this browser can't open it
  function loudest(blob) {
    var AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AC || !blob.size) return Promise.resolve(null);
    return new Promise(function (ok) {
      var fr = new FileReader();
      fr.onerror = function () { ok(null); };
      fr.onload = function () {
        try {
          var p = new AC(1, 1, 48000).decodeAudioData(fr.result, function (a) {
            var top = 0;
            for (var c = 0; c < a.numberOfChannels; c++) { var d = a.getChannelData(c); for (var i = 0; i < d.length; i++) { var v = Math.abs(d[i]); if (v > top) top = v; } }
            ok(top > 0 ? 20 * Math.log10(top) : -100);
          }, function () { ok(null); });
          if (p && p.catch) p.catch(function () { ok(null); });
        } catch (e) { ok(null); }
      };
      fr.readAsArrayBuffer(blob);
    });
  }

  return { open: open, close: close, closeAll: closeAll, chosen: chosen, listen: listen, warning: warning, meter: meter, liveText: liveText, why: why, test: test, endTest: endTest };
})();
