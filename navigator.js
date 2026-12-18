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
    humanLabel: 'Human View',
    tabletopLabel: 'Tabletop View',
    desktop: { camPos: { x: 0, y: 1.85, z: 0.15 }, mineScale: 0.0016 },
    tabletop: {
      minePos: { x: 0, y: 0.9, z: -1.2 },
      mineRot: { x: 0, y: 0, z: 0 },
      mineScale: 0.0008,
      minScale: 0.0002,
      maxScale: 0.015
    },
    human: { rigPos: { x: -344.5, y: 26.6, z: -296.0 }, rigRotY: 135 }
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
    bgColor: '#1e293b',
    accentColor: '#38bdf8',
    saveColor: '#16a34a',
    resetColor: '#dc2626',
    showHud: false
  },
  layers: {},
  bookmarks: [],
  sources: []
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
      humanLabel: (userCfg.views && userCfg.views.humanLabel) || DEFAULT_CONFIG.views.humanLabel,
      tabletopLabel: (userCfg.views && userCfg.views.tabletopLabel) || DEFAULT_CONFIG.views.tabletopLabel,
      desktop: { ...DEFAULT_CONFIG.views.desktop, ...((userCfg.views && userCfg.views.desktop) || {}) },
      tabletop: { ...DEFAULT_CONFIG.views.tabletop, ...((userCfg.views && userCfg.views.tabletop) || {}) },
      human: { ...DEFAULT_CONFIG.views.human, ...((userCfg.views && userCfg.views.human) || {}) }
    },
    controls: { ...DEFAULT_CONFIG.controls, ...(userCfg.controls || {}) },
    popup: { ...DEFAULT_CONFIG.popup, ...(userCfg.popup || {}) },
    layers: userCfg.layers || {},
    bookmarks: Array.isArray(userCfg.bookmarks) ? userCfg.bookmarks : [],
    sources: Array.isArray(userCfg.sources) ? userCfg.sources : []
  };
}

const DEFAULTS_KEY = 'aikenhead_vr_defaults_v1';
const BOOKMARKS_KEY = 'aikenhead_view_bookmarks_v1';

