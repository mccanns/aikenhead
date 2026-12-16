const DEFAULT_CONFIG = {
  model: { url: 'aikenhead_mine_quest.glb', version: '1' },
  graphics: {
    antialias: true,
    framebufferScaleFactor: 1.3,
    foveationLevel: 1,
    maxAnisotropy: 8
  },
  views: {
    defaultMode: 'tabletop',
    desktop: {
      camPos: { x: 0, y: 1.85, z: 0.15 },
      mineScale: 0.0016
    },
    tabletop: {
      minePos: { x: 0, y: 0.9, z: -1.2 },
      mineRot: { x: 0, y: 0, z: 0 },
      mineScale: 0.0008,
      minScale: 0.0002,
      maxScale: 0.015
    },
    human: {
      rigPos: { x: -344.5, y: 26.6, z: -296.0 },
      rigRotY: 135
    }
  },
  controls: {
    tabletopMoveSpeed: 0.85,
    tabletopSpinDegPerSec: 65,
    tabletopZoomRate: 0.9,
    humanWalkSpeed: 4.5,
    humanLiftSpeed: 14.0,
    humanTurnDegPerSec: 55,
    sprintMultiplier: 4.0,
    stickDeadzone: 0.12,
    humanRightStickDeadzone: 0.15,
    rayPitchDeg: -45,
    rayFar: 5,
    toggleKey: 'l'
  },
  popup: {
    distance: 1.05,
    panelWidth: 0.84,
    rowHeight: 0.105,
    sliderWidth: 0.28,
    bgColor: '#1e293b',
    accentColor: '#38bdf8',
    saveColor: '#16a34a',
    resetColor: '#dc2626',
    showHud: false
  },
  layers: {},
  bookmarks: []
};

async function loadJsonSafe(path) {
  try {
    const res = await fetch(`${path}?t=${Date.now()}`, { cache: 'no-store' });
    return res.ok ? await res.json() : null;
  } catch (_) {
    return null;
  }
}

async function loadViewerConfig() {
  const userCfg = await loadJsonSafe('./config.json');
  if (!userCfg) return DEFAULT_CONFIG;
  return {
    model: { ...DEFAULT_CONFIG.model, ...(userCfg.model || {}) },
    graphics: { ...DEFAULT_CONFIG.graphics, ...(userCfg.graphics || {}) },
    views: {
      defaultMode: (userCfg.views && userCfg.views.defaultMode) || DEFAULT_CONFIG.views.defaultMode,
      desktop: { ...DEFAULT_CONFIG.views.desktop, ...((userCfg.views && userCfg.views.desktop) || {}) },
      tabletop: { ...DEFAULT_CONFIG.views.tabletop, ...((userCfg.views && userCfg.views.tabletop) || {}) },
      human: { ...DEFAULT_CONFIG.views.human, ...((userCfg.views && userCfg.views.human) || {}) }
    },
    controls: { ...DEFAULT_CONFIG.controls, ...(userCfg.controls || {}) },
    popup: { ...DEFAULT_CONFIG.popup, ...(userCfg.popup || {}) },
    layers: userCfg.layers || {},
    bookmarks: Array.isArray(userCfg.bookmarks) ? userCfg.bookmarks : []
  };
}
const BOOKMARKS_KEY = 'aikenhead_view_bookmarks_v1';

