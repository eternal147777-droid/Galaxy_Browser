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