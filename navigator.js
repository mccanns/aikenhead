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
      rigPos: { x: -349.25, y: 26.6, z: -291.35 },
      rigRotY: 180,
      corridorWalk: false,
      corridorEyeHeight: 1.25
    }
  },
  controls: {
    tabletopMoveSpeed: 0.85,
    tabletopSpinDegPerSec: 65,
    tabletopZoomRate: 0.9,
    humanWalkSpeed: 4.5,
    humanLiftSpeed: 3.5,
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
    bgColor: '#0f172a',
    accentColor: '#38bdf8',
    saveColor: '#15803d',
    resetColor: '#b91c1c',
    showHud: false
  },
  layers: {}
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
    layers: userCfg.layers || {}
  };
}
function readSavedPrefs() {
  try {
    const raw = window.localStorage.getItem('aikenhead_vr_defaults_v1');
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function extractTeleports(raw) {
  if (!raw || typeof raw !== 'object') return [];
  const entries = Array.isArray(raw)
    ? raw.map((item, i) => [item.name || item.label || `Spot ${i + 1}`, item])
    : Object.entries(raw);
  const out = [];
  entries.forEach(([key, val]) => {
    const pt = (val && (val.rigPos || val.pos || val.position)) || val;
    if (pt && typeof pt.x === 'number' && typeof pt.y === 'number' && typeof pt.z === 'number') {
      out.push({ label: String(key).slice(0, 14), x: pt.x, y: pt.y, z: pt.z, rotY: val.rigRotY || 0 });
    }
  });
  return out;
}

AFRAME.registerComponent('dual-mode-navigator', {
  init: async function () {
    const [cfg, rawSpawns] = await Promise.all([
      loadViewerConfig(),
      loadJsonSafe('./spawn_points.json')
    ]);
    this.cfg = cfg;
    const c = cfg.controls;
    const g = cfg.graphics;
    const scene = this.el;

    const isHeadsetPresenting = () =>
      Boolean(scene.renderer && scene.renderer.xr && scene.renderer.xr.isPresenting);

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
    this.corridorWalk = saved && typeof saved.corridorWalk === 'boolean'
      ? saved.corridorWalk
      : Boolean(cfg.views.human.corridorWalk);
    this.roadMeshes = [];
    this.downRay = new THREE.Raycaster();
    this.downDir = new THREE.Vector3(0, -1, 0);
    this.probeOrigin = new THREE.Vector3();
    this.grips = { left: false, right: false };
    this.triggers = { left: false, right: false };
    this.leftStick = { x: 0, y: 0 };
    this.rightStick = { x: 0, y: 0 };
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
    camEl.setAttribute('look-controls', 'enabled: false');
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

    this.updateHudText = () => {
      if (this.mode === 'tabletop') {
        this.hudEl.setAttribute('value', 'TABLETOP: L-Stick Spin/Depth (+Trigger Zoom) | R-Stick Pan | Grip Grab | Stick Click Menu | A/X Human | B/Y Reset');
      } else if (this.corridorWalk) {
        this.hudEl.setAttribute('value', 'CORRIDOR WALK: L-Stick Walk | R-Stick Turn | Stick Click Menu | A/X Tabletop | B/Y Reset');
      } else {
        this.hudEl.setAttribute('value', 'HUMAN FLY: L-Stick Move | R-Stick Lift/Turn | Trigger Sprint | Stick Click Menu | A/X Tabletop | B/Y Reset');
      }
      keepHudOnTop();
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

    const teleports = extractTeleports(rawSpawns);
    const initLayerMenu = () => {
      const mesh = mineEl.getObject3D('mesh');
      const menuComp = popupEl.components['vr-layer-menu'];
      if (!mesh || !menuComp || menuComp.layers.length > 0) return;

      this.roadMeshes = [];
      mesh.traverse((node) => {
        const tag = `${node.name || ''} ${(node.parent && node.parent.name) || ''}`;
        if (node.isMesh && /_roads_/i.test(tag)) this.roadMeshes.push(node);
      });

      menuComp.setConfig(cfg);
      menuComp.setTeleports(teleports);
      menuComp.setActions({
        getHudVisible: () => this.hudEl.getAttribute('visible') !== false,
        setHudVisible: (v) => this.hudEl.setAttribute('visible', v),
        getCorridorWalk: () => this.corridorWalk,
        setCorridorWalk: (v) => {
          this.corridorWalk = v;
          this.updateHudText();
        },
        resetOptions: () => {
          this.corridorWalk = Boolean(cfg.views.human.corridorWalk);
          this.hudEl.setAttribute('visible', defaultShowHud);
          this.updateHudText();
        },
        teleportTo: (tp) => {
          this.mode = 'human';
          this.applyDefaultView();
          this.rigObj.position.set(tp.x, tp.y, tp.z);
          this.rigObj.rotation.set(0, THREE.MathUtils.degToRad(tp.rotY || 0), 0);
        }
      });
      menuComp.populateFromObject3D(mesh);
    };
    let popupOpen = false;
    const togglePopup = () => {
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
        if (!inVr && d.camPos) {
          this.rigObj.position.set(d.camPos.x, d.camPos.y, d.camPos.z);
          const dy = v.minePos.y - d.camPos.y;
          const dz = Math.abs(v.minePos.z - d.camPos.z) || 1;
          this.rigObj.rotation.set(Math.atan2(dy, dz), 0, 0);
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
        camEl.setAttribute('look-controls', 'enabled: true');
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
      camEl.setAttribute('look-controls', 'enabled: false');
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

    const toggleMode = () => { this.mode = (this.mode === 'tabletop') ? 'human' : 'tabletop'; this.applyDefaultView(); };
    rightHand.addEventListener('abuttondown', toggleMode);
    leftHand.addEventListener('xbuttondown', toggleMode);
    rightHand.addEventListener('bbuttondown', this.applyDefaultView);
    leftHand.addEventListener('ybuttondown', this.applyDefaultView);

    leftHand.addEventListener('thumbstickdown', togglePopup);
    rightHand.addEventListener('thumbstickdown', togglePopup);
    const keyTarget = (c.toggleKey || 'l').toLowerCase();
    window.addEventListener('keydown', (evt) => {
      if (evt.key && evt.key.toLowerCase() === keyTarget) togglePopup();
    });

    const bind2dControls = () => {
      const canvas = scene.canvas || (scene.renderer && scene.renderer.domElement);
      if (!canvas) return;
      let ptrDown = false, ptrBtn = 0, lastX = 0, lastY = 0, pinchDist = 0;
      canvas.style.touchAction = 'none';
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      canvas.addEventListener('pointerdown', (e) => {
        if (isHeadsetPresenting()) return;
        ptrDown = true; ptrBtn = e.button; lastX = e.clientX; lastY = e.clientY;
      });
      window.addEventListener('pointerup', () => { ptrDown = false; });
      window.addEventListener('pointermove', (e) => {
        if (!ptrDown || isHeadsetPresenting()) return;
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        lastX = e.clientX; lastY = e.clientY;
        if (this.mode === 'tabletop') {
          if (ptrBtn === 2 || e.shiftKey) {
            this.mineObj.position.x += dx * 0.0018;
            this.mineObj.position.y -= dy * 0.0018;
          } else {
            this.mineObj.rotation.y += dx * 0.007;
            this.mineObj.rotation.x = THREE.MathUtils.clamp(this.mineObj.rotation.x + dy * 0.006, -1.2, 1.2);
          }
        } else {
          this.rigObj.rotation.y -= dx * 0.004;
          this.rigObj.rotation.x = THREE.MathUtils.clamp(this.rigObj.rotation.x - dy * 0.004, -1.3, 1.3);
        }
      });
      canvas.addEventListener('wheel', (e) => {
        if (isHeadsetPresenting()) return;
        e.preventDefault();
        const t = cfg.views.tabletop;
        if (this.mode === 'tabletop') {
          const next = THREE.MathUtils.clamp(this.mineObj.scale.x * (e.deltaY > 0 ? 0.9 : 1.11), t.minScale, t.maxScale);
          this.mineObj.scale.set(next, next, next);
        } else {
          const fwd = new THREE.Vector3(0, 0, e.deltaY > 0 ? 2.5 : -2.5).applyQuaternion(this.rigObj.quaternion);
          this.rigObj.position.add(fwd);
        }
      }, { passive: false });
      canvas.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
          pinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        }
      }, { passive: true });
      canvas.addEventListener('touchmove', (e) => {
        if (isHeadsetPresenting() || e.touches.length !== 2) return;
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        if (pinchDist > 0 && this.mode === 'tabletop') {
          const t = cfg.views.tabletop;
          const next = THREE.MathUtils.clamp(this.mineObj.scale.x * (d / pinchDist), t.minScale, t.maxScale);
          this.mineObj.scale.set(next, next, next);
        }
        pinchDist = d;
      }, { passive: true });
    };
    if (scene.hasLoaded) bind2dControls();
    else scene.addEventListener('loaded', bind2dControls, { once: true });
  },

  sampleRoadFloor: function (x, z, refFloorY) {
    if (!this.roadMeshes || this.roadMeshes.length === 0) return null;
    this.probeOrigin.set(x, refFloorY + 0.8, z);
    this.downRay.set(this.probeOrigin, this.downDir);
    this.downRay.far = 3.0;
    const hits = this.downRay.intersectObjects(this.roadMeshes, false);
    return hits.length > 0 ? hits[0].point.y : null;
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
      const sprintMult = (this.triggers.left || this.triggers.right) ? c.sprintMultiplier : 1.0;
      const walkSpeed = c.humanWalkSpeed * sprintMult;
      const liftSpeed = c.humanLiftSpeed * sprintMult;
      if (Math.abs(this.leftStick.x) > c.stickDeadzone || Math.abs(this.leftStick.y) > c.stickDeadzone) {
        const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camObj.getWorldQuaternion(new THREE.Quaternion()));
        forward.y = 0;
        forward.normalize();
        const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
        const dx = (forward.x * -this.leftStick.y + right.x * this.leftStick.x) * walkSpeed * dt;
        const dz = (forward.z * -this.leftStick.y + right.z * this.leftStick.x) * walkSpeed * dt;

        if (this.corridorWalk && this.roadMeshes.length > 0) {
          const eyeH = this.cfg.views.human.corridorEyeHeight || 1.25;
          const fx = this.sampleRoadFloor(this.rigObj.position.x + dx, this.rigObj.position.z, this.rigObj.position.y - eyeH);
          if (fx !== null) {
            this.rigObj.position.x += dx;
            this.rigObj.position.y = fx + eyeH;
          }
          const fz = this.sampleRoadFloor(this.rigObj.position.x, this.rigObj.position.z + dz, this.rigObj.position.y - eyeH);
          if (fz !== null) {
            this.rigObj.position.z += dz;
            this.rigObj.position.y = fz + eyeH;
          }
        } else {
          this.rigObj.position.x += dx;
          this.rigObj.position.z += dz;
        }
      }
      if (!this.corridorWalk && Math.abs(this.rightStick.y) > c.humanRightStickDeadzone) {
        this.rigObj.position.y += -this.rightStick.y * liftSpeed * dt;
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