function readSavedPrefs() {
  try {
    const raw = window.localStorage.getItem('aikenhead_vr_defaults_v1');
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function loadBookmarks(configBookmarks) {
  try {
    const raw = window.localStorage.getItem(BOOKMARKS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (_) {}
  return Array.isArray(configBookmarks) ? [...configBookmarks] : [];
}

function saveBookmarks(list) {
  try {
    window.localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(list));
  } catch (_) {}
}

AFRAME.registerComponent('dual-mode-navigator', {
  init: async function () {
    const cfg = await loadViewerConfig();
    this.cfg = cfg;
    const c = cfg.controls;
    const g = cfg.graphics;
    const scene = this.el;

    const isHeadsetPresenting = () =>
      Boolean(scene.renderer && scene.renderer.xr && scene.renderer.xr.isPresenting);

    const isTouchDevice = () =>
      Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

    const applyXrGraphics = () => {
      scene.setAttribute('webxr', `optionalFeatures: local-floor, bounded-floor, hand-tracking; foveationLevel: ${g.foveationLevel}`);
      if (scene.renderer && scene.renderer.xr) {
        scene.renderer.xr.setFramebufferScaleFactor(g.framebufferScaleFactor);
        if (typeof scene.renderer.xr.setFoveation === 'function') {
          scene.renderer.xr.setFoveation(g.foveationLevel);
        }
      }
    };
    if (scene.hasLoaded) applyXrGraphics();
    else scene.addEventListener('loaded', applyXrGraphics, { once: true });

    const saved = readSavedPrefs();
    const defaultShowHud = Boolean(cfg.popup.showHud);
    const initialShowHud = saved && typeof saved.showHud === 'boolean' ? saved.showHud : defaultShowHud;

    this.mode = cfg.views.defaultMode || 'tabletop';
    this.bookmarks = loadBookmarks(cfg.bookmarks);
    this.grips = { left: false, right: false };
    this.triggers = { left: false, right: false };
    this.leftStick = { x: 0, y: 0 };
    this.rightStick = { x: 0, y: 0 };
    this.keys = {};
    this.touchMove = { x: 0, y: 0 };
    this.touchLift = 0;
    this.prevPos = new THREE.Vector3();
    this.prevQuat = new THREE.Quaternion();
    this.prevDist = 0;

    const amb = document.createElement('a-entity');
    amb.setAttribute('light', 'type: ambient; color: #ffffff; intensity: 0.95');
    scene.appendChild(amb);

    const dir = document.createElement('a-entity');
    dir.setAttribute('light', 'type: directional; color: #ffffff; intensity: 0.8');
    dir.setAttribute('position', '1 3 2');
    scene.appendChild(dir);

    const mineEl = document.createElement('a-entity');
    mineEl.id = 'mineModel';
    const ver = cfg.model.version ? `?v=${encodeURIComponent(cfg.model.version)}` : '';
    mineEl.setAttribute('gltf-model', `url(${cfg.model.url}${ver})`);
    scene.appendChild(mineEl);
    const rigEl = document.createElement('a-entity');
    rigEl.id = 'rig';
    scene.appendChild(rigEl);

    const camEl = document.createElement('a-entity');
    camEl.id = 'camera';
    camEl.setAttribute('camera', '');
    camEl.setAttribute('look-controls', 'enabled: false; magicWindowTrackingEnabled: false');
    camEl.setAttribute('position', '0 0 0');
    rigEl.appendChild(camEl);

    const hud = document.createElement('a-text');
    hud.setAttribute('position', '0 -0.45 -1.2');
    hud.setAttribute('align', 'center');
    hud.setAttribute('width', '1.35');
    hud.setAttribute('color', '#e2e8f0');
    hud.setAttribute('visible', initialShowHud);
    camEl.appendChild(hud);
    const keepHudOnTop = () => {
      hud.object3D.traverse((obj) => {
        obj.renderOrder = 9998;
        if (obj.material) {
          obj.material.depthTest = false;
          obj.material.depthWrite = false;
        }
      });
    };
    hud.addEventListener('textfontset', keepHudOnTop);

    let rayEl = null;
    const makeHand = (handSide, color, withRay) => {
      const hand = document.createElement('a-entity');
      hand.setAttribute('oculus-touch-controls', 'hand: ' + handSide);
      if (withRay) {
        rayEl = document.createElement('a-entity');
        rayEl.setAttribute('rotation', `${c.rayPitchDeg} 0 0`);
        rayEl.setAttribute(
          'raycaster',
          `objects: .vr-ui; far: ${c.rayFar}; enabled: false; showLine: false; lineColor: ${cfg.popup.accentColor}`
        );
        rayEl.setAttribute('cursor', 'rayOrigin: entity');
        hand.appendChild(rayEl);
      }
      const dot = document.createElement('a-sphere');
      dot.setAttribute('radius', '0.025');
      dot.setAttribute('color', color);
      hand.appendChild(dot);
      rigEl.appendChild(hand);
      return hand;
    };

    const leftHand = makeHand('left', cfg.popup.accentColor, false);
    const rightHand = makeHand('right', '#f43f5e', true);

    const popupEl = document.createElement('a-entity');
    popupEl.id = 'vr-layers-popup';
    popupEl.setAttribute('visible', 'false');
    popupEl.setAttribute('position', `0 1.2 -${cfg.popup.distance}`);
    popupEl.setAttribute('vr-layer-menu', '');
    scene.appendChild(popupEl);

    this.mineObj = mineEl.object3D;
    this.rigObj = rigEl.object3D;
    this.camObj = camEl.object3D;
    this.leftObj = leftHand.object3D;
    this.rightObj = rightHand.object3D;
    this.hudEl = hud;

    let drawerOpen = false;
    const sync2dUi = () => {
      const bar = document.getElementById('ui-bar');
      const hint = document.getElementById('ui-hint');
      const modeBtn = document.getElementById('btn-mode');
      const drawer = document.getElementById('drawer-2d');
      const stickEl = document.getElementById('touch-stick');
      const liftEl = document.getElementById('touch-lift');
      const inVr = isHeadsetPresenting();
      const showTouchHuman = !inVr && isTouchDevice() && this.mode === 'human';
      if (bar) bar.style.display = inVr ? 'none' : 'flex';
      if (drawer && inVr) {
        drawerOpen = false;
        drawer.style.display = 'none';
      }
      if (hint) hint.style.display = inVr ? 'none' : '';
      if (stickEl) stickEl.style.display = showTouchHuman ? 'block' : 'none';
      if (liftEl) liftEl.style.display = showTouchHuman ? 'flex' : 'none';
      if (modeBtn) modeBtn.textContent = this.mode === 'tabletop' ? 'Human View' : 'Tabletop View';
      if (hint) {
        hint.textContent = this.mode === 'tabletop'
          ? 'Drag: Orbit · Right-Drag / Shift: Pan · Scroll: Zoom · Double-Click: Reset'
          : 'Drag: Look · WASD / Arrows: Move (Shift: Sprint) · Q/E: Down/Up · Double-Click: Reset';
      }
    };

    this.updateHudText = () => {
      if (this.mode === 'tabletop') {
        this.hudEl.setAttribute('value', 'TABLETOP: L-Stick Spin/Depth (+Trigger Zoom) | R-Stick Pan | Grip Grab | Stick Click Menu | A/X Human | B/Y Reset');
      } else {
        this.hudEl.setAttribute('value', 'HUMAN FLY: L-Stick Move | R-Stick Lift/Turn | Trigger Sprint | Stick Click Menu | A/X Tabletop | B/Y Reset');
      }
      keepHudOnTop();
      sync2dUi();
    };
    const applyTextureFiltering = () => {
      const mesh = mineEl.getObject3D('mesh');
      const maxAniso = scene.renderer ? scene.renderer.capabilities.getMaxAnisotropy() : 4;
      if (!mesh) return;
      mesh.traverse((node) => {
        if (!node.isMesh || !node.material) return;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        mats.forEach((m) => {
          if (m.map) {
            m.map.anisotropy = Math.min(g.maxAnisotropy || 8, maxAniso);
            m.map.generateMipmaps = true;
            m.map.minFilter = THREE.LinearMipmapLinearFilter;
            m.map.needsUpdate = true;
          }
        });
      });
    };

    const setMobileGyro = (enable) => {
      if (isHeadsetPresenting()) return;
      if (!enable || !isTouchDevice()) {
        camEl.setAttribute('look-controls', 'enabled: false; magicWindowTrackingEnabled: false');
        this.camObj.rotation.set(0, 0, 0);
        return;
      }
      const activateGyro = () => {
        camEl.setAttribute(
          'look-controls',
          'enabled: true; magicWindowTrackingEnabled: true; touchEnabled: false; mouseEnabled: false'
        );
      };
      if (typeof DeviceOrientationEvent !== 'undefined' &&
          typeof DeviceOrientationEvent.requestPermission === 'function') {
        DeviceOrientationEvent.requestPermission()
          .then((state) => {
            if (state === 'granted') {
              if (typeof DeviceMotionEvent !== 'undefined' &&
                  typeof DeviceMotionEvent.requestPermission === 'function') {
                DeviceMotionEvent.requestPermission().catch(() => {});
              }
              activateGyro();
            }
          })
          .catch(() => {});
      } else {
        activateGyro();
      }
    };

    this.orbit = {
      target: new THREE.Vector3(0, 0.9, -1.2),
      theta: 0,
      phi: THREE.MathUtils.degToRad(58),
      radius: 1.65
    };

    const syncOrbitCamera = () => {
      if (isHeadsetPresenting() || this.mode !== 'tabletop') return;
      const { target, theta, phi, radius } = this.orbit;
      const sinPhi = Math.sin(phi);
      this.rigObj.position.set(
        target.x + radius * sinPhi * Math.sin(theta),
        target.y + radius * Math.cos(phi),
        target.z + radius * sinPhi * Math.cos(theta)
      );
      this.rigObj.rotation.order = 'YXZ';
      this.rigObj.rotation.set(phi - Math.PI * 0.5, theta, 0);
    };

    const applyBookmark = (bm) => {
      this.mode = bm.mode || 'human';
      setMobileGyro(this.mode === 'human' && !isHeadsetPresenting());
      this.applyDefaultView();
      if (this.mode === 'tabletop' && !isHeadsetPresenting() && bm.orbit) {
        this.orbit.target.set(bm.orbit.tx, bm.orbit.ty, bm.orbit.tz);
        this.orbit.theta = bm.orbit.theta;
        this.orbit.phi = bm.orbit.phi;
        this.orbit.radius = bm.orbit.radius;
        syncOrbitCamera();
      } else if (bm.rigPos) {
        this.rigObj.position.set(bm.rigPos.x, bm.rigPos.y, bm.rigPos.z);
        this.rigObj.rotation.set(
          THREE.MathUtils.degToRad(bm.rigRotX || 0),
          THREE.MathUtils.degToRad(bm.rigRotY || 0),
          0
        );
      }
      this.updateHudText();
    };

    const captureCurrentBookmark = (name) => {
      const r = (n) => Math.round(n * 1000) / 1000;
      const bm = { label: name, mode: this.mode };
      if (this.mode === 'tabletop' && !isHeadsetPresenting()) {
        bm.orbit = {
          tx: r(this.orbit.target.x),
          ty: r(this.orbit.target.y),
          tz: r(this.orbit.target.z),
          theta: r(this.orbit.theta),
          phi: r(this.orbit.phi),
          radius: r(this.orbit.radius)
        };
      } else {
        bm.rigPos = { x: r(this.rigObj.position.x), y: r(this.rigObj.position.y), z: r(this.rigObj.position.z) };
        bm.rigRotX = r(THREE.MathUtils.radToDeg(this.rigObj.rotation.x));
        bm.rigRotY = r(THREE.MathUtils.radToDeg(this.rigObj.rotation.y));
      }
      this.bookmarks.push(bm);
      saveBookmarks(this.bookmarks);
      const menuComp = popupEl.components['vr-layer-menu'];
      if (menuComp) menuComp.setTeleports(this.bookmarks);
    };

    const initLayerMenu = () => {
      const mesh = mineEl.getObject3D('mesh');
      const menuComp = popupEl.components['vr-layer-menu'];
      if (!mesh || !menuComp || menuComp.layers.length > 0) return;

      menuComp.setConfig(cfg);
      menuComp.setTeleports(this.bookmarks);
      menuComp.setActions({
        getHudVisible: () => this.hudEl.getAttribute('visible') !== false,
        setHudVisible: (v) => this.hudEl.setAttribute('visible', v),
        resetOptions: () => {
          this.hudEl.setAttribute('visible', defaultShowHud);
          this.updateHudText();
        },
        teleportTo: (bm) => applyBookmark(bm)
      });
      menuComp.populateFromObject3D(mesh);
    };
    const render2dDrawer = () => {
      const drawer = document.getElementById('drawer-2d');
      const btn = document.getElementById('btn-layers');
      if (!drawer) return;
      if (btn) btn.classList.toggle('active', drawerOpen);
      drawer.style.display = drawerOpen ? 'block' : 'none';
      if (!drawerOpen) return;

      initLayerMenu();
      const menuComp = popupEl.components['vr-layer-menu'];
      if (!menuComp) return;

      drawer.innerHTML = '<h3>Layers &amp; View Bookmarks</h3>';
      menuComp.layers.forEach((layer) => {
        const row = document.createElement('div');
        row.className = 'd2-row';
        const lbl = document.createElement('label');
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = layer.visible;
        chk.addEventListener('change', () => {
          if (typeof menuComp.setLayerVisible === 'function') menuComp.setLayerVisible(layer, chk.checked);
          else {
            layer.visible = chk.checked;
            layer.meshes.forEach((m) => { m.visible = chk.checked; });
          }
        });
        const displayName = layer.label || layer.name || layer.title || layer.id || 'Layer';
        lbl.appendChild(chk);
        lbl.appendChild(document.createTextNode(displayName));
        row.appendChild(lbl);

        if (layer.hasOpacity) {
          const rng = document.createElement('input');
          rng.type = 'range';
          rng.min = '0';
          rng.max = '100';
          rng.value = String(Math.round((layer.opacity ?? 1) * 100));
          const valSpan = document.createElement('span');
          valSpan.className = 'd2-val';
          valSpan.textContent = `${rng.value}%`;
          rng.addEventListener('input', () => {
            const op = Number(rng.value) / 100;
            valSpan.textContent = `${rng.value}%`;
            if (typeof menuComp.setLayerOpacity === 'function') menuComp.setLayerOpacity(layer, op);
            else {
              layer.opacity = op;
              layer.materials.forEach((mat) => {
                mat.opacity = op;
                mat.transparent = op < 0.999;
                mat.depthWrite = op >= 0.999;
                mat.needsUpdate = true;
              });
            }
          });
          row.appendChild(rng);
          row.appendChild(valSpan);
        }
        drawer.appendChild(row);
      });

      const spots = document.createElement('div');
      spots.className = 'd2-spots';
      this.bookmarks.forEach((bm, idx) => {
        const wrap = document.createElement('div');
        wrap.style.cssText = 'display:inline-flex;align-items:center;gap:2px;';
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = bm.label;
        b.addEventListener('click', () => {
          applyBookmark(bm);
          drawerOpen = false;
          render2dDrawer();
        });
        const del = document.createElement('button');
        del.type = 'button';
        del.textContent = '×';
        del.title = 'Remove bookmark';
        del.style.cssText = 'padding:6px 7px;background:#475569;';
        del.addEventListener('click', () => {
          this.bookmarks.splice(idx, 1);
          saveBookmarks(this.bookmarks);
          render2dDrawer();
        });
        wrap.appendChild(b);
        wrap.appendChild(del);
        spots.appendChild(wrap);
      });

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.textContent = '+ Bookmark View';
      addBtn.style.cssText = 'background:#0284c7;border-color:#7dd3fc;';
      addBtn.addEventListener('click', () => {
        const fallback = `View ${this.bookmarks.length + 1}`;
        const name = window.prompt('Bookmark name:', fallback);
        if (name && name.trim()) {
          captureCurrentBookmark(name.trim().slice(0, 18));
          render2dDrawer();
        }
      });
      spots.appendChild(addBtn);

      if (this.bookmarks.length > 0) {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.textContent = 'Copy JSON';
        copyBtn.addEventListener('click', () => {
          const json = JSON.stringify(this.bookmarks, null, 2);
          if (navigator.clipboard) navigator.clipboard.writeText(json).catch(() => {});
          copyBtn.textContent = 'Copied!';
          setTimeout(() => { copyBtn.textContent = 'Copy JSON'; }, 1400);
        });
        spots.appendChild(copyBtn);
      }
      drawer.appendChild(spots);

      const actions = document.createElement('div');
      actions.className = 'd2-actions';
      actions.innerHTML = '<button id="d2-save" type="button">Save Default</button><button id="d2-reset" type="button">Reset Defaults</button>';
      actions.querySelector('#d2-save').addEventListener('click', () => {
        if (typeof menuComp.saveDefaults === 'function') menuComp.saveDefaults();
      });
      actions.querySelector('#d2-reset').addEventListener('click', () => {
        if (typeof menuComp.resetDefaults === 'function') menuComp.resetDefaults();
        render2dDrawer();
      });
      drawer.appendChild(actions);
    };

    const computeMineCenter = () => {
      const v = cfg.views.tabletop;
      const d = cfg.views.desktop || {};
      const scale = d.mineScale || v.mineScale;
      const box = new THREE.Box3().setFromObject(this.mineObj);
      if (!box.isEmpty()) {
        const center = new THREE.Vector3();
        box.getCenter(center);
        this.orbit.target.copy(center);
      } else {
        this.orbit.target.set(v.minePos.x, v.minePos.y, v.minePos.z);
      }
      this.orbit.theta = 0;
      this.orbit.phi = THREE.MathUtils.degToRad(58);
      this.orbit.radius = 1.65 * (0.0016 / (scale || 0.0016));
    };

    let popupOpen = false;
    const togglePopup = () => {
      if (!isHeadsetPresenting()) {
        drawerOpen = !drawerOpen;
        render2dDrawer();
        return;
      }
      popupOpen = !popupOpen;
      popupEl.setAttribute('visible', popupOpen);
      if (!popupOpen && popupEl.components['vr-layer-menu']) {
        popupEl.components['vr-layer-menu'].activeDrag = null;
      }
      if (rayEl) {
        rayEl.setAttribute('raycaster', 'enabled', popupOpen);
        rayEl.setAttribute('raycaster', 'showLine', popupOpen);
      }
      if (popupOpen) {
        initLayerMenu();
        this.rigObj.updateMatrixWorld(true);
        const camPos = new THREE.Vector3();
        const camQuat = new THREE.Quaternion();
        camEl.object3D.getWorldPosition(camPos);
        camEl.object3D.getWorldQuaternion(camQuat);
        const forward = new THREE.Vector3(0, 0, -cfg.popup.distance).applyQuaternion(camQuat);
        popupEl.object3D.position.copy(camPos).add(forward);
        popupEl.object3D.lookAt(camPos);
        popupEl.object3D.updateMatrixWorld(true);
        if (popupEl.components['vr-layer-menu']) popupEl.components['vr-layer-menu'].bringToFront();
      }
    };
    this.applyDefaultView = () => {
      const inVr = isHeadsetPresenting();
      this.rigObj.rotation.order = 'YXZ';
      if (this.mode === 'tabletop') {
        const v = cfg.views.tabletop;
        const d = cfg.views.desktop || {};
        const scale = (!inVr && d.mineScale) ? d.mineScale : v.mineScale;
        this.mineObj.scale.set(scale, scale, scale);
        this.mineObj.position.set(v.minePos.x, v.minePos.y, v.minePos.z);
        this.mineObj.rotation.order = 'YXZ';
        this.mineObj.rotation.set(
          THREE.MathUtils.degToRad(v.mineRot.x),
          THREE.MathUtils.degToRad(v.mineRot.y),
          THREE.MathUtils.degToRad(v.mineRot.z)
        );
        if (!inVr) {
          setMobileGyro(false);
          this.mineObj.updateMatrixWorld(true);
          computeMineCenter();
          syncOrbitCamera();
        } else {
          this.rigObj.position.set(0, 0, 0);
          this.rigObj.rotation.set(0, 0, 0);
        }
      } else {
        const h = cfg.views.human;
        this.mineObj.scale.set(1, 1, 1);
        this.mineObj.position.set(0, 0, 0);
        this.mineObj.rotation.set(0, 0, 0);
        this.rigObj.position.set(h.rigPos.x, h.rigPos.y, h.rigPos.z);
        this.rigObj.rotation.set(0, THREE.MathUtils.degToRad(h.rigRotY), 0);
        if (!inVr) this.camObj.rotation.set(0, 0, 0);
      }
      this.updateHudText();
    };

    this.applyDefaultView();
    mineEl.addEventListener('model-loaded', () => {
      applyTextureFiltering();
      this.applyDefaultView();
      initLayerMenu();
    });
    if (mineEl.getObject3D('mesh')) {
      applyTextureFiltering();
      initLayerMenu();
    }

    scene.addEventListener('enter-vr', () => {
      if (isHeadsetPresenting()) {
        camEl.setAttribute('look-controls', 'enabled: true; magicWindowTrackingEnabled: false');
        if (scene.renderer && scene.renderer.xr && typeof scene.renderer.xr.setFoveation === 'function') {
          scene.renderer.xr.setFoveation(g.foveationLevel);
        }
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          this.rigObj.updateMatrixWorld(true);
          this.applyDefaultView();
        });
      });
    });
    scene.addEventListener('exit-vr', () => {
      camEl.setAttribute('look-controls', 'enabled: false; magicWindowTrackingEnabled: false');
      if (popupOpen) togglePopup();
      requestAnimationFrame(() => this.applyDefaultView());
    });

    leftHand.addEventListener('thumbstickmoved', (e) => { this.leftStick.x = e.detail.x; this.leftStick.y = e.detail.y; });
    rightHand.addEventListener('thumbstickmoved', (e) => { this.rightStick.x = e.detail.x; this.rightStick.y = e.detail.y; });
    leftHand.addEventListener('triggerdown', () => { this.triggers.left = true; });
    leftHand.addEventListener('triggerup', () => { this.triggers.left = false; });
    rightHand.addEventListener('triggerdown', () => { this.triggers.right = true; });
    rightHand.addEventListener('triggerup', () => { this.triggers.right = false; });

    const updateGrab = () => {
      this.rigObj.updateMatrixWorld(true);
      const lp = new THREE.Vector3(), rp = new THREE.Vector3();
      this.leftObj.getWorldPosition(lp);
      this.rightObj.getWorldPosition(rp);
      if (this.mode === 'tabletop' && this.grips.left && this.grips.right) {
        this.prevDist = lp.distanceTo(rp);
        this.prevPos.addVectors(lp, rp).multiplyScalar(0.5);
      } else if (this.grips.right) {
        this.prevPos.copy(rp);
        this.rightObj.getWorldQuaternion(this.prevQuat);
      } else if (this.grips.left) {
        this.prevPos.copy(lp);
        this.leftObj.getWorldQuaternion(this.prevQuat);
      }
    };

    const bindGrip = (handEl, side) => {
      ['gripdown', 'squeezestart'].forEach((evt) => handEl.addEventListener(evt, () => { this.grips[side] = true; updateGrab(); }));
      ['gripup', 'squeezeend'].forEach((evt) => handEl.addEventListener(evt, () => { this.grips[side] = false; updateGrab(); }));
    };
    bindGrip(leftHand, 'left');
    bindGrip(rightHand, 'right');

    const toggleMode = () => {
      this.mode = (this.mode === 'tabletop') ? 'human' : 'tabletop';
      setMobileGyro(this.mode === 'human');
      this.applyDefaultView();
    };
    rightHand.addEventListener('abuttondown', toggleMode);
    leftHand.addEventListener('xbuttondown', toggleMode);
    rightHand.addEventListener('bbuttondown', this.applyDefaultView);
    leftHand.addEventListener('ybuttondown', this.applyDefaultView);

    leftHand.addEventListener('thumbstickdown', togglePopup);
    rightHand.addEventListener('thumbstickdown', togglePopup);

    const keyTarget = (c.toggleKey || 'l').toLowerCase();
    window.addEventListener('keydown', (evt) => {
      if (!evt.key || evt.target.tagName === 'INPUT') return;
      const k = evt.key.toLowerCase();
      this.keys[k] = true;
      if (k === keyTarget) togglePopup();
    });
    window.addEventListener('keyup', (evt) => {
      if (evt.key) this.keys[evt.key.toLowerCase()] = false;
    });

    const btnLayers = document.getElementById('btn-layers');
    const btnMode = document.getElementById('btn-mode');
    const btnReset = document.getElementById('btn-reset');
    if (btnLayers) btnLayers.addEventListener('click', togglePopup);
    if (btnMode) btnMode.addEventListener('click', toggleMode);
    if (btnReset) btnReset.addEventListener('click', this.applyDefaultView);

    const panOrbitTarget = (dx, dy) => {
      const panScale = this.orbit.radius * 0.0014;
      const right = new THREE.Vector3(Math.cos(this.orbit.theta), 0, -Math.sin(this.orbit.theta));
      const up = new THREE.Vector3(0, 1, 0);
      this.orbit.target.addScaledVector(right, -dx * panScale);
      this.orbit.target.addScaledVector(up, dy * panScale);
      syncOrbitCamera();
    };
    const bind2dControls = () => {
      const stickEl = document.getElementById('touch-stick');
      const knobEl = document.getElementById('touch-knob');
      if (stickEl && knobEl) {
        let stickId = null;
        const maxR = 36;
        const updateStick = (clientX, clientY) => {
          const rect = stickEl.getBoundingClientRect();
          const dx = clientX - (rect.left + rect.width * 0.5);
          const dy = clientY - (rect.top + rect.height * 0.5);
          const dist = Math.hypot(dx, dy);
          const clamped = Math.min(dist, maxR);
          const ang = Math.atan2(dy, dx);
          const nx = dist > 4 ? (Math.cos(ang) * clamped) / maxR : 0;
          const ny = dist > 4 ? (Math.sin(ang) * clamped) / maxR : 0;
          knobEl.style.transform = `translate(${nx * maxR}px, ${ny * maxR}px)`;
          this.touchMove.x = nx;
          this.touchMove.y = ny;
        };
        const resetStick = () => {
          stickId = null;
          knobEl.style.transform = 'translate(0px, 0px)';
          this.touchMove.x = 0;
          this.touchMove.y = 0;
        };
        stickEl.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          stickId = e.pointerId;
          stickEl.setPointerCapture(e.pointerId);
          updateStick(e.clientX, e.clientY);
        });
        stickEl.addEventListener('pointermove', (e) => {
          if (e.pointerId === stickId) updateStick(e.clientX, e.clientY);
        });
        stickEl.addEventListener('pointerup', (e) => { if (e.pointerId === stickId) resetStick(); });
        stickEl.addEventListener('pointercancel', resetStick);
      }

      const bindLiftBtn = (id, dir) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.touchLift = dir;
        });
        const stop = () => { if (this.touchLift === dir) this.touchLift = 0; };
        el.addEventListener('pointerup', stop);
        el.addEventListener('pointercancel', stop);
        el.addEventListener('pointerleave', stop);
      };
      bindLiftBtn('btn-fly-up', 1);
      bindLiftBtn('btn-fly-down', -1);

      const canvas = scene.canvas || (scene.renderer && scene.renderer.domElement);
      if (!canvas) return;
      let ptrDown = false, ptrBtn = 0, lastX = 0, lastY = 0;
      let pinchDist = 0, pinchMidX = 0, pinchMidY = 0;
      canvas.style.touchAction = 'none';

      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      canvas.addEventListener('dblclick', () => { if (!isHeadsetPresenting()) this.applyDefaultView(); });
      canvas.addEventListener('pointerdown', (e) => {
        if (isHeadsetPresenting()) return;
        ptrDown = true;
        ptrBtn = e.button;
        lastX = e.clientX;
        lastY = e.clientY;
      });
      window.addEventListener('pointerup', () => { ptrDown = false; });
      window.addEventListener('pointermove', (e) => {
        if (!ptrDown || isHeadsetPresenting()) return;
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        if (this.mode === 'tabletop') {
          if (ptrBtn === 2 || e.shiftKey) {
            panOrbitTarget(dx, dy);
          } else {
            this.orbit.theta -= dx * 0.0065;
            this.orbit.phi = THREE.MathUtils.clamp(this.orbit.phi - dy * 0.006, 0.12, Math.PI - 0.15);
            syncOrbitCamera();
          }
        } else {
          this.rigObj.rotation.y -= dx * 0.004;
          if (!isTouchDevice()) {
            this.rigObj.rotation.x = THREE.MathUtils.clamp(this.rigObj.rotation.x - dy * 0.004, -1.3, 1.3);
          }
        }
      });
      canvas.addEventListener('wheel', (e) => {
        if (isHeadsetPresenting()) return;
        e.preventDefault();
        if (this.mode === 'tabletop') {
          this.orbit.radius = THREE.MathUtils.clamp(this.orbit.radius * (e.deltaY > 0 ? 1.1 : 0.9), 0.18, 6.0);
          syncOrbitCamera();
        } else {
          const fwd = new THREE.Vector3(0, 0, e.deltaY > 0 ? 2.5 : -2.5).applyQuaternion(this.rigObj.quaternion);
          this.rigObj.position.add(fwd);
        }
      }, { passive: false });
      canvas.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
          ptrDown = false;
          pinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
          pinchMidX = (e.touches[0].clientX + e.touches[1].clientX) * 0.5;
          pinchMidY = (e.touches[0].clientY + e.touches[1].clientY) * 0.5;
        }
      }, { passive: true });
      canvas.addEventListener('touchmove', (e) => {
        if (isHeadsetPresenting() || e.touches.length !== 2) return;
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        const mx = (e.touches[0].clientX + e.touches[1].clientX) * 0.5;
        const my = (e.touches[0].clientY + e.touches[1].clientY) * 0.5;
        if (this.mode === 'tabletop') {
          if (pinchDist > 0 && d > 0) {
            this.orbit.radius = THREE.MathUtils.clamp(this.orbit.radius * (pinchDist / d), 0.18, 6.0);
          }
          panOrbitTarget(mx - pinchMidX, my - pinchMidY);
        }
        pinchDist = d;
        pinchMidX = mx;
        pinchMidY = my;
      }, { passive: true });
    };
    if (scene.hasLoaded) bind2dControls();
    else scene.addEventListener('loaded', bind2dControls, { once: true });
  },

  tick: function (time, timeDelta) {
    if (!this.mineObj || !this.cfg) return;
    const c = this.cfg.controls;
    const t = this.cfg.views.tabletop;
    const dt = timeDelta / 1000.0;
    this.rigObj.updateMatrixWorld(true);
    const lp = new THREE.Vector3(), rp = new THREE.Vector3();
    this.leftObj.getWorldPosition(lp);
    this.rightObj.getWorldPosition(rp);

    if (this.mode === 'tabletop') {
      if (Math.abs(this.rightStick.x) > c.stickDeadzone || Math.abs(this.rightStick.y) > c.stickDeadzone) {
        this.mineObj.position.x -= this.rightStick.x * c.tabletopMoveSpeed * dt;
        this.mineObj.position.y += this.rightStick.y * c.tabletopMoveSpeed * dt;
      }
      if (Math.abs(this.leftStick.y) > c.stickDeadzone) {
        if (this.triggers.left || this.triggers.right) {
          const zoomFactor = 1.0 + (-this.leftStick.y * c.tabletopZoomRate * dt);
          const nextScale = THREE.MathUtils.clamp(this.mineObj.scale.x * zoomFactor, t.minScale, t.maxScale);
          this.mineObj.scale.set(nextScale, nextScale, nextScale);
        } else {
          this.mineObj.position.z -= this.leftStick.y * c.tabletopMoveSpeed * dt;
        }
      }
      if (Math.abs(this.leftStick.x) > c.stickDeadzone) {
        this.mineObj.rotateOnWorldAxis(
          new THREE.Vector3(0, 1, 0),
          this.leftStick.x * THREE.MathUtils.degToRad(c.tabletopSpinDegPerSec) * dt
        );
      }
      if (this.grips.left && this.grips.right) {
        const currDist = lp.distanceTo(rp);
        const currMid = new THREE.Vector3().addVectors(lp, rp).multiplyScalar(0.5);
        if (this.prevDist > 0.02 && currDist > 0.02) {
          const ratio = currDist / this.prevDist;
          this.mineObj.position.sub(currMid).multiplyScalar(ratio).add(currMid);
          this.mineObj.scale.multiplyScalar(ratio);
        }
        this.mineObj.position.add(new THREE.Vector3().subVectors(currMid, this.prevPos));
        this.prevDist = currDist;
        this.prevPos.copy(currMid);
      } else if (this.grips.right || this.grips.left) {
        const handObj = this.grips.right ? this.rightObj : this.leftObj;
        const currPos = this.grips.right ? rp : lp;
        const currQuat = new THREE.Quaternion();
        handObj.getWorldQuaternion(currQuat);
        const deltaPos = new THREE.Vector3().subVectors(currPos, this.prevPos);
        const deltaQuat = currQuat.clone().multiply(this.prevQuat.clone().invert());
        this.mineObj.position.sub(currPos).applyQuaternion(deltaQuat).add(currPos).add(deltaPos);
        this.mineObj.quaternion.premultiply(deltaQuat);
        this.prevPos.copy(currPos);
        this.prevQuat.copy(currQuat);
      }
    } else {
      const sprintMult = (this.triggers.left || this.triggers.right || this.keys.shift) ? c.sprintMultiplier : 1.0;
      const walkSpeed = c.humanWalkSpeed * sprintMult;
      const liftSpeed = c.humanLiftSpeed * sprintMult;
      const keyX = (this.keys.d || this.keys.arrowright ? 1 : 0) - (this.keys.a || this.keys.arrowleft ? 1 : 0);
      const keyY = (this.keys.s || this.keys.arrowdown ? 1 : 0) - (this.keys.w || this.keys.arrowup ? 1 : 0);
      const moveX = Math.abs(this.leftStick.x) > c.stickDeadzone
        ? this.leftStick.x
        : (this.touchMove.x !== 0 ? this.touchMove.x : keyX);
      const moveY = Math.abs(this.leftStick.y) > c.stickDeadzone
        ? this.leftStick.y
        : (this.touchMove.y !== 0 ? this.touchMove.y : keyY);

      if (moveX !== 0 || moveY !== 0) {
        const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camObj.getWorldQuaternion(new THREE.Quaternion()));
        forward.y = 0;
        forward.normalize();
        const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
        this.rigObj.position.x += (forward.x * -moveY + right.x * moveX) * walkSpeed * dt;
        this.rigObj.position.z += (forward.z * -moveY + right.z * moveX) * walkSpeed * dt;
      }
      const keyLift = (this.keys.e || this.keys[' '] ? 1 : 0) - (this.keys.q || this.keys.c ? 1 : 0) || this.touchLift;
      if (Math.abs(this.rightStick.y) > c.humanRightStickDeadzone || keyLift !== 0) {
        const liftVal = Math.abs(this.rightStick.y) > c.humanRightStickDeadzone ? -this.rightStick.y : keyLift;
        this.rigObj.position.y += liftVal * liftSpeed * dt;
      }
      if (Math.abs(this.rightStick.x) > c.humanRightStickDeadzone) {
        this.rigObj.rotation.y -= THREE.MathUtils.degToRad(this.rightStick.x * c.humanTurnDegPerSec * dt);
      }
      if (this.grips.right || this.grips.left) {
        const currPos = this.grips.right ? rp : lp;
        this.rigObj.position.sub(new THREE.Vector3().subVectors(currPos, this.prevPos));
        this.rigObj.updateMatrixWorld(true);
        (this.grips.right ? this.rightObj : this.leftObj).getWorldPosition(this.prevPos);
      }
    }
  }
});
