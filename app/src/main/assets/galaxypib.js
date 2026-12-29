(function () {
  if (window.GalaxyPiB) {
    console.warn("[GalaxyPiB] Already loaded. Use GalaxyPiB.help()");
    return;
  }

  const VALID_ACTION_KEYS = ["fire", "fireGreen", "reload1", "reload2", "reload3"];
  const WS_URL_HINT = /mobstudio\.ru|6672/i;

  const state = {
    patched: false,
    running: false,
    sequenceBusy: false,
    greenArmed: true,
    greenCycleId: 0,
    greenShotsSent: 0,
    light: "unknown",
    learnPending: null,
    activeSocket: null,
    sockets: new Set(),
    socketListeners: new WeakMap(),
    clickCaptureSession: null,

    actions: {
      fire: null,
      fireGreen: null,
      reload1: null,
      reload2: null,
      reload3: null,
    },

    targetId: null,
    lastSeenAction: null,
    loopTimer: null,
    rewardTimer: null,
    hudTimer: null,
    applyFlashTimer: null,

    hudRoot: null,
    hudGear: null,
    hudDraft: null,
    hudMenuOpen: false,

    lastMenuClick: null,
    lastRewardCloseAt: 0,
    lastFireAt: 0,
    internalSendDepth: 0,

    cfg: {
      ammo: 1,
      useGreenLight: true,
      requireGreen: true,
      fireOnly: true,
      doubleTapEnabled: true,
      fireCooldownMs: 1600,
      fireDoubleTapMs: 280,
      strictAddViewLights: false,
      strictLightByTarget: true,
      autoLearnFromClicks: true,
      loopMs: 1100,
      delayReloadMs: 230,
      delaySecondFireMs: 520,
      autoCloseRewards: true,
      rewardPollMs: 450,
      rewardCooldownMs: 900,
      autoSolveCaptcha: true,
      captchaPollMs: 500,
      hudEnabled: true,
      verbose: true,
    },
  };


  // ===== GALAXYPIB LICENSE =====
  // Укажите полный HTTPS-адрес вашего check.php после загрузки на LiteHost.
  const LICENSE_API_URL = "https://bodkin.pluton-host.ru/check.php";
  const LICENSE_STORAGE_KEY = "galaxypib_license_v1";
  const licenseState = { valid: false, expires: null, key: "", timer: null, checking: false };

  function licenseRemainingText() {
    if (licenseState.expires === null) return "Бессрочная лицензия";
    const ms = Math.max(0, licenseState.expires * 1000 - Date.now());
    const total = Math.floor(ms / 1000);
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return `${days}д ${String(hours).padStart(2,"0")}:${String(minutes).padStart(2,"0")}:${String(seconds).padStart(2,"0")}`;
  }

  function licenseOverlay(message, showInput = false) {
    let el = document.getElementById("gpib-license-overlay");
    if (!el) {
      el = document.createElement("div");
      el.id = "gpib-license-overlay";
      el.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:rgba(5,8,16,.94);display:flex;align-items:center;justify-content:center;font:14px Arial,sans-serif;color:#fff;padding:20px;";
      document.documentElement.appendChild(el);
    }
    el.innerHTML = `
      <div style="width:min(420px,100%);background:#1d2638;border:1px solid #52617a;border-radius:16px;padding:24px;box-shadow:0 20px 70px #000;">
        <div style="font-size:22px;font-weight:700;margin-bottom:12px;">GalaxyPiB — лицензия</div>
        <div style="line-height:1.5;margin-bottom:16px;">${message}</div>
        ${showInput ? `<input id="gpib-license-key" placeholder="Введите лицензионный ключ" autocomplete="off" style="box-sizing:border-box;width:100%;padding:12px;border-radius:8px;border:1px solid #66758e;background:#111827;color:#fff;margin-bottom:10px;">
        <button id="gpib-license-activate" style="width:100%;padding:12px;border:0;border-radius:8px;background:#2585e8;color:white;font-weight:700;cursor:pointer;">Активировать</button>
        <div id="gpib-license-error" style="color:#ff8c8c;margin-top:10px;"></div>` : ""}
      </div>`;
    if (showInput) {
      const input=el.querySelector("#gpib-license-key");
      const btn=el.querySelector("#gpib-license-activate");
      btn.onclick=async()=>{
        const key=input.value.trim();
        if (!key) { el.querySelector("#gpib-license-error").textContent="Введите ключ."; return; }
        btn.disabled=true; btn.textContent="Проверка…";
        try {
          const result=await requestLicense(key);
          if (result.status==="valid") {
            saveLicense(key,result.expires);
            activateLicenseUi();
          } else {
            el.querySelector("#gpib-license-error").textContent =
              result.status==="expired" ? "Срок действия этой лицензии истёк." :
              result.status==="invalid" ? "Неверный лицензионный ключ." :
              "Не удалось проверить лицензию: "+result.status;
          }
        } catch(e) {
          el.querySelector("#gpib-license-error").textContent="Нет связи с сервером лицензий. Проверьте адрес сервера и интернет.";
        } finally { btn.disabled=false; btn.textContent="Активировать"; }
      };
      input.addEventListener("keydown",e=>{if(e.key==="Enter")btn.click();});
    }
    return el;
  }

  async function requestLicense(key) {
    if (LICENSE_API_URL.includes("YOUR-DOMAIN")) throw new Error("Set LICENSE_API_URL");
    const response=await fetch(LICENSE_API_URL,{
      method:"POST",
      headers:{"Content-Type":"application/x-www-form-urlencoded"},
      body:"key="+encodeURIComponent(key),
      cache:"no-store"
    });
    if (!response.ok && response.status!==200) throw new Error("HTTP "+response.status);
    return await response.json();
  }

  function saveLicense(key, expires) {
    licenseState.key=key;
    licenseState.expires=expires===null ? null : Number(expires);
    licenseState.valid=true;
    try { localStorage.setItem(LICENSE_STORAGE_KEY,JSON.stringify({key,expires:licenseState.expires})); } catch(e) {}
  }

  function expireLicense() {
    licenseState.valid=false;
    if (state.running) stop();
    if (licenseState.timer) clearInterval(licenseState.timer);
    licenseOverlay("Срок действия лицензии GalaxyPiB закончился. Функции расширения заблокированы. Для продолжения обратитесь за продлением лицензии.",false);
  }

  function activateLicenseUi() {
    const old=document.getElementById("gpib-license-overlay");
    if(old) old.remove();
    licenseState.valid=true;
    updateLicenseBadge();
    if(licenseState.timer) clearInterval(licenseState.timer);
    licenseState.timer=setInterval(()=>{
      if(licenseState.expires!==null && Date.now()>=licenseState.expires*1000) { expireLicense(); return; }
      updateLicenseBadge();
    },1000);
    if(!licenseState.refreshTimer) {
      licenseState.refreshTimer=setInterval(async()=>{
        if(!licenseState.valid || !licenseState.key) return;
        try {
          const r=await requestLicense(licenseState.key);
          if(r.status==="expired" || r.status==="invalid") expireLicense();
          else if(r.status==="valid") {
            licenseState.expires=r.expires===null ? null : Number(r.expires);
            try { localStorage.setItem(LICENSE_STORAGE_KEY,JSON.stringify({key:licenseState.key,expires:licenseState.expires})); } catch(e) {}
          }
        } catch(e) { /* Не отключаем уже активированную лицензию из-за краткого сбоя сети. */ }
      },300000);
    }
  }

  function updateLicenseBadge() {
    const value = licenseState.expires === null
      ? "БЕССРОЧНО"
      : licenseRemainingText();
    if (state.hudRoot && state.hudRoot.isConnected) {
      const licenseEl = state.hudRoot.querySelector('[data-v="license"]');
      if (licenseEl) licenseEl.textContent = value;
    }
    const oldBadge = document.getElementById("gpib-license-badge");
    if (oldBadge) oldBadge.remove();
  }

  async function initializeLicense() {
    licenseOverlay("Для запуска GalaxyPiB требуется действующая лицензия.",true);
    let saved=null;
    try { saved=JSON.parse(localStorage.getItem(LICENSE_STORAGE_KEY)||"null"); } catch(e) {}
    if(saved && saved.key) {
      try {
        const r=await requestLicense(saved.key);
        if(r.status==="valid") {
          saveLicense(saved.key,r.expires);
          activateLicenseUi();
          return;
        }
        if(r.status==="expired") {
          licenseState.key=saved.key; licenseState.expires=Number(r.expires);
          expireLicense(); return;
        }
      } catch(e) {
        // Не доверяем локальной копии как единственному источнику активации.
      }
    }
    licenseOverlay("Для запуска GalaxyPiB требуется действующая лицензия. Введите ключ для проверки на сервере.",true);
  }
  // ===== END LICENSE =====

  const nativeSend = WebSocket.prototype.send;

  function log(...args) {
    if (state.cfg.verbose) console.log("[GalaxyPiB]", ...args);
  }

  function warn(...args) {
    console.warn("[GalaxyPiB]", ...args);
  }

  function normalizeConfig(raw = {}) {
    const next = Object.assign({}, state.cfg, raw || {});
    next.ammo = Math.min(3, Math.max(1, Number(next.ammo) || 1));
    next.fireCooldownMs = Math.max(250, Number(next.fireCooldownMs) || 1600);
    next.fireDoubleTapMs = Math.max(0, Number(next.fireDoubleTapMs) || 0);
    next.doubleTapEnabled = next.doubleTapEnabled !== false;
    next.autoLearnFromClicks = next.autoLearnFromClicks !== false;
    next.autoSolveCaptcha = next.autoSolveCaptcha !== false;
    return next;
  }

  function normalize(text) {
    return String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
  }

  function containsAny(text, words) {
    const t = normalize(text);
    return words.some(w => t.includes(normalize(w)));
  }

  function readHudConfig() {
    if (!state.hudRoot) return {};

    const root = state.hudRoot;
    const ammoEl = root.querySelector('input[name="gpib-ammo"]:checked');
    const fireCooldownEl = root.querySelector('[data-k="fireCooldownMs"]');
    const fireDoubleTapEl = root.querySelector('[data-k="fireDoubleTapMs"]');

    return {
      ammo: ammoEl ? Number(ammoEl.value) : state.cfg.ammo,
      requireGreen: Boolean(root.querySelector('[data-k="requireGreen"]')?.checked),
      fireOnly: Boolean(root.querySelector('[data-k="fireOnly"]')?.checked),
      useGreenLight: Boolean(root.querySelector('[data-k="useGreenLight"]')?.checked),
      autoCloseRewards: Boolean(root.querySelector('[data-k="autoCloseRewards"]')?.checked),
      autoLearnFromClicks: Boolean(root.querySelector('[data-k="autoLearnFromClicks"]')?.checked),
      autoSolveCaptcha: Boolean(root.querySelector('[data-k="autoSolveCaptcha"]')?.checked),
      strictAddViewLights: Boolean(root.querySelector('[data-k="strictAddViewLights"]')?.checked),
      strictLightByTarget: Boolean(root.querySelector('[data-k="strictLightByTarget"]')?.checked),
      doubleTapEnabled: Boolean(root.querySelector('[data-k="doubleTapEnabled"]')?.checked),
      fireCooldownMs: Number(fireCooldownEl?.value || state.cfg.fireCooldownMs),
      fireDoubleTapMs: Number(fireDoubleTapEl?.value || state.cfg.fireDoubleTapMs),
    };
  }

  function bindHudClick(element, handler) {
    if (!element) return;

    let lastPointerAction = 0;

    const stopEvent = event => {
      event.stopPropagation();
    };

    for (const eventName of ["pointerdown", "pointerup", "mousedown", "mouseup"]) {
      element.addEventListener(eventName, stopEvent, true);
    }

    element.addEventListener("pointerup", event => {
      if (event.button !== 0 && event.pointerType === "mouse") return;

      event.preventDefault();
      event.stopPropagation();

      lastPointerAction = Date.now();

      try {
        handler(event);
      } catch (error) {
        warn("HUD button error:", error);
      }
    });

    element.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();

      if (Date.now() - lastPointerAction < 700) return;

      try {
        handler(event);
      } catch (error) {
        warn("HUD button error:", error);
      }
    });
  }

  function ensureHudTimer() {
    if (state.hudTimer) return;

    const loop = () => {
      state.hudTimer = null;
      refreshHud();

      if (state.hudRoot && state.hudRoot.isConnected) {
        state.hudTimer = setTimeout(loop, 350);
      }
    };

    state.hudTimer = setTimeout(loop, 350);
  }

  function stopHudTimer() {
    if (state.hudTimer) {
      clearTimeout(state.hudTimer);
      state.hudTimer = null;
    }
  }

  function destroyHud() {
    stopHudTimer();

    if (state.applyFlashTimer) {
      clearTimeout(state.applyFlashTimer);
      state.applyFlashTimer = null;
    }

    if (state.hudRoot) state.hudRoot.remove();
    if (state.hudGear) state.hudGear.remove();

    state.hudRoot = null;
    state.hudGear = null;
    state.hudDraft = null;
    state.hudMenuOpen = false;
  }

  function ensureHud() {
    // The extension injects at document_start so WebSocket hooks are installed early.
    // The page body/head may not exist yet; wait for DOMContentLoaded before building the HUD.
    if (!document.head || !document.body) {
      if (!state.hudDomReadyHooked) {
        state.hudDomReadyHooked = true;
        document.addEventListener("DOMContentLoaded", () => {
          state.hudDomReadyHooked = false;
          ensureHud();
        }, { once: true });
      }
      return;
    }

    if (!state.cfg.hudEnabled) {
      destroyHud();
      return;
    }

    if (state.hudRoot?.isConnected && state.hudGear?.isConnected) return;

    if (state.hudRoot) state.hudRoot.remove();
    if (state.hudGear) state.hudGear.remove();

    state.hudRoot = null;
    state.hudGear = null;

    const root = document.createElement("div");
    root.id = "gpib-hud";

    root.innerHTML = `
      <div class="gpib-head">
        <strong>GalaxyPiB</strong>
        <button data-act="close" type="button">×</button>
      </div>

      <div class="gpib-body">
        <div class="gpib-line">
          <span>Статус</span>
          <b data-v="status">-</b>
        </div>

        <div class="gpib-line">
          <span>Лицензия</span>
          <b data-v="license">-</b>
        </div>

        <div class="gpib-line">
          <span>Свет</span>
          <b data-v="light">-</b>
        </div>

        <div class="gpib-line">
          <span>Цель</span>
          <b data-v="target">-</b>
        </div>

        <div class="gpib-training">
          <div class="gpib-training-head">
            <span><i aria-hidden="true">◆</i> Обучение функций</span>
            <b data-v="learned">0/5</b>
          </div>
          <div class="gpib-training-steps" aria-label="Прогресс обучения">
            <span class="gpib-step"></span>
            <span class="gpib-step"></span>
            <span class="gpib-step"></span>
            <span class="gpib-step"></span>
            <span class="gpib-step"></span>
          </div>
        </div>

        <div class="gpib-actions">
          <button data-act="start" type="button">Старт</button>
          <button data-act="stop" type="button">Стоп</button>
          <button data-act="apply" type="button">Применить</button>
        </div>

        <div class="gpib-group">
          <div class="gpib-caption">Тип ядра</div>

          <label>
            <input type="radio" name="gpib-ammo" value="1">
            🔥 Огненное
          </label>

          <label>
            <input type="radio" name="gpib-ammo" value="2">
            💥 Разрывное
          </label>

          <label>
            <input type="radio" name="gpib-ammo" value="3">
            🟡 Золотое ядро
          </label>
        </div>

        <div class="gpib-group">
          <label>
            <input type="checkbox" data-k="requireGreen">
            Ждать зелёный
          </label>

          <label>
            <input type="checkbox" data-k="fireOnly">
            Только выстрел
          </label>

          <label>
            <input type="checkbox" data-k="useGreenLight">
            Зелёный свет
          </label>

          <label>
            <input type="checkbox" data-k="autoCloseRewards">
            Автозакрытие наград
          </label>

          <label>
            <input type="checkbox" data-k="autoLearnFromClicks">
            Автообучение по кликам
          </label>

          <label>
            <input type="checkbox" data-k="autoSolveCaptcha">
            Авто-решение капчи
          </label>

          <label>
            <input type="checkbox" data-k="strictAddViewLights">
            Строгий источник света
          </label>

          <label>
            <input type="checkbox" data-k="strictLightByTarget">
            Свет только по цели
          </label>

          <label>
            <input type="checkbox" data-k="doubleTapEnabled">
            Двойной тап
          </label>
        </div>

        <div class="gpib-group">
          <label>
            Задержка выстрела (мс)
            <input data-k="fireCooldownMs" type="number" min="250" step="100">
          </label>

          <label>
            Двойной тап (мс)
            <input data-k="fireDoubleTapMs" type="number" min="0" step="20">
          </label>
        </div>
      </div>
    `;

    if (!document.getElementById("gpib-hud-style")) {
      const style = document.createElement("style");
      style.id = "gpib-hud-style";

      style.textContent = `
        #gpib-hud {
          position:fixed;
          right:12px;
          top:clamp(120px,18.8vh,169px);
          z-index:2147483646;
          width:258px;
          max-width:calc(100vw - 24px);
          zoom:.82;
          max-height:none;
          overflow:visible;
          background:linear-gradient(155deg,#202b43 0%,#111827 58%,#101522 100%);
          color:#edf2ff;
          border:1px solid rgba(164,112,255,.82);
          border-radius:12px;
          box-shadow:0 0 0 1px rgba(126,79,255,.18),0 0 20px rgba(132,75,255,.24),0 12px 32px rgba(0,0,0,.48);
          font:14px/1.32 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Arial,sans-serif;
          pointer-events:auto;
          isolation:isolate;
          touch-action:manipulation;
        }

        #gpib-hud, #gpib-hud * {
          box-sizing:border-box;
          pointer-events:auto;
        }

        #gpib-hud button,
        #gpib-gear {
          cursor:pointer;
          touch-action:manipulation;
          -webkit-tap-highlight-color:transparent;
          user-select:none;
          -webkit-user-select:none;
        }

        #gpib-hud .gpib-head {
          position:sticky;
          top:0;
          z-index:5;
          display:flex;
          justify-content:space-between;
          align-items:center;
          padding:8px 10px;
          background:linear-gradient(110deg,#273653,#1c2940);
          border-bottom:1px solid rgba(151,119,255,.28);
          border-radius:10px 10px 0 0;
        }

        #gpib-hud .gpib-head button {
          border:0;
          background:#dc4c64;
          color:#fff;
          border-radius:4px;
          padding:1px 8px;
          font-size:17px;
          cursor:pointer;
        }

        #gpib-hud .gpib-body {
          padding:6px 8px;
        }

        #gpib-hud .gpib-line {
          display:flex;
          justify-content:space-between;
          align-items:center;
          gap:8px;
          margin:3px 0;
          min-height:20px;
        }

        #gpib-hud .gpib-line [data-v="license"] {
          color:#f1d7ff;
          text-shadow:0 0 9px rgba(183,105,255,.72);
        }

        #gpib-hud .gpib-training {
          margin:8px 0 9px;
          padding:8px;
          border:1px solid #9b55ff;
          border-radius:10px;
          background:linear-gradient(135deg,rgba(113,54,190,.22),rgba(22,28,48,.94));
          box-shadow:inset 0 0 12px rgba(155,85,255,.12),0 0 12px rgba(155,85,255,.17);
        }

        #gpib-hud .gpib-training-head {
          display:flex;
          align-items:center;
          justify-content:space-between;
          gap:5px;
          margin-bottom:7px;
          font-weight:700;
        }

        #gpib-hud .gpib-training-head i {
          color:#d5a5ff;
          font-style:normal;
          margin-right:4px;
          text-shadow:0 0 8px #a855f7;
        }

        #gpib-hud .gpib-training-head b {
          color:#fff;
          border:1px solid #a855f7;
          border-radius:20px;
          padding:1px 8px;
          box-shadow:0 0 9px rgba(168,85,247,.35);
          white-space:nowrap;
        }

        #gpib-hud .gpib-training-steps {
          display:grid;
          grid-template-columns:repeat(5,minmax(0,1fr));
          gap:3px;
        }

        #gpib-hud .gpib-step {
          height:17px;
          border-radius:6px;
          border:1px solid #46506b;
          background:linear-gradient(#252c40,#171d2d);
          position:relative;
          overflow:hidden;
        }

        #gpib-hud .gpib-step.gpib-done {
          border-color:#c08aff;
          background:linear-gradient(110deg,#7c3aed,#c084fc);
          box-shadow:0 0 9px rgba(168,85,247,.7);
        }

        #gpib-hud .gpib-step.gpib-done:after {
          content:"✓";
          position:absolute;
          inset:0;
          display:grid;
          place-items:center;
          color:#fff;
          font-weight:800;
          font-size:12px;
          text-shadow:0 1px 3px #4c1d95;
        }

        #gpib-hud .gpib-actions {
          display:grid;
          grid-template-columns:1fr 1fr 1fr;
          gap:6px;
          margin:8px 0;
        }

        #gpib-hud .gpib-actions button {
          border:2px solid transparent;
          border-radius:6px;
          padding:6px 0;
          cursor:pointer;
          color:#fff;
          transition:
            background .15s ease,
            box-shadow .15s ease,
            border-color .15s ease,
            transform .15s ease;
        }

        #gpib-hud button[data-act="start"] {
          background:#2f9e44;
        }

        #gpib-hud button[data-act="stop"] {
          background:#e03131;
        }

        #gpib-hud button[data-act="apply"] {
          background:#1971c2;
        }

        /* Подсветка активной кнопки Старт */
        #gpib-hud button[data-act="start"].gpib-active {
          background:#40c057;
          border-color:#b2f2bb;
          box-shadow:
            0 0 0 2px rgba(64,192,87,.22),
            0 0 12px rgba(64,192,87,.75);
        }

        /* Подсветка кнопки Стоп, когда скрипт остановлен */
        #gpib-hud button[data-act="stop"].gpib-active {
          background:#fa5252;
          border-color:#ffc9c9;
          box-shadow:
            0 0 0 2px rgba(250,82,82,.2),
            0 0 12px rgba(250,82,82,.7);
        }

        /* Кратковременная подсветка кнопки Применить */
        #gpib-hud button[data-act="apply"].gpib-flash {
          background:#339af0;
          border-color:#a5d8ff;
          box-shadow:
            0 0 0 2px rgba(51,154,240,.2),
            0 0 12px rgba(51,154,240,.75);
        }

        #gpib-hud button[data-act]:active {
          transform:scale(.97);
        }

        #gpib-hud .gpib-group {
          margin:4px 0;
          display:grid;
          gap:4px;
        }

        #gpib-hud .gpib-group label {
          display:flex;
          align-items:center;
          gap:6px;
        }

        #gpib-hud .gpib-caption {
          opacity:.85;
        }

        #gpib-hud input[type="number"] {
          width:100%;
          box-sizing:border-box;
          padding:4px 6px;
          border:1px solid #3e4b63;
          border-radius:6px;
          background:#10151f;
          color:#f8fbff;
        }

        #gpib-gear {
          position:fixed;
          top:18px;
          left:61.5%;
          transform:translateX(-50%);
          z-index:2147483647;
          width:44px;
          height:44px;
          border-radius:50%;
          border:1px solid #a56cff;
          background:linear-gradient(145deg,#293b59,#172238);
          color:#d9c1ff;
          font-size:25px;
          cursor:pointer;
          box-shadow:0 0 0 2px rgba(160,93,255,.15),0 0 16px rgba(147,78,255,.48),0 3px 12px rgba(0,0,0,.4);
          display:flex;
          align-items:center;
          justify-content:center;
          pointer-events:auto;
          visibility:hidden;
        }

        #gpib-gear:hover {
          background:#394b68;
        }

        /* GalaxyPiB menu: visual-only redesign. Existing controls and handlers stay intact. */
        #gpib-hud {
          width: min(280px, calc(100vw - 20px));
          max-height: min(72vh, 560px);
          overflow: hidden;
          zoom: 1;
          top: clamp(64px, 10vh, 105px);
          font-size: 12px;
          line-height: 1.22;
          background:
            radial-gradient(ellipse at 92% 0%, rgba(139,92,246,.23), transparent 42%),
            linear-gradient(155deg, #18243a 0%, #101827 58%, #0b1220 100%);
          border: 1px solid rgba(167,139,250,.72);
          border-radius: 13px;
          box-shadow: 0 0 0 1px rgba(139,92,246,.16), 0 18px 55px rgba(0,0,0,.62), 0 0 28px rgba(124,58,237,.18);
          backdrop-filter: blur(16px);
        }

        #gpib-hud .gpib-head {
          padding: 7px 9px;
          background: linear-gradient(110deg, rgba(91,63,156,.72), rgba(31,49,78,.96));
          border-bottom: 1px solid rgba(196,181,253,.22);
        }
        #gpib-hud .gpib-head strong {
          font-size: 13px;
          letter-spacing: .5px;
          color: #f5f0ff;
          text-shadow: 0 0 16px rgba(192,132,252,.5);
        }
        #gpib-hud .gpib-head button {
          width: 23px;
          height: 23px;
          padding: 0;
          border: 1px solid rgba(255,255,255,.18);
          border-radius: 7px;
          background: rgba(239,68,68,.85);
          font-size: 16px;
          line-height: 1;
        }
        #gpib-hud .gpib-body {
          padding: 7px;
          max-height: calc(min(72vh, 560px) - 40px);
          overflow-y: auto;
          overscroll-behavior: contain;
          scrollbar-width: thin;
          scrollbar-color: #7654bd rgba(255,255,255,.06);
        }
        #gpib-hud .gpib-body::-webkit-scrollbar { width: 7px; }
        #gpib-hud .gpib-body::-webkit-scrollbar-thumb { background: #7654bd; border-radius: 8px; }
        #gpib-hud .gpib-line {
          min-height: 25px;
          margin: 3px 0;
          padding: 3px 6px;
          border: 1px solid rgba(148,163,184,.13);
          border-radius: 7px;
          background: rgba(255,255,255,.035);
        }
        #gpib-hud .gpib-line span { color: #aebbd0; }
        #gpib-hud .gpib-line b { font-size: 12px; letter-spacing: .35px; }
        #gpib-hud .gpib-training {
          margin: 6px 0;
          padding: 6px;
          border: 1px solid rgba(192,132,252,.65);
          border-radius: 9px;
          background: linear-gradient(135deg, rgba(124,58,237,.2), rgba(15,23,42,.86));
        }
        #gpib-hud .gpib-actions {
          gap: 5px;
          margin: 6px 0 7px;
        }
        #gpib-hud .gpib-actions button {
          min-height: 29px;
          border-radius: 7px;
          font-weight: 750;
          letter-spacing: .2px;
          box-shadow: inset 0 1px 0 rgba(255,255,255,.18), 0 5px 12px rgba(0,0,0,.2);
        }
        #gpib-hud button[data-act="start"] { background: linear-gradient(135deg,#2fbd69,#16834b); }
        #gpib-hud button[data-act="stop"] { background: linear-gradient(135deg,#ff6868,#c92a42); }
        #gpib-hud button[data-act="apply"] { background: linear-gradient(135deg,#4c9dff,#2864c7); }
        #gpib-hud .gpib-group {
          margin: 5px 0;
          padding: 6px;
          gap: 5px;
          border: 1px solid rgba(148,163,184,.16);
          border-radius: 9px;
          background: rgba(255,255,255,.035);
        }
        #gpib-hud .gpib-caption {
          margin-bottom: 2px;
          color: #c4b5fd;
          font-weight: 750;
          letter-spacing: .35px;
        }
        #gpib-hud .gpib-group label {
          min-height: 22px;
          color: #e2e8f0;
          line-height: 1.35;
          cursor: pointer;
        }
        #gpib-hud input[type="checkbox"],
        #gpib-hud input[type="radio"] {
          accent-color: #a78bfa;
          width: 13px;
          height: 13px;
          flex: 0 0 13px;
        }
        #gpib-hud input[type="number"] {
          min-height: 28px;
          padding: 4px 7px;
          border: 1px solid rgba(167,139,250,.38);
          border-radius: 9px;
          background: rgba(7,12,24,.82);
          outline: none;
        }
        #gpib-hud input[type="number"]:focus {
          border-color: #a78bfa;
          box-shadow: 0 0 0 3px rgba(167,139,250,.15);
        }
        #gpib-gear {
          width: 36px;
          height: 36px;
          border-radius: 11px;
          border: 1px solid rgba(196,181,253,.8);
          background: linear-gradient(145deg,#4c367d,#17263e);
          box-shadow: 0 8px 24px rgba(0,0,0,.4), 0 0 22px rgba(147,78,255,.4);
        }
        @media (max-width: 480px) {
          #gpib-hud {
            right: 8px;
            top: 64px;
            width: min(280px, calc(100vw - 16px));
            max-width: none;
            max-height: 72vh;
          }
          #gpib-hud .gpib-body { max-height: calc(72vh - 40px); }
        }

        /* Compact layout: show every setting at once without a scroll area. */
        #gpib-hud {
          width: min(350px, calc(100vw - 12px));
          max-height: none;
          height: auto;
          overflow: visible;
          zoom: 1;
          top: 58px;
          right: 8px;
          font-size: 12px;
          line-height: 1.12;
        }
        #gpib-hud .gpib-body {
          padding: 5px 6px 6px;
          max-height: none;
          height: auto;
          overflow: visible;
        }
        #gpib-hud .gpib-head { padding: 6px 8px; }
        #gpib-hud .gpib-head strong { font-size: 14px; }
        #gpib-hud .gpib-head button { width: 22px; height: 22px; font-size: 16px; }
        #gpib-hud .gpib-line {
          min-height: 20px;
          margin: 2px 0;
          padding: 2px 5px;
          gap: 4px;
        }
        #gpib-hud .gpib-line b { font-size: 11.5px; }
        #gpib-hud .gpib-training {
          margin: 4px 0;
          padding: 5px 6px;
          border-radius: 7px;
        }
        #gpib-hud .gpib-training-head { margin-bottom: 3px; font-size: 11.5px; }
        #gpib-hud .gpib-training-head b { padding: 0 5px; }
        #gpib-hud .gpib-step { height: 9px; border-radius: 3px; }
        #gpib-hud .gpib-actions { gap: 4px; margin: 4px 0; }
        #gpib-hud .gpib-actions button {
          min-height: 27px;
          padding: 4px 2px;
          font-size: 11.5px;
          border-width: 1px;
        }
        #gpib-hud .gpib-group {
          margin: 3px 0;
          padding: 4px 5px;
          gap: 3px;
          border-radius: 7px;
        }
        #gpib-hud .gpib-group:has(input[type="radio"]) {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        #gpib-hud .gpib-group:has(input[type="radio"]) .gpib-caption { grid-column: 1 / -1; }
        #gpib-hud .gpib-group:has(input[type="checkbox"]) {
          grid-template-columns: repeat(2, minmax(0, 1fr));
          column-gap: 6px;
          row-gap: 2px;
        }
        #gpib-hud .gpib-group:has(input[type="checkbox"]) label {
          min-height: 19px;
          gap: 4px;
          font-size: 11px;
          line-height: 1.12;
        }
        #gpib-hud .gpib-group:has(input[type="radio"]) label {
          min-height: 19px;
          gap: 4px;
          font-size: 10.5px;
          line-height: 1.1;
        }
        #gpib-hud .gpib-group:has(input[type="number"]) {
          grid-template-columns: repeat(2, minmax(0, 1fr));
          column-gap: 6px;
        }
        #gpib-hud .gpib-group:has(input[type="number"]) label {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 3px;
          font-size: 11px;
          line-height: 1.12;
        }
        #gpib-hud input[type="checkbox"],
        #gpib-hud input[type="radio"] {
          width: 13px;
          height: 13px;
          flex-basis: 13px;
          margin: 0;
        }
        #gpib-hud input[type="number"] {
          min-height: 25px;
          padding: 3px 6px;
          font-size: 11.5px;
        }
        @media (max-width: 480px) {
          #gpib-hud {
            width: min(350px, calc(100vw - 12px));
            max-height: none;
            top: 54px;
            right: 6px;
          }
          #gpib-hud .gpib-body { max-height: none; overflow: visible; }
        }
      `;

      document.head.appendChild(style);
    }

    const gear = document.createElement("button");
    gear.id = "gpib-gear";
    gear.type = "button";
    gear.textContent = "⚙️";
    gear.title = "Открыть / закрыть GalaxyPiB";

    bindHudClick(gear, () => {
      state.hudMenuOpen = !state.hudMenuOpen;
      root.style.display = state.hudMenuOpen ? "block" : "none";
      if (state.hudMenuOpen) {
        root.style.scrollBehavior = "auto";
        root.scrollTop = 0;
        root.querySelector(".gpib-body")?.scrollTo(0, 0);
      }
    });

    document.body.appendChild(gear);
    state.hudGear = gear;
    positionGearInGameHeader();

    document.body.appendChild(root);
    state.hudRoot = root;

    root.style.display = state.hudMenuOpen ? "block" : "none";
    state.hudDraft = normalizeConfig(state.cfg);

    const onHudInput = () => {
      state.hudDraft = normalizeConfig(readHudConfig());
    };

    for (const input of root.querySelectorAll(
      'input[name="gpib-ammo"], input[data-k]'
    )) {
      input.addEventListener("change", onHudInput);

      if (input.type === "number") {
        input.addEventListener("input", onHudInput);
      }
    }

    bindHudClick(root.querySelector('[data-act="close"]'), () => {
      state.hudMenuOpen = false;
      root.style.display = "none";
    });

    bindHudClick(root.querySelector('[data-act="start"]'), () => {
      start(normalizeConfig(state.hudDraft || readHudConfig()));
    });

    bindHudClick(root.querySelector('[data-act="stop"]'), () => {
      stop();
    });

    bindHudClick(root.querySelector('[data-act="apply"]'), () => {
      config(normalizeConfig(state.hudDraft || readHudConfig()));

      const applyBtn = root.querySelector('[data-act="apply"]');

      if (applyBtn) {
        applyBtn.classList.add("gpib-flash");

        if (state.applyFlashTimer) {
          clearTimeout(state.applyFlashTimer);
        }

        state.applyFlashTimer = setTimeout(() => {
          applyBtn.classList.remove("gpib-flash");
          state.applyFlashTimer = null;
        }, 650);
      }
    });

    ensureHudTimer();
    refreshHud();
  }


  function positionGearInGameHeader() {
    const gear = state.hudGear;
    if (!gear || !gear.isConnected) return;

    try {
      // Anchor to the actual Cannon* title row, not a large chat/message wrapper.
      const titleNodes = Array.from(document.querySelectorAll("body *"))
        .filter(el => {
          if (el.id === "gpib-hud" || el.id === "gpib-gear") return false;
          if (el.children.length > 3) return false;
          const text = (el.textContent || "").trim();
          return text.length > 0 && text.length < 40 && /^Cannon\s*\*/i.test(text);
        })
        .sort((a, b) => (a.textContent || "").trim().length - (b.textContent || "").trim().length);

      let rowRect = null;
      for (const title of titleNodes.slice(0, 8)) {
        let node = title;
        while (node && node !== document.body) {
          const r = node.getBoundingClientRect();
          const style = window.getComputedStyle(node);
          const visible = r.width > 0 && r.height > 0 && style.display !== "none" && style.visibility !== "hidden";
          // The site title bar is a wide, shallow row immediately around Cannon*31.
          if (visible && r.width >= window.innerWidth * 0.72 &&
              r.height >= 38 && r.height <= 105 &&
              r.top >= 0 && r.top < window.innerHeight * 0.55) {
            rowRect = r;
            break;
          }
          node = node.parentElement;
        }
        if (rowRect) break;
      }

      if (rowRect) {
        const gearHeight = gear.getBoundingClientRect().height || 44;
        gear.style.top = `${Math.round(rowRect.top + (rowRect.height - gearHeight) / 2)}px`;
      }
      // Some game layouts/locales do not expose a matching Cannon* title node.
      // In that case keep the gear at its CSS fallback position instead of hiding the menu forever.
      gear.style.visibility = "visible";
    } catch (error) {
      // Keep the last valid position if the page temporarily changes its header DOM.
    }
  }

  function refreshHud() {
    if (!state.cfg.hudEnabled) return;

    const root = state.hudRoot;
    if (!root || !root.isConnected) return;

    positionGearInGameHeader();

    const learnedCount = Object.values(state.actions)
      .filter(x => x != null).length;

    const statusEl = root.querySelector('[data-v="status"]');
    const lightEl = root.querySelector('[data-v="light"]');
    const targetEl = root.querySelector('[data-v="target"]');
    const learnedEl = root.querySelector('[data-v="learned"]');

    if (statusEl) {
      statusEl.textContent = state.running ? "РАБОТАЕТ" : "СТОП";
      statusEl.style.color = state.running ? "#69db7c" : "#ff8787";
    }

    if (lightEl) {
      const lightView = state.light === "green"
        ? "ЗЕЛЁНЫЙ"
        : state.light === "red" ? "КРАСНЫЙ" : "НЕИЗВЕСТНО";

      lightEl.textContent = lightView;
      lightEl.style.color = state.light === "green"
        ? "#8ce99a"
        : state.light === "red" ? "#ff8787" : "#adb5bd";
    }

    if (targetEl) {
      targetEl.textContent =
        state.targetId != null ? String(state.targetId) : "-";
    }

    if (learnedEl) {
      learnedEl.textContent = `${learnedCount}/5`;
    }
    const trainingSteps = root.querySelectorAll(".gpib-training-steps .gpib-step");
    trainingSteps.forEach((step, index) => {
      step.classList.toggle("gpib-done", index < learnedCount);
    });

    // Обновляем подсветку кнопок по текущему состоянию.
    const startBtn = root.querySelector('[data-act="start"]');
    const stopBtn = root.querySelector('[data-act="stop"]');

    if (startBtn) {
      startBtn.classList.toggle("gpib-active", state.running);
    }

    if (stopBtn) {
      stopBtn.classList.toggle("gpib-active", !state.running);
    }

    const uiCfg = normalizeConfig(state.hudDraft || state.cfg);

    const ammoRadio = root.querySelector(
      `input[name="gpib-ammo"][value="${uiCfg.ammo}"]`
    );

    if (ammoRadio) ammoRadio.checked = true;

    for (const key of [
      "requireGreen",
      "fireOnly",
      "useGreenLight",
      "autoCloseRewards",
      "autoLearnFromClicks",
      "autoSolveCaptcha",
      "strictAddViewLights",
      "strictLightByTarget",
      "doubleTapEnabled"
    ]) {
      const el = root.querySelector(`[data-k="${key}"]`);
      if (el) el.checked = Boolean(uiCfg[key]);
    }

    const cooldown = root.querySelector('[data-k="fireCooldownMs"]');
    const doubleTap = root.querySelector('[data-k="fireDoubleTapMs"]');

    if (cooldown && document.activeElement !== cooldown) {
      cooldown.value = String(uiCfg.fireCooldownMs);
    }

    if (doubleTap && document.activeElement !== doubleTap) {
      doubleTap.value = String(uiCfg.fireDoubleTapMs);
    }
    updateLicenseBadge();
  }

  function isOpenSocket(ws) {
    return ws && ws.readyState === 1;
  }

  function isGameSocket(ws) {
    try {
      return Boolean(ws && ws.url && WS_URL_HINT.test(String(ws.url)));
    } catch {
      return false;
    }
  }

  function parseLines(data) {
    return String(data || "")
      .split(/\r?\n/)
      .map(x => x.trim())
      .filter(Boolean);
  }

  function getDocuments() {
    const docs = [document];

    for (const frame of document.querySelectorAll("iframe")) {
      try {
        if (frame.contentDocument) docs.push(frame.contentDocument);
      } catch {}
    }

    return docs;
  }

  function detectActionKeyFromText(text) {
    const t = normalize(text);
    if (!t) return null;

    const hasFire =
      /\bfire\b/.test(t) || t.includes("огон") || t.includes("выстрел");

    const hasGreen = t.includes("зел") || /\bgreen\b/.test(t);

    const hasReload =
      t.includes("перезар") ||
      /\breload\b/.test(t) ||
      t.includes("ядр") ||
      t.includes("core");

    if (hasFire && hasGreen) return "fireGreen";
    if (hasFire) return "fire";

    if (!hasReload) return null;

    if (t.includes("огне") || t.includes("fire core") || t.includes("flame")) {
      return "reload1";
    }

    if (t.includes("разрыв") || t.includes("explos") || t.includes("blast")) {
      return "reload2";
    }

    if (t.includes("золот") || t.includes("gold")) {
      return "reload3";
    }

    if (/\b1\b/.test(t)) return "reload1";
    if (/\b2\b/.test(t)) return "reload2";
    if (/\b3\b/.test(t)) return "reload3";

    return null;
  }

  function nodeText(el) {
    if (!el) return "";

    return [
      el.textContent,
      el.innerText,
      el.getAttribute("title"),
      el.getAttribute("aria-label"),
      el.getAttribute("data-event"),
      el.getAttribute("data-action")
    ].filter(Boolean).join(" ");
  }

  function getActionClickTarget(target) {
    if (!target) return null;

    if (target.closest) {
      const found = target.closest([
        "button",
        '[role="button"]',
        ".mdc-button",
        ".btn",
        '[class*="btn" i]',
        '[class*="button" i]',
        "[data-event]",
        "[data-action]",
        "a",
        "li"
      ].join(","));

      if (found) return found;
    }

    return target;
  }

  function onMenuClickForAutoLearn(event) {
    if (!state.cfg.autoLearnFromClicks) return;

    const target = getActionClickTarget(event.target);
    if (!target || !target.isConnected) return;
    if (target.closest?.("#gpib-hud, #gpib-gear")) return;

    const key = detectActionKeyFromText(nodeText(target));
    if (!key) return;

    state.lastMenuClick = {
      key,
      text: normalize(nodeText(target)).slice(0, 120),
      at: Date.now()
    };

    log(`auto-learn hint: ${key}`);
  }

  function startClickCapture() {
    if (state.clickCaptureSession) return;

    const docs = getDocuments();

    const onClick = event => {
      try {
        onMenuClickForAutoLearn(event);
      } catch {}
    };

    for (const doc of docs) {
      doc.addEventListener("click", onClick, true);
    }

    state.clickCaptureSession = { docs, onClick };
  }

  function stopClickCapture() {
    if (!state.clickCaptureSession) return;

    const s = state.clickCaptureSession;

    for (const doc of s.docs) {
      doc.removeEventListener("click", s.onClick, true);
    }

    state.clickCaptureSession = null;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;

    const win = el.ownerDocument?.defaultView || window;
    const style = win.getComputedStyle(el);

    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.opacity === "0" ||
      style.pointerEvents === "none"
    ) {
      return false;
    }

    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  }

  function isClickable(el) {
    if (!el || !isVisible(el) || el.disabled) return false;

    return String(el.getAttribute("aria-disabled") || "").toLowerCase() !== "true";
  }

  function clickUi(el) {
    if (!isClickable(el)) return false;

    try {
      el.dispatchEvent(new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true
      }));

      if (typeof el.click === "function") {
        el.click();
      } else {
        el.dispatchEvent(new MouseEvent("click", {
          bubbles: true,
          cancelable: true
        }));
      }

      el.dispatchEvent(new MouseEvent("mouseup", {
        bubbles: true,
        cancelable: true
      }));

      return true;
    } catch {
      return false;
    }
  }

  const REWARD_WORDS = [
    "reward", "bonus", "claim", "prize", "chest", "loot",
    "congratulation", "congratulations", "you won", "victory reward",
    "награда", "наград", "получ", "приз", "бонус", "подар",
    "выигр", "сундук", "поздравляем"
  ];

  const CLOSE_WORDS = [
    "ok", "claim", "close", "continue", "collect", "take",
    "закры", "ок", "понят", "принят", "получ", "забрат",
    "продолж", "забрать"
  ];

  function findRewardCloseButtonInDoc(doc) {
    const selector = [
      '[role="dialog"]',
      '[aria-modal="true"]',
      ".mdc-dialog",
      ".dialog",
      ".modal",
      ".popup",
      ".window",
      ".swal2-popup",
      ".swal-modal",
      '[class*="dialog" i]',
      '[class*="modal" i]',
      '[class*="popup" i]',
      '[class*="reward" i]',
      '[class*="prize" i]',
      '[class*="bonus" i]',
      '[class*="chest" i]',
      '[class*="loot" i]'
    ].join(",");

    const containers = Array.from(doc.querySelectorAll(selector))
      .filter(isVisible);

    const rewardContainers = containers.filter(container => {
      const text = nodeText(container);
      const hasRewardText = containsAny(text, REWARD_WORDS);

      const classText = [
        container.className,
        container.id,
        container.getAttribute("role"),
        container.getAttribute("aria-label")
      ].join(" ");

      const hasRewardClass =
        /reward|prize|bonus|chest|loot|victory|win/i.test(classText);

      return hasRewardText || hasRewardClass;
    });

    for (const container of rewardContainers) {
      const buttons = Array.from(container.querySelectorAll([
        "button",
        '[role="button"]',
        ".mdc-button",
        ".btn",
        '[class*="button" i]',
        '[class*="btn" i]',
        '[class*="close" i]',
        '[class*="dismiss" i]',
        '[class*="cancel" i]',
        "[aria-label]",
        "[title]"
      ].join(","))).filter(button =>
        isClickable(button) &&
        !button.closest?.("#gpib-hud, #gpib-gear")
      );

      const textButton = buttons.find(button =>
        containsAny(nodeText(button), CLOSE_WORDS)
      );

      if (textButton) return textButton;

      const crossButton = buttons.find(button => {
        const label = normalize(nodeText(button));
        return /^[xх×✕✖]$/.test(label);
      });

      if (crossButton) return crossButton;

      const classButton = buttons.find(button => {
        const info = [
          button.className,
          button.getAttribute("aria-label"),
          button.getAttribute("title"),
          button.getAttribute("data-action")
        ].join(" ");

        return /close|dismiss|cancel/i.test(info);
      });

      if (classButton) return classButton;
    }

    return null;
  }

  function closeRewardPopupOnce() {
    for (const doc of getDocuments()) {
      try {
        const btn = findRewardCloseButtonInDoc(doc);

        if (btn && clickUi(btn)) {
          state.lastRewardCloseAt = Date.now();
          log("reward popup close button clicked");
          return true;
        }
      } catch (err) {
        warn("reward close error:", err);
      }
    }

    return false;
  }

  function startRewardCloser() {
    stopRewardCloser();

    if (!state.cfg.autoCloseRewards) return;

    const loop = () => {
      state.rewardTimer = null;

      if (!state.cfg.autoCloseRewards) return;

      const cooldown = Math.max(
        200,
        Number(state.cfg.rewardCooldownMs) || 900
      );

      if (Date.now() - state.lastRewardCloseAt >= cooldown) {
        closeRewardPopupOnce();
      }

      if (state.cfg.autoCloseRewards) {
        state.rewardTimer = setTimeout(
          loop,
          Math.max(120, Number(state.cfg.rewardPollMs) || 450)
        );
      }
    };

    state.rewardTimer = setTimeout(
      loop,
      Math.max(120, Number(state.cfg.rewardPollMs) || 450)
    );

    log("reward closer started");
  }

  function stopRewardCloser() {
    if (state.rewardTimer) {
      clearTimeout(state.rewardTimer);
      state.rewardTimer = null;
    }
  }

  // ============================================================ CAPTCHA SOLVER
  // Авто-решение IconCaptcha (galaxy.mobstudio.ru) кликом по ЖИВОМУ виджету в
  // iframe page_action=captcha. Кликаем сам виджет, поэтому widgetId/challengeId
  // остаются синхронными с сервером, а после успеха Vue-обёртка сама шлёт
  // captcha_close и закрывает оверлей.
  //
  // Лёгкий алгоритм (работает на телефоне, без каталога иконок):
  //   1. читаем canvas челленджа через getImageData;
  //   2. режем на ячейки проекциями по прозрачным столбцам/строкам;
  //   3. каждая ячейка -> ПОЛЯРНЫЙ отпечаток 8x16 (радиус x угол, alpha-
  //      взвешенная серая, билинейная выборка + сглаживание по углу)
  //      + средний цвет непрозрачных пикселей;
  //   4. группировка: ячейки сливаются, если близки И по форме (полярный
  //      отпечаток с циклическими сдвигами и зеркалом — инвариантен к
  //      ПОВОРОТУ иконок, который IconCaptcha применяет случайно!), И по
  //      цвету. Пороги: форма < 10, цвет < 15. Картезианский отпечаток
  //      не годился: повёрнутая иконка выглядела как другая (реальный
  //      челлендж «4 лейки под разными углами + компас» разваливался);
  //   5. клик по группе-минимуму («меньше всего») или группе-максимуму
  //      («больше всего») — режим определяется текстом вопроса.
  //
  // Координаты клика маппятся через getBoundingClientRect selection-элемента и
  // масштаб selRect/canvas, поэтому корректно работают при любом масштабировании
  // виджета (десктоп, телефон, devicePixelRatio) и при прокрутке страницы.

  const CAPTCHA_POLAR_R = 8;
  const CAPTCHA_POLAR_A = 16;
  const CAPTCHA_THRESHOLD = 10.0;        // полярная форма: свои <= ~5, чужие >= ~15
  const CAPTCHA_COLOR_THRESHOLD = 15.0;  // цвет: same-icon ~0, цветовой вариант >> 15

  const captchaState = {
    timer: null,
    lastCanvasEl: null,
    canvasSeenAt: 0,
    lastStartClickAt: 0,
    lastClickAt: 0,
    solved: 0,
    attempts: 0,
    lastError: null,
  };

  function findCaptchaFrame() {
    const frames = document.querySelectorAll("iframe");
    for (const frame of frames) {
      try {
        if (String(frame.src || "").includes("page_action=captcha")) {
          return frame;
        }
      } catch {}
    }
    return null;
  }

  function captchaDoc(frame) {
    try {
      return frame.contentDocument;
    } catch {
      return null;
    }
  }

  function captchaClamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function captchaSegments(proj, size) {
    const segs = [];
    let ins = false;
    let s = 0;
    for (let i = 0; i < size; i++) {
      if (proj[i] > 0 && !ins) { ins = true; s = i; }
      else if (proj[i] === 0 && ins) { ins = false; segs.push([s, i - 1]); }
    }
    if (ins) segs.push([s, size - 1]);
    return segs;
  }

  // Полярный отпечаток иконки: NR радиальных колец x NA угловых секторов
  // вокруг alpha-взвешенного центра масс. Радиус — из площади непрозрачных
  // пикселей (инвариантен к повороту). Билинейная выборка серого и альфы,
  // затем сглаживание по угловой оси (гасит шум передискретизации).
  function captchaFingerprint(gray, alpha, w, x0, y0, x1, y1) {
    const NR = CAPTCHA_POLAR_R, NA = CAPTCHA_POLAR_A;
    let asum = 0, cx = 0, cy = 0, cnt = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const a = alpha[y * w + x];
        if (a > 0) {
          asum += a;
          cx += (x - x0) * a;
          cy += (y - y0) * a;
          cnt++;
        }
      }
    }
    const fp = new Float64Array(NR * NA);
    if (!cnt) return fp;
    cx /= asum;
    cy /= asum;
    const rEq = Math.sqrt(cnt / Math.PI);
    const maxR = Math.max(2.0 * rEq, 8.0);

    for (let ir = 0; ir < NR; ir++) {
      const r = (ir + 0.5) * maxR / NR;
      for (let ia = 0; ia < NA; ia++) {
        const ang = ia * 2 * Math.PI / NA;
        const px = x0 + cx + r * Math.cos(ang);
        const py = y0 + cy + r * Math.sin(ang);
        const ix = Math.floor(px), iy = Math.floor(py);
        const fx = px - ix, fy = py - iy;
        let g = 0, a = 0;
        for (let d = 0; d < 4; d++) {
          const dx = d & 1, dy = d >> 1;
          const wt = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
          const xx = ix + dx, yy = iy + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < gray.length / w) {
            g += gray[yy * w + xx] * wt;
            a += alpha[yy * w + xx] * wt;
          }
        }
        fp[ir * NA + ia] = g * a / 255.0;
      }
    }
    // кольцевое сглаживание по угловой оси
    const sm = new Float64Array(NR * NA);
    for (let ir = 0; ir < NR; ir++) {
      for (let ia = 0; ia < NA; ia++) {
        sm[ir * NA + ia] = (fp[ir * NA + ia]
          + fp[ir * NA + (ia + 1) % NA]
          + fp[ir * NA + (ia + NA - 1) % NA]) / 3.0;
      }
    }
    return sm;
  }

  // Расстояние между полярными отпечатками: минимум по циклическим сдвигам
  // угловой оси (поворот иконки) и по зеркальному отражению.
  function captchaPolarDist(a, b) {
    const NA = CAPTCHA_POLAR_A, N = a.length;
    let best = Infinity;
    for (let s = 0; s < NA; s++) {
      let sum = 0, sumM = 0;
      for (let i = 0; i < N; i++) {
        const ir = (i / NA) | 0, ia = i % NA;
        const shifted = b[ir * NA + (ia + s) % NA];
        const mirrored = b[ir * NA + (NA - 1 - ia + s) % NA];
        sum += Math.abs(a[i] - shifted);
        sumM += Math.abs(a[i] - mirrored);
      }
      if (sum < best) best = sum;
      if (sumM < best) best = sumM;
    }
    return best / N;
  }

  function captchaDist(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
    return s / a.length;
  }

  // Средний цвет непрозрачных пикселей ячейки (alpha-взвешенный RGB).
  // Позиционно инвариантен: у одинаковой иконки ~0 разница даже при сдвигах,
  // у цветового варианта той же формы — большая. Без этой проверки серый
  // отпечаток сливает разные по цвету иконки в одну группу.
  function captchaAvgColor(data, w, x0, y0, x1, y1) {
    let rs = 0, gs = 0, bs = 0, as = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = (y * w + x) * 4;
        const a = data[i + 3];
        if (a > 0) {
          rs += data[i] * a;
          gs += data[i + 1] * a;
          bs += data[i + 2] * a;
          as += a;
        }
      }
    }
    return as > 0 ? [rs / as, gs / as, bs / as] : [0, 0, 0];
  }

  // Возвращает {cx, cy, counts, cellCount, canvasW, canvasH} в координатах
  // canvas, либо null. mode: "min" — самая редкая, "max" — самая частая.
  function captchaSolve(imageData, mode) {
    const w = imageData.width;
    const h = imageData.height;
    const data = imageData.data;

    const gray = new Float64Array(w * h);
    const alpha = new Float64Array(w * h);
    for (let i = 0; i < w * h; i++) {
      gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587
              + data[i * 4 + 2] * 0.114;
      alpha[i] = data[i * 4 + 3];
    }

    const colProj = new Int32Array(w);
    const rowProj = new Int32Array(h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (alpha[y * w + x] > 10) { colProj[x]++; rowProj[y]++; }
      }
    }

    let rowBands = captchaSegments(rowProj, h);
    if (!rowBands.length) rowBands = [[0, h - 1]];

    const cells = [];
    for (const band of rowBands) {
      const ry0 = band[0], ry1 = band[1];
      const cp = new Int32Array(w);
      for (let x = 0; x < w; x++) {
        for (let y = ry0; y <= ry1; y++) {
          if (alpha[y * w + x] > 10) cp[x]++;
        }
      }
      let colSegs = captchaSegments(cp, w);
      if (!colSegs.length) colSegs = [[0, w - 1]];
      const widths = colSegs.map(seg => seg[1] - seg[0] + 1);
      const med = widths.slice().sort((p, q) => p - q)[
        Math.floor(widths.length / 2)
      ];
      for (const seg of colSegs) {
        const a = seg[0], b = seg[1];
        const n = med ? Math.max(1, Math.round((b - a + 1) / med)) : 1;
        const step = (b - a + 1) / n;
        for (let k = 0; k < n; k++) {
          const x0 = a + Math.floor(k * step);
          const x1 = a + Math.floor((k + 1) * step) - 1;
          cells.push([x0, ry0, x1, ry1]);
        }
      }
    }

    if (!cells.length) return null;

    const fps = cells.map(cell =>
      captchaFingerprint(gray, alpha, w, cell[0], cell[1], cell[2], cell[3]));
    const colors = cells.map(cell =>
      captchaAvgColor(data, w, cell[0], cell[1], cell[2], cell[3]));

    const groups = [];
    for (let i = 0; i < fps.length; i++) {
      let placed = false;
      for (const g of groups) {
        // single-linkage: близко к ЛЮБОМУ члену группы — повёрнутые иконки
        // связываются в цепочки даже при шумных поворотах. Проверка цвета
        // отсекает цветовые варианты одной формы.
        for (const j of g) {
          if (captchaPolarDist(fps[i], fps[j]) < CAPTCHA_THRESHOLD
              && captchaDist(colors[i], colors[j]) < CAPTCHA_COLOR_THRESHOLD) {
            g.push(i);
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
      if (!placed) groups.push([i]);
    }

    const counts = groups.map(g => g.length);
    groups.sort((g1, g2) => mode === "max"
      ? (g2.length - g1.length) || (g1[0] - g2[0])
      : (g1.length - g2.length) || (g1[0] - g2[0]));

    const rarest = groups[0];
    const cell = cells[rarest[0]];

    return {
      cx: (cell[0] + cell[2]) / 2.0,
      cy: (cell[1] + cell[3]) / 2.0,
      counts,
      cellCount: cells.length,
      canvasW: w,
      canvasH: h,
    };
  }

  function captchaPickMode(headerText) {
    const t = String(headerText || "").toLowerCase();
    // «больше/чаще/наиболее/most/more» -> max; иначе min
    // («меньше/реже/наименее/least/fewer» и пустой текст -> min, как раньше).
    return /больше|чаще|наиболее|most|more/.test(t) ? "max" : "min";
  }

  // Клик по selection-элементу в точке (cx, cy) координат canvas.
  function captchaClick(doc, sel, cx, cy, canvasW, canvasH) {
    if (!sel) return false;

    const rect = sel.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;

    const clientX = rect.left + cx * (rect.width / canvasW);
    const clientY = rect.top + cy * (rect.height / canvasH);

    const win = doc.defaultView || window;
    const MK = win.MouseEvent;

    // Подстраховка: некоторые конфигурации включают hoverProtection —
    // mouseenter выставляет внутренний флаг наведения.
    try {
      sel.dispatchEvent(new MK("mouseenter", { view: win }));
    } catch {}

    try {
      sel.dispatchEvent(new MK("click", {
        bubbles: true,
        cancelable: true,
        view: win,
        clientX,
        clientY,
      }));
      return true;
    } catch {
      return false;
    }
  }

  function captchaResetTrackers() {
    captchaState.lastCanvasEl = null;
    captchaState.canvasSeenAt = 0;
    captchaState.lastClickAt = 0;
  }

  function captchaTick() {
    captchaState.timer = null;

    if (!state.cfg.autoSolveCaptcha) return;

    try {
      const frame = findCaptchaFrame();

      if (!frame) {
        if (captchaState.lastClickAt > 0) {
          captchaState.solved++;
          log(`captcha: solved (${captchaState.solved})`);
        }
        captchaResetTrackers();
        return;
      }

      // Свёрнутый оверлей = капча закрыта.
      const frameRect = frame.getBoundingClientRect();
      if (frameRect.width < 2 || frameRect.height < 2) {
        if (captchaState.lastClickAt > 0) {
          captchaState.solved++;
          log(`captcha: solved (${captchaState.solved})`);
        }
        captchaResetTrackers();
        return;
      }

      const doc = captchaDoc(frame);
      if (!doc) return;

      const widget = doc.querySelector(".iconcaptcha-widget");
      const cls = widget ? String(widget.className) : "";
      const sel = doc.querySelector(".iconcaptcha-modal__body-selection");
      const canvas = (sel && sel.querySelector("canvas"))
                 || doc.querySelector("canvas")
                 || null;
      const now = Date.now();

      // Состояние ошибки без челленджа: ждём новую капчу от сервера.
      if (!canvas && /iconcaptcha-error/.test(cls)) {
        captchaResetTrackers();
        return;
      }

      if (!canvas) {
        // Начальное состояние «Нажми, чтобы начать проверку»: тапаем виджет.
        if (now - captchaState.lastStartClickAt > 1500) {
          const body = doc.querySelector(".iconcaptcha-modal__body") || widget;
          if (body) {
            try { body.click(); } catch {}
            captchaState.lastStartClickAt = now;
            log("captcha: started (clicked widget)");
          }
        }
        return;
      }

      // Новый canvas -> сброс таймеров.
      if (canvas !== captchaState.lastCanvasEl) {
        captchaState.lastCanvasEl = canvas;
        captchaState.canvasSeenAt = now;
        captchaState.lastClickAt = 0;
      }

      // Виджет в состоянии загрузки (captcha-opacity): его обработчик клика
      // молча игнорирует клики — не тратим попытку, просто ждём следующий тик.
      const canvasParent = canvas.parentElement;
      if (canvasParent && canvasParent.classList
          && canvasParent.classList.contains("captcha-opacity")) return;

      // interactionDelay: не кликать сразу после появления челленджа.
      if (now - captchaState.canvasSeenAt < 600) return;

      // Пауза после предыдущего клика (ждём ответ сервера / сброс виджета).
      if (now - captchaState.lastClickAt < 1500) return;

      const headerEl = doc.querySelector(".iconcaptcha-modal__header");
      const header = headerEl ? (headerEl.innerText || headerEl.textContent || "") : "";
      const mode = captchaPickMode(header);

      const ctx = canvas.getContext("2d");
      if (!ctx) { captchaState.lastClickAt = now; return; }

      let imageData;
      try {
        imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      } catch (err) {
        captchaState.lastError = String(err);
        captchaState.lastClickAt = now;
        return;
      }

      const result = captchaSolve(imageData, mode);
      if (!result) { captchaState.lastClickAt = now; return; }

      const clicked = captchaClick(doc, sel, result.cx, result.cy,
                                   result.canvasW, result.canvasH);
      captchaState.lastClickAt = now;
      captchaState.attempts++;

      if (clicked) {
        log(`captcha: click (${result.cx.toFixed(0)},${result.cy.toFixed(0)}) ` +
            `mode=${mode} groups=[${result.counts.join(",")}]`);
      } else {
        warn("captcha: selection element not clickable");
      }
    } catch (err) {
      captchaState.lastError = String(err);
    } finally {
      // ВАЖНО: finally, а не хвостовой if — иначе любой ранний return выше
      // (например «капчи нет» -> return) убьёт солвер навсегда, и он не
      // перепланируется. finally выполняется даже при return из try.
      if (state.cfg.autoSolveCaptcha) {
        captchaState.timer = setTimeout(
          captchaTick,
          Math.max(200, Number(state.cfg.captchaPollMs) || 500)
        );
      }
    }
  }

  function startCaptchaSolver() {
    stopCaptchaSolver();
    if (!state.cfg.autoSolveCaptcha) return;
    captchaState.timer = setTimeout(captchaTick, 300);
    log("captcha solver started");
  }

  function stopCaptchaSolver() {
    if (captchaState.timer) {
      clearTimeout(captchaState.timer);
      captchaState.timer = null;
    }
  }

  function attachSocket(ws) {
    if (!ws || state.socketListeners.has(ws)) return;

    const onMessage = event => handleIncoming(String(event.data || ""));

    ws.addEventListener("message", onMessage);
    state.socketListeners.set(ws, onMessage);
    state.sockets.add(ws);

    if (isGameSocket(ws)) {
      state.activeSocket = ws;
    }
  }

  function detachAllSockets() {
    for (const ws of state.sockets) {
      const fn = state.socketListeners.get(ws);

      if (fn) {
        try {
          ws.removeEventListener("message", fn);
        } catch {}
      }
    }

    state.socketListeners = new WeakMap();
    state.sockets = new Set();
    state.activeSocket = null;
  }

  function captureActionFromOutgoing(line) {
    const match = line.match(/^ACTION\s+(\d+)\s+(\d+)$/i);
    if (!match) return;

    const actionId = Number(match[1]);
    const targetId = Number(match[2]);

    state.lastSeenAction = {
      actionId,
      targetId,
      raw: line
    };

    state.targetId = targetId;

    if (state.internalSendDepth > 0) return;

    if (!state.learnPending) {
      const hint = state.lastMenuClick;

      if (
        state.cfg.autoLearnFromClicks &&
        hint &&
        Date.now() - hint.at <= 2000 &&
        VALID_ACTION_KEYS.includes(hint.key)
      ) {
        state.actions[hint.key] = actionId;
        state.lastMenuClick = null;

        log(`auto-learned ${hint.key}: ACTION ${actionId} ${targetId}`);
        refreshHud();
      }

      return;
    }

    const key = state.learnPending;
    state.actions[key] = actionId;
    state.learnPending = null;

    log(`learned ${key}: ACTION ${actionId} ${targetId}`);
    refreshHud();
  }

  function handleOutgoing(data, ws) {
    attachSocket(ws);

    if (isGameSocket(ws)) {
      state.activeSocket = ws;
    }

    for (const line of parseLines(data)) {
      captureActionFromOutgoing(line);
    }
  }

  function handleIncoming(raw) {
    for (const line of parseLines(raw)) {
      const lineNorm = normalize(line);

      if (
        (lineNorm.includes("фитиль") &&
          lineNorm.includes("уже") &&
          lineNorm.includes("запален")) ||
        lineNorm.includes("fuse is already lit")
      ) {
        state.greenArmed = false;
        state.lastFireAt = Date.now();
      }

      if (!line.includes("light_r") && !line.includes("light_g")) {
        continue;
      }

      const targetId = Number(state.targetId);
      const hasTargetId = Number.isFinite(targetId) && targetId > 0;
      const hasTargetToken =
        hasTargetId && new RegExp(`\\b${targetId}\\b`).test(line);

      const sourceMatched = /\b(ADD_VIEW|VIEW_SCRIPT)\b/i.test(line);

      if (
        state.cfg.strictAddViewLights &&
        !sourceMatched &&
        !hasTargetToken
      ) {
        continue;
      }

      let ownerId = null;

      const addViewMatch = line.match(/\bADD_VIEW\s+\S+\s+(\d+)\b/i);
      const viewScriptMatch = line.match(/\bVIEW_SCRIPT\s+\S+\s+(\d+)\b/i);

      if (addViewMatch) {
        ownerId = Number(addViewMatch[1]);
      } else if (viewScriptMatch) {
        ownerId = Number(viewScriptMatch[1]);
      }

      if (state.cfg.strictLightByTarget && hasTargetId) {
        if (ownerId != null && ownerId !== targetId) {
          continue;
        }

        if (ownerId == null) {
          const numericTokens = (line.match(/\b\d{4,}\b/g) || []).map(Number);

          if (numericTokens.length && !numericTokens.includes(targetId)) {
            continue;
          }
        }
      }

      if (line.includes("light_r")) {
        state.light = "red";
        state.greenCycleId++;
        state.greenShotsSent = 0;
        state.greenArmed = true;

        log("light_r -> armed for next green; shot counter reset");
        refreshHud();
        continue;
      }

      if (line.includes("light_g")) {
        state.light = "green";

        log("light_g");
        refreshHud();

        if (
          state.running &&
          state.cfg.requireGreen &&
          state.greenArmed
        ) {
          state.greenArmed = false;
          runSequence("green");
        }
      }
    }
  }

  function hook() {
    if (state.patched) return;

    WebSocket.prototype.send = function patchedSend(data) {
      try {
        handleOutgoing(data, this);
      } catch (err) {
        warn("send hook error:", err);
      }

      return nativeSend.call(this, data);
    };

    state.patched = true;
    log("websocket hook enabled");
  }

  function unhook() {
    if (!state.patched) return;

    stop();
    stopRewardCloser();
    stopCaptchaSolver();

    WebSocket.prototype.send = nativeSend;
    state.patched = false;

    stopClickCapture();
    detachAllSockets();
    destroyHud();

    log("websocket hook disabled");
  }

  function getActiveSocket() {
    if (
      isOpenSocket(state.activeSocket) &&
      isGameSocket(state.activeSocket)
    ) {
      return state.activeSocket;
    }

    for (const ws of state.sockets) {
      if (isOpenSocket(ws) && isGameSocket(ws)) {
        state.activeSocket = ws;
        return ws;
      }
    }

    return null;
  }

  function sendRaw(cmd) {
    const ws = getActiveSocket();

    if (!ws) {
      warn("No active game socket yet. Click an action in game and try again.");
      return false;
    }

    const line = String(cmd || "").trim();
    if (!line) return false;

    try {
      state.internalSendDepth++;
      ws.send(line + "\r\n");
      return true;
    } catch (err) {
      warn("Failed to send command:", err);
      return false;
    } finally {
      state.internalSendDepth = Math.max(
        0,
        state.internalSendDepth - 1
      );
    }
  }

  function actionKeyForAmmo(ammo) {
    if (ammo === 2) return "reload2";
    if (ammo === 3) return "reload3";
    return "reload1";
  }

  function fireKey() {
    return state.cfg.useGreenLight && state.actions.fireGreen != null
      ? "fireGreen"
      : "fire";
  }

  function sendAction(key) {
    if (!VALID_ACTION_KEYS.includes(key)) {
      warn(`Unknown action key "${key}"`);
      return false;
    }

    const actionId = state.actions[key];

    if (actionId == null) {
      warn(`Action "${key}" is not learned. Use GalaxyPiB.learn("${key}") first.`);
      return false;
    }

    const targetId = Number(state.targetId);

    if (!Number.isFinite(targetId) || targetId <= 0) {
      warn("Unknown targetId. Learn any action first or set GalaxyPiB.setTarget(id).");
      return false;
    }

    return sendRaw(`ACTION ${actionId} ${targetId}`);
  }

  function runSequence(reason) {
    if (!state.running || state.sequenceBusy) return;

    state.sequenceBusy = true;

    const firstFireKey = fireKey();
    const reloadKey = actionKeyForAmmo(state.cfg.ammo);
    const greenCycleId = state.greenCycleId;

    const minDelay = Math.max(
      250,
      Number(state.cfg.fireCooldownMs) || 1600
    );

    if (Date.now() - state.lastFireAt < minDelay) {
      state.sequenceBusy = false;
      return;
    }

    const sendSequenceFire = () => {
      if (!state.running) return false;

      if (state.cfg.requireGreen && state.light !== "green") {
        return false;
      }

      if (reason === "green") {
        if (greenCycleId !== state.greenCycleId) return false;
        if (state.greenShotsSent >= 2) return false;
      }

      const sent = sendAction(firstFireKey);

      if (sent) {
        state.lastFireAt = Date.now();

        if (reason === "green") {
          state.greenShotsSent++;
          log(`green shots: ${state.greenShotsSent}/2`);
        }
      }

      return sent;
    };

    if (state.cfg.fireOnly) {
      const delayReload = Math.max(
        30,
        Number(state.cfg.delayReloadMs) || 230
      );

      const hasReloadAction = state.actions[reloadKey] != null;

      const doubleTapMs = state.cfg.doubleTapEnabled
        ? Math.max(0, Number(state.cfg.fireDoubleTapMs) || 0)
        : 0;

      if (hasReloadAction) {
        sendAction(reloadKey);
      }

      const fireDelay = hasReloadAction ? delayReload : 0;

      const fireOnce = () => {
        sendSequenceFire();

        if (doubleTapMs > 0) {
          setTimeout(() => {
            sendSequenceFire();
          }, doubleTapMs);
        }
      };

      setTimeout(fireOnce, fireDelay);

      setTimeout(() => {
        state.sequenceBusy = false;
      }, fireDelay + (doubleTapMs > 0 ? doubleTapMs + 40 : 40));

      return;
    }

    sendSequenceFire();

    const delayReload = Math.max(
      30,
      Number(state.cfg.delayReloadMs) || 230
    );

    const delaySecondFire = Math.max(
      delayReload + 30,
      Number(state.cfg.delaySecondFireMs) || 520
    );

    setTimeout(() => {
      if (state.running) {
        sendAction(reloadKey);
      }
    }, delayReload);

    setTimeout(() => {
      sendSequenceFire();
    }, delaySecondFire);

    setTimeout(() => {
      state.sequenceBusy = false;
    }, delaySecondFire + 80);
  }

  function startTimerMode() {
    stopTimerMode();

    if (state.cfg.requireGreen) return;

    const loop = () => {
      if (!state.running || state.cfg.requireGreen) return;

      runSequence("timer");

      state.loopTimer = setTimeout(
        loop,
        Math.max(200, Number(state.cfg.loopMs) || 1100)
      );
    };

    state.loopTimer = setTimeout(
      loop,
      Math.max(200, Number(state.cfg.loopMs) || 1100)
    );
  }

  function stopTimerMode() {
    if (state.loopTimer) {
      clearTimeout(state.loopTimer);
      state.loopTimer = null;
    }
  }

  function config(opts = {}) {
    state.cfg = normalizeConfig(opts);
    state.hudDraft = normalizeConfig(state.cfg);

    if (state.cfg.autoLearnFromClicks) {
      startClickCapture();
    } else {
      stopClickCapture();
    }

    if (state.cfg.hudEnabled) {
      ensureHud();
    } else {
      destroyHud();
    }

    if (state.running) {
      startTimerMode();
    }

    if (state.cfg.autoCloseRewards) {
      startRewardCloser();
    } else {
      stopRewardCloser();
    }

    if (state.cfg.autoSolveCaptcha) {
      startCaptchaSolver();
    } else {
      stopCaptchaSolver();
    }

    refreshHud();
    return status();
  }

  function start(opts = {}) {
    if (!licenseState.valid) { licenseOverlay("Сначала активируйте действующую лицензию.", true); return status(); }
    config(opts);

    if (state.running) {
      warn("Already running.");
      return status();
    }

    if (
      state.cfg.useGreenLight &&
      state.actions.fireGreen == null
    ) {
      warn('useGreenLight=true but "fireGreen" is not learned. Fallback to "fire" will be used.');
    }

    state.running = true;
    state.sequenceBusy = false;
    state.greenArmed = true;
    state.greenShotsSent = 0;

    log(`started: ammo=${state.cfg.ammo}, requireGreen=${state.cfg.requireGreen}`);

    startTimerMode();

    if (state.cfg.autoCloseRewards) {
      startRewardCloser();
    }

    refreshHud();
    return status();
  }

  function stop() {
    state.running = false;
    state.sequenceBusy = false;

    stopTimerMode();

    if (state.cfg.autoCloseRewards && !state.rewardTimer) {
      startRewardCloser();
    }

    log("stopped");
    refreshHud();

    return status();
  }

  function learn(key) {
    if (!VALID_ACTION_KEYS.includes(key)) {
      warn(`Unknown key "${key}". Allowed: ${VALID_ACTION_KEYS.join(", ")}`);
      return;
    }

    if (state.running) {
      stop();
    }

    state.learnPending = key;

    log(`learning "${key}"... now manually click exactly one matching action in game menu.`);
    refreshHud();
  }

  function setAction(key, actionId) {
    if (!VALID_ACTION_KEYS.includes(key)) {
      warn(`Unknown key "${key}"`);
      return;
    }

    const id = Number(actionId);

    if (!Number.isFinite(id) || id <= 0) {
      warn("actionId must be a positive number");
      return;
    }

    state.actions[key] = id;
    refreshHud();
  }

  function setTarget(targetId) {
    const id = Number(targetId);

    if (!Number.isFinite(id) || id <= 0) {
      warn("targetId must be a positive number");
      return;
    }

    state.targetId = id;
    refreshHud();
  }

  function clear() {
    for (const key of VALID_ACTION_KEYS) {
      state.actions[key] = null;
    }

    state.targetId = null;
    state.learnPending = null;

    log("learned actions cleared");
    refreshHud();
  }

  function showHud() {
    state.cfg.hudEnabled = true;
    state.hudMenuOpen = true;

    ensureHud();

    if (state.hudRoot) {
      state.hudRoot.style.display = "block";
    }

    refreshHud();
  }

  function hideHud() {
    state.hudMenuOpen = false;

    if (state.hudRoot) {
      state.hudRoot.style.display = "none";
    }
  }

  function test() {
    runSequence("manual");
  }

  function status() {
    const snapshot = {
      running: state.running,
      patched: state.patched,
      activeSocket: Boolean(getActiveSocket()),
      targetId: state.targetId,
      light: state.light,
      greenArmed: state.greenArmed,
      greenCycleId: state.greenCycleId,
      greenShotsSent: state.greenShotsSent,
      rewardCloser: Boolean(state.rewardTimer),
      lastRewardCloseAt: state.lastRewardCloseAt,
      captchaSolver: Boolean(captchaState.timer),
      captchaSolved: captchaState.solved,
      captchaAttempts: captchaState.attempts,
      captchaError: captchaState.lastError,
      learnPending: state.learnPending,
      cfg: Object.assign({}, state.cfg),
      actions: Object.assign({}, state.actions),
      lastSeenAction: state.lastSeenAction
    };

    refreshHud();

    console.log("[GalaxyPiB] status:", snapshot);
    return snapshot;
  }

  function help() {
    const text = `
GalaxyPiB

Обучение:
GalaxyPiB.learn("fire");
GalaxyPiB.learn("fireGreen");
GalaxyPiB.learn("reload1"); // Огненное
GalaxyPiB.learn("reload2"); // Разрывное
GalaxyPiB.learn("reload3"); // Золотое ядро

Запуск:
GalaxyPiB.start({
  ammo: 1,
  useGreenLight: true,
  requireGreen: true,
  fireOnly: true
});

Остановка:
GalaxyPiB.stop();

Панель:
GalaxyPiB.showHud();
GalaxyPiB.hideHud();

Состояние:
GalaxyPiB.status();

Проверить закрытие награды вручную:
GalaxyPiB.closeRewardNow();

Капча (IconCaptcha) решается автоматически кликом по живому виджету,
когда появляется iframe page_action=captcha. Включить/выключить:
GalaxyPiB.config({ autoSolveCaptcha: true });
Счётчик решённых капч: GalaxyPiB.status().captchaSolved
`;

    console.log(text);
    return text;
  }

  hook();
  initializeLicense();

  if (state.cfg.autoLearnFromClicks) {
    startClickCapture();
  }

  ensureHud();
  refreshHud();

  if (state.cfg.autoCloseRewards) {
    startRewardCloser();
  }

  if (state.cfg.autoSolveCaptcha) {
    startCaptchaSolver();
  }

  window.GalaxyPiB = {
    hook,
    unhook,
    showHud,
    hideHud,
    help,
    status,
    config,
    start,
    stop,
    learn,
    setAction,
    setTarget,
    clear,
    test,
    closeRewardNow: closeRewardPopupOnce,
    sendRaw,
    // Вброс кадра как ВХОДЯЩЕГО (имитация кадра от сервера). Нужно, чтобы
    // форснуть капчу: BROWSER — это команда сервер->клиент, отправка её от
    // клиента сервер не обрабатывает. Диспатчим синтетический message-event на
    // активный сокет, и обработчик приложения реагирует как на настоящий кадр.
    injectIncoming(line) {
      const ws = getActiveSocket();
      if (!ws) return false;
      try {
        ws.dispatchEvent(new MessageEvent("message", { data: String(line) }));
        return true;
      } catch (err) {
        warn("injectIncoming failed:", err);
        return false;
      }
    },
    captchaDebug: {
      solve: captchaSolve,
      pickMode: captchaPickMode,
      state: captchaState,
      findFrame: findCaptchaFrame,
    },
  };

  log("loaded");
  help();
})();