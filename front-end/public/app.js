(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);

  const state = {
    devices: new Map(),  
    selectedId: null,
    follow: false,
    sound: false,
    events: [],
    eventFilter: "all",
    alertCount: 0,
    msgTimestamps: [],
    accelHistory: [],    
    playback: null,       
  };

  const map = L.map("map", { zoomControl: true, attributionControl: true })
    .setView([35.6892, 51.389], 5);
  L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
    attribution: '© OpenStreetMap · CARTO',
    subdomains: "abcd", maxZoom: 20,
  }).addTo(map);

  const markers = new Map();   
  const historyLayer = L.layerGroup().addTo(map);
  const playbackLayer = L.layerGroup().addTo(map);

  function makeIcon(status, label) {
    return L.divIcon({
      className: "",
      html: `<div class="device-marker ${status}"><span class="label">${label}</span></div>`,
      iconSize: [22, 22], iconAnchor: [11, 11],
    });
  }

  function updateMarker(dev) {
    const live = dev.live || {};
    const loc = live.location || {};
    if (!loc.valid || loc.latitude == null) return;
    const pos = [loc.latitude, loc.longitude];
    const status = live._offline ? "offline" : (live.motion?.isMoving ? "moving" : "online");
    let m = markers.get(dev.device_id);
    if (!m) {
      const marker = L.marker(pos, { icon: makeIcon(status, dev.device_id) }).addTo(map);
      const trail = L.polyline([pos], { color: "#22d3ee", weight: 2, opacity: 0.65, dashArray: "4,6" }).addTo(map);
      marker.on("click", () => selectDevice(dev.device_id));
      m = { marker, trail, points: [pos] };
      markers.set(dev.device_id, m);
      if (markers.size === 1) map.setView(pos, 15);
    } else {
      m.marker.setLatLng(pos);
      m.marker.setIcon(makeIcon(status, dev.device_id));
      m.points.push(pos);
      if (m.points.length > 200) m.points.shift();
      m.trail.setLatLngs(m.points);
    }
    if (state.follow && state.selectedId === dev.device_id) {
      map.panTo(pos, { animate: true });
    }
  }

  let ws, wsRetry = 0;
  function connectWS() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    setConn("connecting");
    ws.onopen = () => { setConn("connected"); wsRetry = 0; };
    ws.onclose = () => {
      setConn("disconnected");
      wsRetry = Math.min(wsRetry + 1, 6);
      setTimeout(connectWS, 500 * 2 ** wsRetry);
    };
    ws.onerror = () => ws.close();
    ws.onmessage = (e) => {
      try { handleMsg(JSON.parse(e.data)); } catch {}
    };
  }
  function setConn(s) {
    const el = $("#conn"); el.className = "conn " + s;
    $("#conn-text").textContent = { connecting: "در حال اتصال…", connected: "متصل", disconnected: "قطع" }[s];
  }

  function handleMsg(m) {
    if (m.kind === "snapshot") {
      for (const d of m.devices) mergeLive(d.id, d.state);
    } else if (m.kind === "telemetry") {
      mergeLive(m.device.deviceId, m.device);
      countMsg();
    } else if (m.kind === "offline") {
      const dev = state.devices.get(m.deviceId);
      if (dev && dev.live) { dev.live._offline = true; render(); }
    } else if (m.kind === "event") {
      addEvent(m.event, true);
    }
  }

  function mergeLive(id, live) {
    let dev = state.devices.get(id);
    if (!dev) { dev = { device_id: id, live: null }; state.devices.set(id, dev); }
    dev.live = live;
    updateMarker(dev);
    render();
    if (state.selectedId === id) renderTelemetry(dev);
  }

  async function loadInitial() {
    try {
      const r = await fetch("/api/devices");
      const j = await r.json();
      for (const d of j.devices) {
        state.devices.set(d.device_id, d);
        updateMarker(d);
      }
    } catch {}
    try {
      const r = await fetch("/api/events?limit=100");
      const j = await r.json();
      for (const e of j.events.reverse()) addEvent(e, false);
    } catch {}
    render();
  }

  function render() {
    let online = 0, moving = 0;
    for (const d of state.devices.values()) {
      const l = d.live;
      if (l && !l._offline) online++;
      if (l && !l._offline && l.motion?.isMoving) moving++;
    }
    $("#stat-total").textContent = state.devices.size;
    $("#stat-online").textContent = online;
    $("#stat-moving").textContent = moving;
    $("#stat-alerts").textContent = state.alertCount;

    const q = ($("#search").value || "").toLowerCase();
    const list = $("#devices-list");
    const items = Array.from(state.devices.values())
      .filter((d) => !q || d.device_id.toLowerCase().includes(q))
      .sort((a, b) => (b.live?._receivedAt || 0) - (a.live?._receivedAt || 0));
    if (items.length === 0) {
      list.innerHTML = `<div class="empty">هنوز دستگاهی متصل نشده…</div>`;
    } else {
      list.innerHTML = items.map(deviceCardHtml).join("");
      list.querySelectorAll(".dev-card").forEach((c) =>
        c.addEventListener("click", () => selectDevice(c.dataset.id))
      );
    }
  }

  function deviceCardHtml(d) {
    const l = d.live || {};
    const off = l._offline || !l._receivedAt;
    const moving = !off && l.motion?.isMoving;
    const status = off ? "offline" : (moving ? "moving" : "online");
    const battery = l.battery ?? d.last_battery;
    const signal = l.signal ?? d.last_signal;
    const speed = l.location?.speed;
    const sigBars = Math.max(0, Math.min(4, Math.round((signal ?? 0) / 25)));
    const bars = Array.from({length: 4}, (_,i) => `<i class="${i < sigBars ? 'on':''}"></i>`).join("");
    return `
      <div class="dev-card ${status} ${state.selectedId === d.device_id ? 'active':''}" data-id="${d.device_id}">
        <div class="dc-head">
          <div class="dc-name">${d.device_id}</div>
          <div class="dc-status">${status}</div>
        </div>
        <div class="dc-meta">
          <span>🔋 <b>${battery != null ? battery + "%" : "—"}</b></span>
          <span>📶 <b>${signal != null ? signal : "—"}</b></span>
          <span>🚀 <b>${speed != null ? speed.toFixed(1) : "—"}</b></span>
        </div>
        <div class="dc-bars">${bars}</div>
      </div>`;
  }

  function selectDevice(id) {
    state.selectedId = id;
    state.accelHistory = [];
    const d = state.devices.get(id);
    if (d) renderTelemetry(d);
    render();
    if (d?.live?.location?.valid) {
      map.setView([d.live.location.latitude, d.live.location.longitude], 16, { animate: true });
    }
  }

  const gauges = {
    battery: { el: $("#g-battery"), circle: $$(".gauge[data-kind=battery] .g-fg")[0], max: 100 },
    signal:  { el: $("#g-signal"),  circle: $$(".gauge[data-kind=signal] .g-fg")[0],  max: 100 },
    speed:   { el: $("#g-speed"),   circle: $$(".gauge[data-kind=speed] .g-fg")[0],   max: 120 },
    temp:    { el: $("#g-temp"),    circle: $$(".gauge[data-kind=temp] .g-fg")[0],    max: 60 },
  };
  function setGauge(kind, v, display) {
    const g = gauges[kind];
    g.el.textContent = display;
    const pct = v == null ? 0 : Math.max(0, Math.min(1, v / g.max));
    g.circle.style.strokeDashoffset = 264 * (1 - pct);
  }

  function renderTelemetry(d) {
    const l = d.live || {};
    const loc = l.location || {};
    const mo = l.motion || {};
    const off = l._offline;
    $("#tel-device-name").textContent = d.device_id;
    const status = off ? "offline" : (mo.isMoving ? "moving" : "online");
    const statusEl = $("#tel-status");
    statusEl.textContent = status.toUpperCase();
    statusEl.className = "pill " + status;

    setGauge("battery", l.battery, l.battery != null ? l.battery.toFixed(0) : "—");
    setGauge("signal",  l.signal,  l.signal  != null ? l.signal.toFixed(0)  : "—");
    setGauge("speed",   loc.speed, loc.speed != null ? loc.speed.toFixed(1) : "—");
    setGauge("temp",    mo.temperature, mo.temperature != null ? mo.temperature.toFixed(1) : "—");

    const ax = mo.accelX ?? 0, ay = mo.accelY ?? 0, az = mo.accelZ ?? 9.8;
    const roll = Math.atan2(ax, az) * 180 / Math.PI;
    const pitch = Math.atan2(ay, Math.sqrt(ax*ax + az*az)) * 180 / Math.PI;
    const h = $("#horizon");
    h.style.transform = `rotate(${-roll}deg) translateY(${Math.max(-40, Math.min(40, pitch))}%)`;

    $("#m-ax").textContent = fmt(mo.accelX);
    $("#m-ay").textContent = fmt(mo.accelY);
    $("#m-az").textContent = fmt(mo.accelZ);
    $("#m-am").textContent = fmt(mo.accelMagnitude);
    $("#m-gx").textContent = fmt(mo.gyroX);
    $("#m-gy").textContent = fmt(mo.gyroY);
    $("#m-gz").textContent = fmt(mo.gyroZ);
    $("#m-gm").textContent = fmt(mo.gyroMagnitude);

    $("#i-lat").textContent = loc.latitude?.toFixed(6) ?? "—";
    $("#i-lon").textContent = loc.longitude?.toFixed(6) ?? "—";
    $("#i-alt").textContent = loc.altitude != null ? loc.altitude.toFixed(1) + " m" : "—";
    $("#i-sat").textContent = loc.satellites ?? "—";
    $("#i-fix").textContent = l.gpsFixed ? "YES" : (loc.valid ? "PARTIAL" : "NO");
    $("#i-ts").textContent  = l._receivedAt ? new Date(l._receivedAt).toLocaleTimeString("fa-IR") : "—";

    if (mo.accelX != null) {
      state.accelHistory.push({ x: mo.accelX, y: mo.accelY, z: mo.accelZ });
      if (state.accelHistory.length > 60) state.accelHistory.shift();
      updateChart();
    }
  }
  const fmt = (v) => (v == null ? "—" : (+v).toFixed(2));

  let chart;
  function initChart() {
    const ctx = $("#chart-accel").getContext("2d");
    chart = new Chart(ctx, {
      type: "line",
      data: {
        labels: Array.from({length: 60}, (_, i) => i),
        datasets: [
          { label: "X", data: [], borderColor: "#f43f5e", backgroundColor: "rgba(244,63,94,0.1)", tension: 0.35, pointRadius: 0, borderWidth: 2, fill: true },
          { label: "Y", data: [], borderColor: "#a3e635", backgroundColor: "rgba(163,230,53,0.1)", tension: 0.35, pointRadius: 0, borderWidth: 2, fill: true },
          { label: "Z", data: [], borderColor: "#22d3ee", backgroundColor: "rgba(34,211,238,0.1)", tension: 0.35, pointRadius: 0, borderWidth: 2, fill: true },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { color: "#8892a8", font: { size: 10 }, boxWidth: 10 } } },
        scales: {
          x: { display: false },
          y: { grid: { color: "rgba(255,255,255,0.04)" }, ticks: { color: "#5a6377", font: { size: 9 } } },
        },
      },
    });
  }
  function updateChart() {
    if (!chart) return;
    const h = state.accelHistory;
    chart.data.datasets[0].data = h.map((p) => p.x);
    chart.data.datasets[1].data = h.map((p) => p.y);
    chart.data.datasets[2].data = h.map((p) => p.z);
    chart.update("none");
  }

  function addEvent(ev, isLive) {
    state.events.unshift(ev);
    if (state.events.length > 200) state.events.pop();
    if (ev.severity === "warn" || ev.severity === "error") state.alertCount++;
    renderEvents();
    render();
    if (isLive) {
      toast(ev);
      if (state.sound && (ev.severity === "warn" || ev.severity === "error")) beep();
    }
  }
  function renderEvents() {
    const list = $("#events-list");
    const f = state.eventFilter;
    const items = state.events.filter((e) => f === "all" || e.severity === f);
    if (items.length === 0) { list.innerHTML = `<div class="empty">هنوز رویدادی ثبت نشده…</div>`; return; }
    list.innerHTML = items.slice(0, 60).map((e) => `
      <div class="event ${e.severity}">
        <div class="bar"></div>
        <div class="ev-body">
          <div class="ev-msg">${escapeHtml(e.message || e.type)}</div>
          <div class="ev-meta">${e.device_id} · ${e.type}</div>
        </div>
        <div class="ev-time">${new Date(e.ts).toLocaleTimeString("fa-IR")}</div>
      </div>`).join("");
  }
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));

  function toast(ev) {
    const el = document.createElement("div");
    el.className = "toast " + (ev.severity || "info");
    el.innerHTML = `<div class="t-title">${escapeHtml(ev.device_id)} — ${escapeHtml(ev.type)}</div><div class="t-body">${escapeHtml(ev.message || "")}</div>`;
    $("#toasts").appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; el.style.transform = "translateY(20px)"; el.style.transition = "0.3s"; }, 3500);
    setTimeout(() => el.remove(), 4000);
  }
  let audioCtx;
  function beep() {
    try {
      audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 880; o.type = "sine";
      g.gain.value = 0.05;
      o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + 0.12);
    } catch {}
  }

  function countMsg() {
    const now = Date.now();
    state.msgTimestamps.push(now);
    while (state.msgTimestamps.length && state.msgTimestamps[0] < now - 60_000) state.msgTimestamps.shift();
    $("#stat-mpm").textContent = state.msgTimestamps.length;
  }
  setInterval(() => {
    const now = Date.now();
    while (state.msgTimestamps.length && state.msgTimestamps[0] < now - 60_000) state.msgTimestamps.shift();
    $("#stat-mpm").textContent = state.msgTimestamps.length;
  }, 5000);

  async function loadHistory() {
    if (!state.selectedId) return;
    const r = await fetch(`/api/devices/${state.selectedId}/locations?limit=500`);
    const j = await r.json();
    const pts = j.locations.filter((l) => l.valid && l.latitude != null).reverse();
    historyLayer.clearLayers();
    playbackLayer.clearLayers();
    if (pts.length < 2) { alert("داده‌ی کافی برای مسیر وجود ندارد"); return; }
    const latlngs = pts.map((p) => [p.latitude, p.longitude]);
    L.polyline(latlngs, { color: "#a78bfa", weight: 3, opacity: 0.7 }).addTo(historyLayer);
    L.circleMarker(latlngs[0], { radius: 6, color: "#a3e635", fillColor: "#a3e635", fillOpacity: 0.8 }).bindTooltip("شروع").addTo(historyLayer);
    L.circleMarker(latlngs[latlngs.length-1], { radius: 6, color: "#f43f5e", fillColor: "#f43f5e", fillOpacity: 0.8 }).bindTooltip("پایان").addTo(historyLayer);
    map.fitBounds(L.latLngBounds(latlngs).pad(0.15));

    state.playback = { locations: pts, idx: pts.length - 1, playing: false, timer: null };
    $("#playback").hidden = false;
    $("#pb-slider").max = pts.length - 1;
    $("#pb-slider").value = pts.length - 1;
    updatePlaybackUI();
  }
  function updatePlaybackUI() {
    if (!state.playback) return;
    const p = state.playback.locations[state.playback.idx];
    if (!p) return;
    $("#pb-time").textContent = new Date(p.ts).toLocaleString("fa-IR");
    playbackLayer.clearLayers();
    L.circleMarker([p.latitude, p.longitude], {
      radius: 10, color: "#22d3ee", fillColor: "#22d3ee", fillOpacity: 0.6, weight: 3,
    }).addTo(playbackLayer);
  }
  $("#pb-slider").addEventListener("input", (e) => {
    if (!state.playback) return;
    state.playback.idx = +e.target.value;
    updatePlaybackUI();
  });
  $("#pb-play").addEventListener("click", () => {
    if (!state.playback) return;
    if (state.playback.playing) { clearInterval(state.playback.timer); state.playback.playing = false; $("#pb-play").textContent = "▶"; return; }
    state.playback.playing = true; $("#pb-play").textContent = "⏸";
    state.playback.timer = setInterval(() => {
      state.playback.idx = (state.playback.idx + 1) % state.playback.locations.length;
      $("#pb-slider").value = state.playback.idx;
      updatePlaybackUI();
    }, 200);
  });
  $("#pb-close").addEventListener("click", () => {
    if (state.playback?.timer) clearInterval(state.playback.timer);
    state.playback = null; $("#playback").hidden = true;
    historyLayer.clearLayers(); playbackLayer.clearLayers();
  });

  $("#search").addEventListener("input", render);
  $$(".chip").forEach((c) => c.addEventListener("click", () => {
    $$(".chip").forEach((x) => x.classList.remove("active"));
    c.classList.add("active");
    state.eventFilter = c.dataset.f;
    renderEvents();
  }));
  $("#btn-sound").addEventListener("click", (e) => {
    state.sound = !state.sound;
    e.currentTarget.classList.toggle("active", state.sound);
  });
  $("#btn-follow").addEventListener("click", (e) => {
    state.follow = !state.follow;
    e.currentTarget.classList.toggle("active", state.follow);
  });
  $("#btn-fullscreen").addEventListener("click", (e) => {
    document.body.classList.toggle("map-full");
    e.currentTarget.classList.toggle("active");
    setTimeout(() => map.invalidateSize(), 300);
  });
  $("#btn-history").addEventListener("click", loadHistory);
  $("#btn-center").addEventListener("click", () => {
    const d = state.devices.get(state.selectedId);
    if (d?.live?.location?.valid) map.setView([d.live.location.latitude, d.live.location.longitude], 17, { animate: true });
  });

  initChart();
  connectWS();
  loadInitial();
})();