function readSavedPrefs() {
  try {
    const raw = window.localStorage.getItem(DEFAULTS_KEY);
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

function buildLayerGroups(rootObj, layersCfg, savedPrefs) {
  const shaftRe = /shaft|pit|borehole|no1|no2|downcast|upcast|column|tube|winding/i;
  const seamDefs = [
    { key: 'jewel', label: 'Jewel', regex: /jewel/i },
    { key: 'upper', label: 'Upper', regex: /upper/i },
    { key: 'ell', label: 'Ell', regex: /\bell\b|ell_|_ell/i },
    { key: 'rough', label: 'Rough Main', regex: /rough/i },
    { key: 'humph', label: 'Humph', regex: /humph/i },
    { key: 'splint', label: 'Splint & Foot', regex: /splint|foot/i }
  ];

  const defs = [
    { key: 'surface', fallback: 'Surface', hasOpacity: true, defaultVisible: true, pat: 'surface|terrain|ground|dem|dtm|dsm|lidar|sat|hillshade|slope|building|roof|wall' },
    { key: 'mine', fallback: 'Mine Workings', hasOpacity: true, defaultVisible: true, pat: 'mine|seam|jewel|upper|ell|rough|humph|splint|stoop|room|working|gallery|colliery|underground' },
    { key: 'roads', fallback: 'Roads', hasOpacity: false, defaultVisible: true, pat: 'road|roadway|street|lane|avenue|drive|highway|track|footpath|path' },
    { key: 'faults', fallback: 'Faults', hasOpacity: true, defaultVisible: false, pat: 'fault|dyke|dike|throw|plane|fracture|slip' }
  ];

  const groups = defs.map((d) => {
    const u = layersCfg[d.key] || {};
    const savedL = savedPrefs && savedPrefs.layers && savedPrefs.layers[d.key];
    const initVis = u.defaultVisible !== undefined ? Boolean(u.defaultVisible) : d.defaultVisible;
    return {
      key: d.key,
      label: u.label || d.fallback,
      hasOpacity: u.hasOpacity !== undefined ? Boolean(u.hasOpacity) : d.hasOpacity,
      defaultVisible: initVis,
      cfgDefaultOpacity: typeof u.defaultOpacity === 'number' ? u.defaultOpacity : null,
      defaultOpacity: typeof u.defaultOpacity === 'number' ? u.defaultOpacity : 1.0,
      visible: savedL && typeof savedL.visible === 'boolean' ? savedL.visible : initVis,
      savedOpacity: savedL && typeof savedL.opacity === 'number' ? savedL.opacity : null,
      opacity: 1.0,
      regex: new RegExp(u.pattern || d.pat, 'i'),
      expanded: false,
      children: [],
      meshes: [],
      materials: []
    };
  });

  const savedRoadSubs = (savedPrefs && savedPrefs.layers && savedPrefs.layers.roads && savedPrefs.layers.roads.children) || {};
  const roadChildren = [
    ...seamDefs.map((s) => ({
      key: s.key,
      label: s.label,
      regex: s.regex,
      defaultVisible: true,
      visible: typeof savedRoadSubs[s.key] === 'boolean' ? savedRoadSubs[s.key] : true,
      meshes: []
    })),
    {
      key: 'other',
      label: 'Shafts & Other',
      regex: null,
      defaultVisible: true,
      visible: typeof savedRoadSubs.other === 'boolean' ? savedRoadSubs.other : true,
      meshes: []
    }
  ];

  const seenMats = groups.map(() => new Set());
  const box = new THREE.Box3();
  const size = new THREE.Vector3();

  rootObj.traverse((node) => {
    if (!node.isMesh) return;
    const tag = `${node.name || ''} ${(node.parent && node.parent.name) || ''} ${(node.material && node.material.name) || ''}`;
    box.setFromObject(node);
    box.getSize(size);
    const isVerticalShaft = !box.isEmpty() && size.y > 15 && size.y > Math.max(size.x, size.z) * 3.5;

    let idx = 1;
    if (groups[3].regex.test(tag)) {
      idx = 3;
    } else if (shaftRe.test(tag) || isVerticalShaft || groups[2].regex.test(tag)) {
      idx = 2;
    } else if (groups[0].regex.test(tag)) {
      idx = 0;
    }

    groups[idx].meshes.push(node);

    if (idx === 2) {
      let matchedChild = roadChildren[roadChildren.length - 1];
      if (!shaftRe.test(tag) && !isVerticalShaft) {
        const found = seamDefs.find((s) => s.regex.test(tag));
        if (found) {
          matchedChild = roadChildren.find((rc) => rc.key === found.key);
        }
      }
      matchedChild.meshes.push(node);
    }

    const mats = Array.isArray(node.material) ? node.material : [node.material];
    mats.forEach((m, mi) => {
      if (!m) return;
      if (!m.userData._clonedForLayer) {
        const cloned = m.clone();
        cloned.userData._clonedForLayer = true;
        if (Array.isArray(node.material)) node.material[mi] = cloned;
        else node.material = cloned;
        m = cloned;
      }
      if (!seenMats[idx].has(m)) {
        seenMats[idx].add(m);
        groups[idx].materials.push(m);
      }
    });
  });

  groups[2].children = roadChildren.filter((rc) => rc.meshes.length > 0);

  groups.forEach((g) => {
    const glbOp = g.materials.length > 0 && typeof g.materials[0].opacity === 'number' ? g.materials[0].opacity : 1.0;
    g.defaultOpacity = g.cfgDefaultOpacity !== null ? g.cfgDefaultOpacity : glbOp;
    g.opacity = g.savedOpacity !== null ? g.savedOpacity : g.defaultOpacity;
  });

  return groups.filter((g) => g.meshes.length > 0);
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
    let showHud = saved && typeof saved.showHud === 'boolean' ? saved.showHud : defaultShowHud;

    this.mode = cfg.views.defaultMode || 'tabletop';
    this.bookmarks = loadBookmarks(cfg.bookmarks);
    this.layerGroups = [];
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
    hud.setAttribute('visible', showHud);
    camEl.appendChild(hud);
    const keepHudOnTop = () => {
      hud.object3D.traverse((obj) => {
        obj.renderOrder = 9998;
        if (obj.material) { obj.material.depthTest = false; obj.material.depthWrite = false; }
      });
    };
    hud.addEventListener('textfontset', keepHudOnTop);

    let rayEl = null;
    let rayDot = null;
    const makeHand = (handSide, color, withRay) => {
      const hand = document.createElement('a-entity');
      hand.setAttribute('oculus-touch-controls', 'hand: ' + handSide);
      if (withRay) {
        rayEl = document.createElement('a-entity');
        rayEl.setAttribute('rotation', `${c.rayPitchDeg} 0 0`);
        rayEl.setAttribute(
          'raycaster',
          `objects: .vr-ui-panel; far: ${c.rayFar}; enabled: false; showLine: true; lineColor: ${cfg.popup.accentColor}; lineOpacity: 0.9`
        );
        rayEl.setAttribute('line', 'visible: false');
        hand.appendChild(rayEl);

        rayDot = document.createElement('a-sphere');
        rayDot.setAttribute('radius', '0.012');
        rayDot.setAttribute('material', 'color: #facc15; shader: flat; transparent: true; opacity: 0.99; depthTest: false; depthWrite: false');
        rayDot.setAttribute('visible', 'false');
        scene.appendChild(rayDot);
        rayDot.addEventListener('loaded', () => {
          const mesh = rayDot.getObject3D('mesh');
          if (mesh) mesh.renderOrder = 10000;
        });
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

    this.mineObj = mineEl.object3D;
    this.rigObj = rigEl.object3D;
    this.camObj = camEl.object3D;
    this.leftObj = leftHand.object3D;
    this.rightObj = rightHand.object3D;
    this.hudEl = hud;

    const uiCanvas = document.getElementById('ui-canvas-2d');
    const uiCtx = uiCanvas.getContext('2d');
    let vrTex = new THREE.CanvasTexture(uiCanvas);
    vrTex.colorSpace = THREE.SRGBColorSpace;
    vrTex.anisotropy = 8;

    const vrPanelEl = document.createElement('a-plane');
    vrPanelEl.classList.add('vr-ui-panel');
    vrPanelEl.setAttribute('visible', 'false');
    vrPanelEl.setAttribute('width', String(cfg.popup.panelWidth));
    vrPanelEl.setAttribute('height', '1');
    vrPanelEl.object3D.scale.set(1, (cfg.popup.panelWidth * uiCanvas.height) / uiCanvas.width, 1);
    vrPanelEl.setAttribute('material', 'shader: flat; side: double; transparent: true');
    scene.appendChild(vrPanelEl);
    vrPanelEl.addEventListener('loaded', () => {
      const mesh = vrPanelEl.getObject3D('mesh');
      if (mesh && mesh.material) {
        mesh.material.map = vrTex;
        mesh.material.depthTest = false;
        mesh.material.needsUpdate = true;
        mesh.renderOrder = 9999;
      }
    });

    const applyLayerState = (layer) => {
      if (layer.children && layer.children.length > 0) {
        layer.children.forEach((sub) => {
          const vis = layer.visible && sub.visible;
          sub.meshes.forEach((m) => { m.visible = vis; });
        });
      } else {
        layer.meshes.forEach((m) => { m.visible = layer.visible; });
      }
      const op = layer.hasOpacity ? layer.opacity : 1.0;
      layer.materials.forEach((mat) => {
        mat.opacity = op;
        mat.transparent = op < 0.999;
        mat.depthWrite = op >= 0.999;
        mat.needsUpdate = true;
      });
    };

    let hitBoxes = [];
    let activeSlider = null;
    let menuOpen = false;

    const roundRect = (x, y, w, h, r) => {
      uiCtx.beginPath();
      uiCtx.roundRect(x, y, w, h, r);
    };

    const drawUi = () => {
      const W = uiCanvas.width;
      const inVr = isHeadsetPresenting();
      const extraSubRows = this.layerGroups.reduce((acc, l) => {
        if (l.expanded && l.children && l.children.length > 0) {
          return acc + Math.ceil(l.children.length / 2);
        }
        return acc;
      }, 0);
      const rows = this.layerGroups.length + (inVr ? 1 : 0);
      const bmRows = Math.max(1, Math.ceil((this.bookmarks.length + 2) / 3));
      const H = Math.max(440, 130 + rows * 68 + extraSubRows * 52 + bmRows * 56 + 96);
      if (uiCanvas.height !== H) {
        uiCanvas.height = H;
        vrPanelEl.object3D.scale.y = (cfg.popup.panelWidth * H) / W;
        const mesh = vrPanelEl.getObject3D('mesh');
        if (mesh && mesh.material) {
          if (vrTex) vrTex.dispose();
          vrTex = new THREE.CanvasTexture(uiCanvas);
          vrTex.colorSpace = THREE.SRGBColorSpace;
          vrTex.minFilter = THREE.LinearFilter;
          vrTex.magFilter = THREE.LinearFilter;
          mesh.material.map = vrTex;
          mesh.material.needsUpdate = true;
        }
      }

      hitBoxes = [];
      uiCtx.clearRect(0, 0, W, H);
      roundRect(0, 0, W, H, 24);
      uiCtx.fillStyle = cfg.popup.bgColor || '#1e293b';
      uiCtx.fill();
      uiCtx.lineWidth = 3;
      uiCtx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      uiCtx.stroke();

      uiCtx.fillStyle = '#f8fafc';
      uiCtx.font = '700 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      uiCtx.textAlign = 'left';
      uiCtx.textBaseline = 'middle';
      uiCtx.fillText('Layers & View Bookmarks', 32, 46);

      uiCtx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      uiCtx.lineWidth = 2;
      uiCtx.beginPath();
      uiCtx.moveTo(32, 82);
      uiCtx.lineTo(W - 32, 82);
      uiCtx.stroke();

      let y = 122;
      this.layerGroups.forEach((layer) => {
        const hasChildren = layer.children && layer.children.length > 0;

        roundRect(32, y - 18, 36, 36, 8);
        uiCtx.fillStyle = layer.visible ? cfg.popup.accentColor : '#334155';
        uiCtx.fill();
        uiCtx.strokeStyle = layer.visible ? '#7dd3fc' : '#64748b';
        uiCtx.stroke();
        if (layer.visible) {
          uiCtx.strokeStyle = '#0f172a';
          uiCtx.lineWidth = 4;
          uiCtx.beginPath();
          uiCtx.moveTo(41, y);
          uiCtx.lineTo(48, y + 8);
          uiCtx.lineTo(60, y - 8);
          uiCtx.stroke();
        }
        hitBoxes.push({
          x: 28, y: y - 24, w: hasChildren ? 150 : 260, h: 48,
          onClick: () => {
            layer.visible = !layer.visible;
            if (hasChildren && layer.visible && layer.children.every((c) => !c.visible)) {
              layer.children.forEach((c) => { c.visible = true; });
            }
            applyLayerState(layer);
            drawUi();
          }
        });

        uiCtx.fillStyle = '#f1f5f9';
        uiCtx.font = '600 25px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        uiCtx.textAlign = 'left';
        uiCtx.fillText(layer.label, 84, y);

        if (hasChildren) {
          const tx = 188, tw = 114, th = 36;
          roundRect(tx, y - 18, tw, th, 8);
          uiCtx.fillStyle = layer.expanded ? '#334155' : 'rgba(51, 65, 85, 0.55)';
          uiCtx.fill();
          uiCtx.lineWidth = 2;
          uiCtx.strokeStyle = layer.expanded ? cfg.popup.accentColor : '#64748b';
          uiCtx.stroke();
          uiCtx.fillStyle = '#e2e8f0';
          uiCtx.font = '600 19px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          uiCtx.textAlign = 'center';
          uiCtx.fillText(`${layer.expanded ? '▾' : '▸'} Seams`, tx + tw * 0.5, y);
          hitBoxes.push({
            x: tx, y: y - 22, w: tw, h: 44,
            onClick: () => { layer.expanded = !layer.expanded; drawUi(); }
          });
        }

        if (layer.hasOpacity) {
          const sx = 320, sw = 320;
          roundRect(sx, y - 7, sw, 14, 7);
          uiCtx.fillStyle = '#334155';
          uiCtx.fill();
          roundRect(sx, y - 7, sw * layer.opacity, 14, 7);
          uiCtx.fillStyle = cfg.popup.accentColor;
          uiCtx.fill();
          uiCtx.beginPath();
          uiCtx.arc(sx + sw * layer.opacity, y, 16, 0, Math.PI * 2);
          uiCtx.fillStyle = '#f8fafc';
          uiCtx.fill();
          uiCtx.lineWidth = 3;
          uiCtx.strokeStyle = cfg.popup.accentColor;
          uiCtx.stroke();

          uiCtx.fillStyle = '#cbd5e1';
          uiCtx.font = '600 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          uiCtx.textAlign = 'right';
          uiCtx.fillText(`${Math.round(layer.opacity * 100)}%`, W - 32, y);

          hitBoxes.push({
            x: sx - 16, y: y - 24, w: sw + 32, h: 48,
            slider: { layer, sx, sw }
          });
        }
        y += 68;

        if (hasChildren && layer.expanded) {
          const colW = (W - 116) * 0.5;
          layer.children.forEach((sub, si) => {
            const col = si % 2;
            const cx = 72 + col * (colW + 16);
            const active = layer.visible && sub.visible;

            roundRect(cx, y - 15, 30, 30, 6);
            uiCtx.fillStyle = active ? cfg.popup.accentColor : '#334155';
            uiCtx.fill();
            uiCtx.lineWidth = 2;
            uiCtx.strokeStyle = active ? '#7dd3fc' : '#64748b';
            uiCtx.stroke();
            if (active) {
              uiCtx.strokeStyle = '#0f172a';
              uiCtx.lineWidth = 3.5;
              uiCtx.beginPath();
              uiCtx.moveTo(cx + 7, y);
              uiCtx.lineTo(cx + 13, y + 6);
              uiCtx.lineTo(cx + 23, y - 7);
              uiCtx.stroke();
            }

            uiCtx.fillStyle = active ? '#e2e8f0' : '#94a3b8';
            uiCtx.font = '500 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
            uiCtx.textAlign = 'left';
            uiCtx.fillText(sub.label, cx + 42, y);

            hitBoxes.push({
              x: cx - 4, y: y - 22, w: colW, h: 44,
              onClick: () => {
                if (!layer.visible) {
                  layer.visible = true;
                  layer.children.forEach((c) => { c.visible = (c === sub); });
                } else {
                  sub.visible = !sub.visible;
                  if (layer.children.every((c) => !c.visible)) {
                    layer.visible = false;
                  }
                }
                applyLayerState(layer);
                drawUi();
              }
            });

            if (col === 1 || si === layer.children.length - 1) {
              y += 52;
            }
          });
          y += 8;
        }
      });

      if (inVr) {
        roundRect(32, y - 18, 36, 36, 8);
        uiCtx.fillStyle = showHud ? cfg.popup.accentColor : '#334155';
        uiCtx.fill();
        uiCtx.strokeStyle = showHud ? '#7dd3fc' : '#64748b';
        uiCtx.stroke();
        if (showHud) {
          uiCtx.strokeStyle = '#0f172a';
          uiCtx.lineWidth = 4;
          uiCtx.beginPath();
          uiCtx.moveTo(41, y);
          uiCtx.lineTo(48, y + 8);
          uiCtx.lineTo(60, y - 8);
          uiCtx.stroke();
        }
        uiCtx.fillStyle = '#f1f5f9';
        uiCtx.font = '600 25px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        uiCtx.textAlign = 'left';
        uiCtx.fillText('VR Controls HUD', 84, y);
        hitBoxes.push({
          x: 28, y: y - 24, w: 300, h: 48,
          onClick: () => { showHud = !showHud; this.hudEl.setAttribute('visible', showHud); drawUi(); }
        });
        y += 48;
      }

      let bx = 32;
      const bw = 222, bh = 44, gap = 14;
      const placePill = (label, bg, border, onClick, onDel) => {
        if (bx + bw > W - 28) { bx = 32; y += bh + 12; }
        const mainW = onDel ? bw - 38 : bw;
        roundRect(bx, y, mainW, bh, 10);
        uiCtx.fillStyle = bg;
        uiCtx.fill();
        uiCtx.lineWidth = 2;
        uiCtx.strokeStyle = border;
        uiCtx.stroke();
        uiCtx.fillStyle = '#f8fafc';
        uiCtx.font = '600 21px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        uiCtx.textAlign = 'center';
        uiCtx.fillText(label, bx + mainW * 0.5, y + bh * 0.5);
        hitBoxes.push({ x: bx, y, w: mainW, h: bh, onClick });
        if (onDel) {
          roundRect(bx + mainW + 4, y, 34, bh, 8);
          uiCtx.fillStyle = '#475569';
          uiCtx.fill();
          uiCtx.fillStyle = '#f8fafc';
          uiCtx.fillText('×', bx + mainW + 21, y + bh * 0.5);
          hitBoxes.push({ x: bx + mainW + 4, y, w: 34, h: bh, onClick: onDel });
        }
        bx += bw + gap;
      };

      this.bookmarks.forEach((bm, idx) => {
        placePill(
          bm.label, '#334155', 'rgba(148, 163, 184, 0.45)',
          () => { applyBookmark(bm); setMenuOpen(false); },
          () => { this.bookmarks.splice(idx, 1); saveBookmarks(this.bookmarks); drawUi(); }
        );
      });

      placePill('+ Bookmark View', '#0284c7', '#7dd3fc', () => {
        const fallback = `${isHeadsetPresenting() ? 'VR' : 'View'} ${this.bookmarks.length + 1}`;
        const name = isHeadsetPresenting() ? fallback : window.prompt('Bookmark name:', fallback);
        if (name && name.trim()) {
          captureCurrentBookmark(name.trim().slice(0, 16));
          drawUi();
        }
      });

      if (!isHeadsetPresenting() && this.bookmarks.length > 0) {
        placePill('Copy JSON', '#334155', 'rgba(148, 163, 184, 0.45)', () => {
          if (navigator.clipboard) navigator.clipboard.writeText(JSON.stringify(this.bookmarks, null, 2)).catch(() => {});
        });
      }

      y += bh + 22;
      const actW = (W - 78) * 0.5;
      roundRect(32, y, actW, 48, 10);
      uiCtx.fillStyle = cfg.popup.saveColor || '#16a34a';
      uiCtx.fill();
      uiCtx.fillStyle = '#ffffff';
      uiCtx.font = '700 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      uiCtx.textAlign = 'center';
      uiCtx.fillText('Save Default', 32 + actW * 0.5, y + 24);
      hitBoxes.push({
        x: 32, y, w: actW, h: 48,
        onClick: () => {
          const payload = { showHud, layers: {} };
          this.layerGroups.forEach((l) => {
            payload.layers[l.key] = { visible: l.visible, opacity: l.opacity };
            if (l.children && l.children.length > 0) {
              payload.layers[l.key].children = {};
              l.children.forEach((c) => {
                payload.layers[l.key].children[c.key] = c.visible;
              });
            }
          });
          try {
            window.localStorage.setItem(DEFAULTS_KEY, JSON.stringify(payload));
          } catch (_) {}
        }
      });

      roundRect(32 + actW + 14, y, actW, 48, 10);
      uiCtx.fillStyle = cfg.popup.resetColor || '#dc2626';
      uiCtx.fill();
      uiCtx.fillStyle = '#ffffff';
      uiCtx.fillText('Reset Defaults', 32 + actW + 14 + actW * 0.5, y + 24);
      hitBoxes.push({
        x: 32 + actW + 14,
        y,
        w: actW,
        h: 48,
        onClick: () => {
          try {
            window.localStorage.removeItem(DEFAULTS_KEY);
          } catch (_) {}
          showHud = defaultShowHud;
          this.hudEl.setAttribute('visible', showHud);
          this.layerGroups.forEach((l) => {
            l.visible = l.defaultVisible;
            l.opacity = l.defaultOpacity;
            if (l.children) {
              l.children.forEach((c) => {
                c.visible = c.defaultVisible;
              });
            }
            applyLayerState(l);
          });
          drawUi();
        }
      });

      vrTex.needsUpdate = true;
    };
    const handleCanvasPointer = (cx, cy, phase) => {
      if (phase === 'up') {
        activeSlider = null;
        return;
      }
      if (phase === 'move' && activeSlider) {
        const val = THREE.MathUtils.clamp((cx - activeSlider.sx) / activeSlider.sw, 0, 1);
        activeSlider.layer.opacity = val;
        applyLayerState(activeSlider.layer);
        drawUi();
        return;
      }
      if (phase === 'down') {
        const hit = hitBoxes.find((b) => cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h);
        if (!hit) return;
        if (hit.slider) {
          activeSlider = hit.slider;
          const val = THREE.MathUtils.clamp((cx - hit.slider.sx) / hit.slider.sw, 0, 1);
          hit.slider.layer.opacity = val;
          applyLayerState(hit.slider.layer);
          drawUi();
        } else if (hit.onClick) {
          hit.onClick();
        }
      }
    };

      const setMenuOpen = (open) => {
      menuOpen = open;
      activeSlider = null;
      if (open) {
        const srcPanel = document.getElementById('sources-panel');
        const srcBtn = document.getElementById('btn-sources');
        if (srcPanel) srcPanel.style.display = 'none';
        if (srcBtn) srcBtn.classList.remove('active');
      }
      const inVr = isHeadsetPresenting();
      const btn = document.getElementById('btn-layers');
      if (btn) btn.classList.toggle('active', menuOpen && !inVr);
      uiCanvas.style.display = (menuOpen && !inVr) ? 'block' : 'none';
      vrPanelEl.setAttribute('visible', menuOpen && inVr);
      if (rayEl) {
        const showRay = menuOpen && inVr;
        rayEl.setAttribute('raycaster', 'enabled', showRay);
        rayEl.setAttribute('raycaster', 'showLine', showRay);
        rayEl.setAttribute('line', 'visible', showRay);
      }
      if (rayDot && (!menuOpen || !inVr)) {
        rayDot.setAttribute('visible', 'false');
      }
      if (menuOpen) {
        drawUi();
        if (inVr) {
          this.rigObj.updateMatrixWorld(true);
          const camPos = new THREE.Vector3();
          const camQuat = new THREE.Quaternion();
          camEl.object3D.getWorldPosition(camPos);
          camEl.object3D.getWorldQuaternion(camQuat);
          const forward = new THREE.Vector3(0, 0, -cfg.popup.distance).applyQuaternion(camQuat);
          vrPanelEl.object3D.position.copy(camPos).add(forward);
          vrPanelEl.object3D.lookAt(camPos);
          vrPanelEl.object3D.updateMatrixWorld(true);
        }
      }
    };

    const toggleMenu = () => setMenuOpen(!menuOpen);

    uiCanvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      uiCanvas.setPointerCapture(e.pointerId);
      const r = uiCanvas.getBoundingClientRect();
      handleCanvasPointer(((e.clientX - r.left) / r.width) * uiCanvas.width, ((e.clientY - r.top) / r.height) * uiCanvas.height, 'down');
    });
    uiCanvas.addEventListener('pointermove', (e) => {
      if (!activeSlider) return;
      const r = uiCanvas.getBoundingClientRect();
      handleCanvasPointer(((e.clientX - r.left) / r.width) * uiCanvas.width, ((e.clientY - r.top) / r.height) * uiCanvas.height, 'move');
    });
    uiCanvas.addEventListener('pointerup', () => handleCanvasPointer(0, 0, 'up'));
    uiCanvas.addEventListener('pointercancel', () => handleCanvasPointer(0, 0, 'up'));

    const getVrUv = () => {
      if (!rayEl || !rayEl.components.raycaster) return null;
      const hit = rayEl.components.raycaster.getIntersection(vrPanelEl);
      if (!hit || !hit.uv) return null;
      return { cx: hit.uv.x * uiCanvas.width, cy: (1 - hit.uv.y) * uiCanvas.height };
    };
    this.updateVrSliderDrag = () => {
      if (!menuOpen || !activeSlider || !isHeadsetPresenting()) return;
      const pt = getVrUv();
      if (pt) handleCanvasPointer(pt.cx, pt.cy, 'move');
    };

    const sync2dUi = () => {
      const bar = document.getElementById('ui-bar');
      const hint = document.getElementById('ui-hint');
      const modeBtn = document.getElementById('btn-mode');
      const stickEl = document.getElementById('touch-stick');
      const liftEl = document.getElementById('touch-lift');
      const srcPanel = document.getElementById('sources-panel');
      const srcBtn = document.getElementById('btn-sources');
      const inVr = isHeadsetPresenting();
      const showTouchHuman = !inVr && isTouchDevice() && this.mode === 'human';
      if (bar) bar.style.display = inVr ? 'none' : 'flex';
      if (inVr && menuOpen) setMenuOpen(false);
      if (inVr && srcPanel) {
        srcPanel.style.display = 'none';
        if (srcBtn) srcBtn.classList.remove('active');
      }
      if (hint) hint.style.display = inVr ? 'none' : '';
      if (stickEl) stickEl.style.display = showTouchHuman ? 'block' : 'none';
      if (liftEl) liftEl.style.display = showTouchHuman ? 'flex' : 'none';
      if (modeBtn) {
        modeBtn.textContent = this.mode === 'tabletop'
          ? (cfg.views.humanLabel || 'Human View')
          : (cfg.views.tabletopLabel || 'Tabletop View');
      }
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
        camEl.setAttribute('look-controls', 'enabled: true; magicWindowTrackingEnabled: true; touchEnabled: false; mouseEnabled: false');
      };
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        DeviceOrientationEvent.requestPermission()
          .then((state) => {
            if (state === 'granted') {
              if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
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

    this.orbit = { target: new THREE.Vector3(0, 0.9, -1.2), theta: 0, phi: THREE.MathUtils.degToRad(58), radius: 1.65 };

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

      if (d.camPos && typeof d.camPos.x === 'number' && typeof d.camPos.y === 'number' && typeof d.camPos.z === 'number') {
        const offset = new THREE.Vector3(d.camPos.x, d.camPos.y, d.camPos.z).sub(this.orbit.target);
        const radius = Math.max(0.18, offset.length());
        this.orbit.radius = radius;
        this.orbit.phi = THREE.MathUtils.clamp(Math.acos(THREE.MathUtils.clamp(offset.y / radius, -1, 1)), 0.12, Math.PI - 0.15);
        this.orbit.theta = Math.atan2(offset.x, offset.z);
      } else {
        this.orbit.theta = 0;
        this.orbit.phi = THREE.MathUtils.degToRad(58);
        this.orbit.radius = 1.65 * (0.0016 / (scale || 0.0016));
      }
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
        this.rigObj.rotation.set(THREE.MathUtils.degToRad(bm.rigRotX || 0), THREE.MathUtils.degToRad(bm.rigRotY || 0), 0);
      }
      this.updateHudText();
    };

    const captureCurrentBookmark = (name) => {
      const r = (n) => Math.round(n * 1000) / 1000;
      const bm = { label: name, mode: this.mode };
      if (this.mode === 'tabletop' && !isHeadsetPresenting()) {
        bm.orbit = {
          tx: r(this.orbit.target.x), ty: r(this.orbit.target.y), tz: r(this.orbit.target.z),
          theta: r(this.orbit.theta), phi: r(this.orbit.phi), radius: r(this.orbit.radius)
        };
      } else {
        bm.rigPos = { x: r(this.rigObj.position.x), y: r(this.rigObj.position.y), z: r(this.rigObj.position.z) };
        bm.rigRotX = r(THREE.MathUtils.radToDeg(this.rigObj.rotation.x));
        bm.rigRotY = r(THREE.MathUtils.radToDeg(this.rigObj.rotation.y));
      }
      this.bookmarks.push(bm);
      saveBookmarks(this.bookmarks);
    };
    const initLayers = () => {
      const mesh = mineEl.getObject3D('mesh');
      if (!mesh || this.layerGroups.length > 0) return;
      this.layerGroups = buildLayerGroups(mesh, cfg.layers, saved);
      this.layerGroups.forEach(applyLayerState);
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
        this.mineObj.rotation.set(THREE.MathUtils.degToRad(v.mineRot.x), THREE.MathUtils.degToRad(v.mineRot.y), THREE.MathUtils.degToRad(v.mineRot.z));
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
      initLayers();
    });
    if (mineEl.getObject3D('mesh')) {
      applyTextureFiltering();
      initLayers();
    }

    scene.addEventListener('enter-vr', () => {
      if (isHeadsetPresenting()) {
        camEl.setAttribute('look-controls', 'enabled: true; magicWindowTrackingEnabled: false');
        if (scene.renderer && scene.renderer.xr && typeof scene.renderer.xr.setFoveation === 'function') {
          scene.renderer.xr.setFoveation(g.foveationLevel);
        }
      }
      requestAnimationFrame(() => requestAnimationFrame(() => { this.rigObj.updateMatrixWorld(true); this.applyDefaultView(); }));
    });
    scene.addEventListener('exit-vr', () => {
      camEl.setAttribute('look-controls', 'enabled: false; magicWindowTrackingEnabled: false');
      setMenuOpen(false);
      requestAnimationFrame(() => this.applyDefaultView());
    });

    leftHand.addEventListener('thumbstickmoved', (e) => { this.leftStick.x = e.detail.x; this.leftStick.y = e.detail.y; });
    rightHand.addEventListener('thumbstickmoved', (e) => { this.rightStick.x = e.detail.x; this.rightStick.y = e.detail.y; });
    leftHand.addEventListener('triggerdown', () => { this.triggers.left = true; });
    leftHand.addEventListener('triggerup', () => { this.triggers.left = false; });
    rightHand.addEventListener('triggerdown', () => {
      this.triggers.right = true;
      if (menuOpen && isHeadsetPresenting()) {
        const pt = getVrUv();
        if (pt) handleCanvasPointer(pt.cx, pt.cy, 'down');
      }
    });
    rightHand.addEventListener('triggerup', () => {
      this.triggers.right = false;
      if (activeSlider) handleCanvasPointer(0, 0, 'up');
    });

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
    leftHand.addEventListener('thumbstickdown', toggleMenu);
    rightHand.addEventListener('thumbstickdown', toggleMenu);

    const keyTarget = (c.toggleKey || 'l').toLowerCase();
    window.addEventListener('keydown', (evt) => {
      if (!evt.key || evt.target.tagName === 'INPUT') return;
      const k = evt.key.toLowerCase();
      this.keys[k] = true;
      if (k === keyTarget) toggleMenu();
    });
    window.addEventListener('keyup', (evt) => { if (evt.key) this.keys[evt.key.toLowerCase()] = false; });

    const btnLayers = document.getElementById('btn-layers');
    const btnMode = document.getElementById('btn-mode');
    const btnReset = document.getElementById('btn-reset');
    const btnSources = document.getElementById('btn-sources');
    const btnSourcesClose = document.getElementById('btn-sources-close');
    const sourcesPanel = document.getElementById('sources-panel');
    const sourcesList = document.getElementById('sources-list');

    if (btnLayers) btnLayers.addEventListener('click', toggleMenu);
    if (btnMode) btnMode.addEventListener('click', toggleMode);
    if (btnReset) btnReset.addEventListener('click', this.applyDefaultView);

    if (sourcesList) {
      sourcesList.innerHTML = '';
      if (Array.isArray(cfg.sources) && cfg.sources.length > 0) {
        cfg.sources.forEach((src) => {
          const item = document.createElement('div');
          item.className = 'source-item';

          const link = document.createElement('a');
          link.href = src.url || '#';
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.style.color = cfg.popup.accentColor || '#38bdf8';
          link.textContent = `${src.title || src.url} ↗`;
          item.appendChild(link);

          if (src.description) {
            const desc = document.createElement('div');
            desc.className = 'source-desc';
            desc.textContent = src.description;
            item.appendChild(desc);
          }
          sourcesList.appendChild(item);
        });
      } else {
        sourcesList.textContent = 'No data sources configured.';
      }
    }

    const toggleSources = (forceOpen) => {
      if (!sourcesPanel) return;
      const next = typeof forceOpen === 'boolean' ? forceOpen : sourcesPanel.style.display !== 'block';
      if (next && menuOpen) setMenuOpen(false);
      sourcesPanel.style.display = next ? 'block' : 'none';
      if (btnSources) btnSources.classList.toggle('active', next);
    };

    if (btnSources) btnSources.addEventListener('click', () => toggleSources());
    if (btnSourcesClose) btnSourcesClose.addEventListener('click', () => toggleSources(false));

    const panOrbitTarget = (dx, dy) => {
      const panScale = this.orbit.radius * 0.0014;
      const right = new THREE.Vector3(Math.cos(this.orbit.theta), 0, -Math.sin(this.orbit.theta));
      this.orbit.target.addScaledVector(right, -dx * panScale);
      this.orbit.target.y += dy * panScale;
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
        const resetStick = () => { stickId = null; knobEl.style.transform = 'translate(0px, 0px)'; this.touchMove.x = 0; this.touchMove.y = 0; };
        stickEl.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); stickId = e.pointerId; stickEl.setPointerCapture(e.pointerId); updateStick(e.clientX, e.clientY); });
        stickEl.addEventListener('pointermove', (e) => { if (e.pointerId === stickId) updateStick(e.clientX, e.clientY); });
        stickEl.addEventListener('pointerup', (e) => { if (e.pointerId === stickId) resetStick(); });
        stickEl.addEventListener('pointercancel', resetStick);
      }

      const bindLiftBtn = (id, dir) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.touchLift = dir; });
        const stop = () => { if (this.touchLift === dir) this.touchLift = 0; };
        el.addEventListener('pointerup', stop);
        el.addEventListener('pointercancel', stop);
        el.addEventListener('pointerleave', stop);
      };
      bindLiftBtn('btn-fly-up', 1);
      bindLiftBtn('btn-fly-down', -1);

      const canvas = scene.canvas || (scene.renderer && scene.renderer.domElement);
      if (!canvas) return;
      let ptrDown = false, ptrBtn = 0, lastX = 0, lastY = 0, pinchDist = 0, pinchMidX = 0, pinchMidY = 0;
      canvas.style.touchAction = 'none';
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      canvas.addEventListener('dblclick', () => { if (!isHeadsetPresenting()) this.applyDefaultView(); });
      canvas.addEventListener('pointerdown', (e) => { if (!isHeadsetPresenting()) { ptrDown = true; ptrBtn = e.button; lastX = e.clientX; lastY = e.clientY; } });
      window.addEventListener('pointerup', () => { ptrDown = false; });
      window.addEventListener('pointermove', (e) => {
        if (!ptrDown || isHeadsetPresenting()) return;
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        lastX = e.clientX; lastY = e.clientY;
        if (this.mode === 'tabletop') {
          if (ptrBtn === 2 || e.shiftKey) panOrbitTarget(dx, dy);
          else {
            this.orbit.theta -= dx * 0.0065;
            this.orbit.phi = THREE.MathUtils.clamp(this.orbit.phi - dy * 0.006, 0.12, Math.PI - 0.15);
            syncOrbitCamera();
          }
        } else {
          this.rigObj.rotation.y -= dx * 0.004;
          if (!isTouchDevice()) this.rigObj.rotation.x = THREE.MathUtils.clamp(this.rigObj.rotation.x - dy * 0.004, -1.3, 1.3);
        }
      });
      canvas.addEventListener('wheel', (e) => {
        if (isHeadsetPresenting()) return;
        e.preventDefault();
        if (this.mode === 'tabletop') {
          this.orbit.radius = THREE.MathUtils.clamp(this.orbit.radius * (e.deltaY > 0 ? 1.1 : 0.9), 0.18, 6.0);
          syncOrbitCamera();
        } else {
          this.rigObj.position.add(new THREE.Vector3(0, 0, e.deltaY > 0 ? 2.5 : -2.5).applyQuaternion(this.rigObj.quaternion));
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
          if (pinchDist > 0 && d > 0) this.orbit.radius = THREE.MathUtils.clamp(this.orbit.radius * (pinchDist / d), 0.18, 6.0);
          panOrbitTarget(mx - pinchMidX, my - pinchMidY);
        }
        pinchDist = d; pinchMidX = mx; pinchMidY = my;
      }, { passive: true });
    };
    if (scene.hasLoaded) bind2dControls();
    else scene.addEventListener('loaded', bind2dControls, { once: true });

    this.updateVrRayDot = () => {
      if (!rayDot) return;
      if (menuOpen && isHeadsetPresenting() && rayEl && rayEl.components.raycaster) {
        const hit = rayEl.components.raycaster.getIntersection(vrPanelEl);
        if (hit && hit.point) {
          rayDot.object3D.position.copy(hit.point);
          rayDot.setAttribute('visible', 'true');
          return;
        }
      }
      rayDot.setAttribute('visible', 'false');
    };
  },
  tick: function (time, timeDelta) {
    if (!this.mineObj || !this.cfg) return;
    if (this.updateVrSliderDrag) this.updateVrSliderDrag();
    if (this.updateVrRayDot) this.updateVrRayDot();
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
          const nextScale = THREE.MathUtils.clamp(
            this.mineObj.scale.x * (1.0 + (-this.leftStick.y * c.tabletopZoomRate * dt)),
            t.minScale,
            t.maxScale
          );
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
      const moveX = Math.abs(this.leftStick.x) > c.stickDeadzone ? this.leftStick.x : (this.touchMove.x !== 0 ? this.touchMove.x : keyX);
      const moveY = Math.abs(this.leftStick.y) > c.stickDeadzone ? this.leftStick.y : (this.touchMove.y !== 0 ? this.touchMove.y : keyY);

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
