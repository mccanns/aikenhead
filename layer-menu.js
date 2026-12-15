const SAVED_PREFS_KEY = 'aikenhead_vr_defaults_v1';

AFRAME.registerComponent('vr-layer-menu', {
  init: function () {
    this.layers = [];
    this.rows = [];
    this.optionRows = [];
    this.cfg = null;
    this.actions = null;
    this.teleports = [];
    this.activeDrag = null;
    this._dragPlane = new THREE.Plane();
    this._dragNormal = new THREE.Vector3();
    this._dragOrigin = new THREE.Vector3();
    this._dragQuat = new THREE.Quaternion();
    this._hitPt = new THREE.Vector3();

    this._endDrag = () => { this.activeDrag = null; };
    this.el.sceneEl.addEventListener('mouseup', this._endDrag);
    window.addEventListener('mouseup', this._endDrag);
  },

  remove: function () {
    if (this.el.sceneEl) this.el.sceneEl.removeEventListener('mouseup', this._endDrag);
    window.removeEventListener('mouseup', this._endDrag);
  },

  setConfig: function (cfg) { this.cfg = cfg; },
  setActions: function (actions) { this.actions = actions; },
  setTeleports: function (list) { this.teleports = Array.isArray(list) ? list : []; },

  sliderWidth: function () {
    return (this.cfg && this.cfg.popup && this.cfg.popup.sliderWidth) || 0.28;
  },

  loadSavedPrefs: function () {
    try {
      const raw = window.localStorage.getItem(SAVED_PREFS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  },

  tagOverlay: function (el, order) {
    const apply = () => {
      el.object3D.traverse((obj) => {
        obj.renderOrder = order;
        obj.frustumCulled = false;
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            m.depthTest = false;
            m.depthWrite = false;
          });
        }
      });
    };
    apply();
    el.addEventListener('loaded', apply, { once: true });
    el.addEventListener('textfontset', apply);
  },
  bringToFront: function () {
    this.el.querySelectorAll('[data-ui-order]').forEach((child) => {
      this.tagOverlay(child, Number(child.getAttribute('data-ui-order')) || 9992);
    });
  },

  makeLabel: function (value, x, y, z, width, align, color) {
    const t = document.createElement('a-text');
    t.setAttribute('value', value);
    t.setAttribute('width', String(width));
    t.setAttribute('align', align || 'left');
    t.setAttribute('baseline', 'center');
    t.setAttribute('color', color || '#e2e8f0');
    t.setAttribute('position', `${x} ${y} ${z}`);
    t.setAttribute('data-ui-order', '9996');
    this.tagOverlay(t, 9996);
    return t;
  },

  tick: function () {
    if (!this.activeDrag) return;
    const { cursorEl, layer, idx, track } = this.activeDrag;
    const rc = cursorEl && cursorEl.components && cursorEl.components.raycaster;
    if (!rc || !rc.raycaster) return;

    const w = this.sliderWidth();
    track.object3D.updateMatrixWorld(true);
    track.object3D.getWorldPosition(this._dragOrigin);
    track.object3D.getWorldQuaternion(this._dragQuat);
    this._dragNormal.set(0, 0, 1).applyQuaternion(this._dragQuat);
    this._dragPlane.setFromNormalAndCoplanarPoint(this._dragNormal, this._dragOrigin);

    if (!rc.raycaster.ray.intersectPlane(this._dragPlane, this._hitPt)) return;
    const localPt = track.object3D.worldToLocal(this._hitPt);
    const nextOpacity = Math.min(1, Math.max(0, (localPt.x + w / 2) / w));
    if (Math.abs(nextOpacity - layer.opacity) < 0.002) return;

    layer.opacity = nextOpacity;
    this.applyLayer(layer);
    this.refreshRow(idx);
  },

  populateFromObject3D: function (rootObj) {
    if (!rootObj) return;
    const defs = (this.cfg && this.cfg.layers) || {};
    const makeBucket = (key, label, hasOpacity) => {
      const def = defs[key] || {};
      const forced = typeof def.defaultOpacity === 'number' ? def.defaultOpacity : null;
      const vis = typeof def.defaultVisible === 'boolean' ? def.defaultVisible : true;
      return {
        key,
        name: def.label || label,
        hasOpacity: typeof def.hasOpacity === 'boolean' ? def.hasOpacity : hasOpacity,
        meshes: [],
        materials: new Set(),
        cloneByUuid: new Map(),
        defaultVisible: vis,
        defaultOpacity: forced !== null ? forced : 1.0,
        visible: vis,
        opacity: forced !== null ? forced : 1.0,
        _capturedOpacity: forced !== null
      };
    };

    const buckets = {
      surface: makeBucket('surface', 'Surface', true),
      mine: makeBucket('mine', 'Mine Workings', true),
      roads: makeBucket('roads', 'Roads', false)
    };
    rootObj.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      const name = (node.name || (node.parent && node.parent.name) || '').toLowerCase();

      let bucket = null;
      if (name === 'ground_surface') bucket = buckets.surface;
      else if (name.includes('_roads_')) bucket = buckets.roads;
      else if (name.includes('_panel_') || name.includes('_workings_') || name.includes('_poly')) {
        bucket = buckets.mine;
      }
      if (!bucket) return; // Shafts stay visible and untouched

      bucket.meshes.push(node);
      const orig = Array.isArray(node.material) ? node.material : [node.material];
      const mapped = orig.map((m) => {
        if (bucket.cloneByUuid.has(m.uuid)) return bucket.cloneByUuid.get(m.uuid);
        const copy = m.clone();
        const baked = typeof m.opacity === 'number' ? m.opacity : 1.0;
        copy.userData.baseOpacity = baked;
        if (!bucket._capturedOpacity) {
          bucket.defaultOpacity = baked;
          bucket.opacity = baked;
          bucket._capturedOpacity = true;
        }
        bucket.cloneByUuid.set(m.uuid, copy);
        bucket.materials.add(copy);
        return copy;
      });
      node.material = Array.isArray(node.material) ? mapped : mapped[0];
    });

    this.layers = [buckets.surface, buckets.mine, buckets.roads];
    const saved = this.loadSavedPrefs();
    if (saved && saved.layers) {
      this.layers.forEach((l) => {
        const s = saved.layers[l.key];
        if (!s) return;
        if (typeof s.visible === 'boolean') l.visible = s.visible;
        if (l.hasOpacity && typeof s.opacity === 'number') l.opacity = s.opacity;
      });
    }
    this.layers.forEach((l) => this.applyLayer(l));
    this.rebuildUI();
  },

  applyLayer: function (layer) {
    const scale = layer.hasOpacity ? layer.opacity : 1.0;
    const isDrawn = layer.visible && scale > 0.005;
    layer.meshes.forEach((mesh) => { mesh.visible = isDrawn; });
    layer.materials.forEach((mat) => {
      const base = typeof mat.userData.baseOpacity === 'number' ? mat.userData.baseOpacity : 1.0;
      const denom = layer.defaultOpacity > 0.005 ? layer.defaultOpacity : 1.0;
      const finalOp = layer.hasOpacity ? Math.min(1, Math.max(0, scale * (base / denom))) : 1.0;
      const isTransparent = finalOp < 0.999;
      mat.transparent = isTransparent;
      mat.opacity = finalOp;
      mat.depthWrite = !isTransparent;
      mat.needsUpdate = true;
    });
  },
  refreshRow: function (idx) {
    const layer = this.layers[idx];
    const row = this.rows[idx];
    if (!layer || !row) return;
    const w = this.sliderWidth();
    row.checkMark.setAttribute('visible', layer.visible);
    if (layer.hasOpacity && row.knob && row.pctLabel) {
      row.knob.setAttribute('position', `${-w / 2 + layer.opacity * w} 0 0.004`);
      row.pctLabel.setAttribute('value', `${Math.round(layer.opacity * 100)}%`);
    }
  },

  saveAsDefaults: function () {
    const layerMap = {};
    this.layers.forEach((l) => {
      layerMap[l.key] = { visible: l.visible, opacity: l.opacity };
    });
    const payload = {
      layers: layerMap,
      showHud: this.actions ? Boolean(this.actions.getHudVisible()) : false,
      corridorWalk: this.actions ? Boolean(this.actions.getCorridorWalk()) : false
    };
    try {
      window.localStorage.setItem(SAVED_PREFS_KEY, JSON.stringify(payload));
    } catch (_) {}
  },

  resetDefaults: function () {
    this.activeDrag = null;
    try { window.localStorage.removeItem(SAVED_PREFS_KEY); } catch (_) {}
    this.layers.forEach((l, idx) => {
      l.visible = l.defaultVisible;
      l.opacity = l.defaultOpacity;
      this.applyLayer(l);
      this.refreshRow(idx);
    });
    if (this.actions && this.actions.resetOptions) this.actions.resetOptions();
    this.optionRows.forEach((o) => o.checkMark.setAttribute('visible', Boolean(o.getter())));
  },

  bindHover: function (el, baseColor, hoverColor) {
    el.setAttribute('material', `color: ${baseColor}; shader: flat`);
    el.addEventListener('mouseenter', () => {
      el.setAttribute('material', `color: ${hoverColor}; shader: flat`);
    });
    el.addEventListener('mouseleave', () => {
      el.setAttribute('material', `color: ${baseColor}; shader: flat`);
    });
  },

  addCheckboxRow: function (y, text, accent, initialVal, onToggle) {
    const box = document.createElement('a-plane');
    box.setAttribute('class', 'vr-ui');
    box.setAttribute('width', '0.052');
    box.setAttribute('height', '0.052');
    box.setAttribute('position', `-0.35 ${y} 0.004`);
    box.setAttribute('data-ui-order', '9992');
    this.bindHover(box, '#e2e8f0', '#facc15');
    this.tagOverlay(box, 9992);

    const inner = document.createElement('a-plane');
    inner.setAttribute('width', '0.040');
    inner.setAttribute('height', '0.040');
    inner.setAttribute('material', 'color: #090d16; shader: flat');
    inner.setAttribute('position', '0 0 0.002');
    inner.setAttribute('data-ui-order', '9993');
    this.tagOverlay(inner, 9993);
    box.appendChild(inner);

    const mark = document.createElement('a-plane');
    mark.setAttribute('width', '0.028');
    mark.setAttribute('height', '0.028');
    mark.setAttribute('material', `color: ${accent}; shader: flat`);
    mark.setAttribute('position', '0 0 0.004');
    mark.setAttribute('visible', Boolean(initialVal));
    mark.setAttribute('data-ui-order', '9994');
    this.tagOverlay(mark, 9994);
    box.appendChild(mark);

    box.addEventListener('click', () => mark.setAttribute('visible', Boolean(onToggle())));
    this.el.appendChild(box);
    this.el.appendChild(this.makeLabel(text, -0.295, y, 0.008, 0.56, 'left', '#f8fafc'));
    return mark;
  },

  rebuildUI: function () {
    while (this.el.firstChild) this.el.removeChild(this.el.firstChild);
    this.rows = [];
    this.optionRows = [];

    const p = (this.cfg && this.cfg.popup) || {};
    const panelW = p.panelWidth || 0.84;
    const rowH = p.rowHeight || 0.105;
    const w = this.sliderWidth();
    const accent = p.accentColor || '#38bdf8';
    const optCount = this.actions ? 2 : 0;
    const tpItems = this.teleports.slice(0, 3);
    const totalRows = this.layers.length + optCount + (tpItems.length > 0 ? 1 : 0);
    const panelH = 0.25 + totalRows * rowH;

    const bg = document.createElement('a-plane');
    bg.setAttribute('width', String(panelW));
    bg.setAttribute('height', String(panelH));
    bg.setAttribute('material', `color: ${p.bgColor || '#0f172a'}; opacity: 0.94; shader: flat; side: double`);
    bg.setAttribute('data-ui-order', '9990');
    this.tagOverlay(bg, 9990);
    this.el.appendChild(bg);

    this.el.appendChild(this.makeLabel('Layers & Navigation', 0, panelH / 2 - 0.055, 0.008, 0.88, 'center', '#f8fafc'));

    let r = 0;
    this.layers.forEach((layer, idx) => {
      const y = panelH / 2 - 0.135 - r++ * rowH;
      const checkMark = this.addCheckboxRow(y, layer.name, accent, layer.visible, () => {
        layer.visible = !layer.visible;
        this.applyLayer(layer);
        return layer.visible;
      });
      let knob = null;
      let pctLabel = null;
      if (layer.hasOpacity) {
        const track = document.createElement('a-plane');
        track.setAttribute('class', 'vr-ui');
        track.setAttribute('width', String(w));
        track.setAttribute('height', '0.024');
        track.setAttribute('material', 'color: #334155; shader: flat');
        track.setAttribute('position', `0.11 ${y} 0.004`);
        track.setAttribute('data-ui-order', '9992');
        this.tagOverlay(track, 9992);

        knob = document.createElement('a-plane');
        knob.setAttribute('class', 'vr-ui');
        knob.setAttribute('width', '0.022');
        knob.setAttribute('height', '0.046');
        knob.setAttribute('material', 'color: #f8fafc; shader: flat');
        knob.setAttribute('data-ui-order', '9994');
        this.tagOverlay(knob, 9994);
        track.appendChild(knob);

        const startDrag = (evt) => {
          this.activeDrag = { cursorEl: evt.detail && evt.detail.cursorEl, layer, idx, track };
          const hit = evt.detail && evt.detail.intersection && evt.detail.intersection.point;
          if (hit) {
            const lp = track.object3D.worldToLocal(hit.clone());
            layer.opacity = Math.min(1, Math.max(0, (lp.x + w / 2) / w));
            this.applyLayer(layer);
            this.refreshRow(idx);
          }
        };
        track.addEventListener('mousedown', startDrag);
        knob.addEventListener('mousedown', startDrag);
        this.el.appendChild(track);

        pctLabel = this.makeLabel('100%', 0.37, y, 0.008, 0.44, 'right', '#cbd5e1');
        this.el.appendChild(pctLabel);
      }
      this.rows.push({ checkMark, knob, pctLabel });
      this.refreshRow(idx);
    });

    if (this.actions) {
      const yHud = panelH / 2 - 0.135 - r++ * rowH;
      const hm = this.addCheckboxRow(yHud, 'Controls HUD', accent, this.actions.getHudVisible(), () => {
        const next = !this.actions.getHudVisible();
        this.actions.setHudVisible(next);
        return next;
      });
      this.optionRows.push({ checkMark: hm, getter: this.actions.getHudVisible });

      const yWalk = panelH / 2 - 0.135 - r++ * rowH;
      const wm = this.addCheckboxRow(yWalk, 'Corridor Walk', accent, this.actions.getCorridorWalk(), () => {
        const next = !this.actions.getCorridorWalk();
        this.actions.setCorridorWalk(next);
        return next;
      });
      this.optionRows.push({ checkMark: wm, getter: this.actions.getCorridorWalk });
    }

    if (tpItems.length > 0) {
      const yTp = panelH / 2 - 0.135 - r++ * rowH;
      const bw = Math.min(0.24, (panelW - 0.12) / tpItems.length - 0.02);
      tpItems.forEach((tp, i) => {
        const x = (i - (tpItems.length - 1) / 2) * (bw + 0.02);
        const btn = document.createElement('a-plane');
        btn.setAttribute('class', 'vr-ui');
        btn.setAttribute('width', String(bw));
        btn.setAttribute('height', '0.050');
        btn.setAttribute('material', 'color: #1e3a5f; shader: flat');
        btn.setAttribute('position', `${x} ${yTp} 0.004`);
        btn.setAttribute('data-ui-order', '9992');
        this.tagOverlay(btn, 9992);
        btn.addEventListener('click', () => this.actions && this.actions.teleportTo && this.actions.teleportTo(tp));
        this.el.appendChild(btn);
        this.el.appendChild(this.makeLabel(tp.label, x, yTp, 0.008, 0.46, 'center', '#f8fafc'));
      });
    }

    const ry = -panelH / 2 + 0.055;
    const saveBtn = document.createElement('a-plane');
    saveBtn.setAttribute('class', 'vr-ui');
    saveBtn.setAttribute('width', '0.28');
    saveBtn.setAttribute('height', '0.050');
    saveBtn.setAttribute('material', `color: ${p.saveColor || '#15803d'}; shader: flat`);
    saveBtn.setAttribute('position', `-0.16 ${ry} 0.004`);
    saveBtn.setAttribute('data-ui-order', '9992');
    this.tagOverlay(saveBtn, 9992);
    const saveLbl = this.makeLabel('Save Default', -0.16, ry, 0.008, 0.62, 'center', '#ffffff');
    saveBtn.addEventListener('click', () => {
      this.saveAsDefaults();
      saveLbl.setAttribute('value', 'Saved!');
      setTimeout(() => saveLbl.setAttribute('value', 'Save Default'), 1200);
    });
    this.el.appendChild(saveBtn);
    this.el.appendChild(saveLbl);

    const resetBtn = document.createElement('a-plane');
    resetBtn.setAttribute('class', 'vr-ui');
    resetBtn.setAttribute('width', '0.28');
    resetBtn.setAttribute('height', '0.050');
    resetBtn.setAttribute('material', `color: ${p.resetColor || '#b91c1c'}; shader: flat`);
    resetBtn.setAttribute('position', `0.16 ${ry} 0.004`);
    resetBtn.setAttribute('data-ui-order', '9992');
    this.tagOverlay(resetBtn, 9992);
    resetBtn.addEventListener('click', () => this.resetDefaults());
    this.el.appendChild(resetBtn);
    this.el.appendChild(this.makeLabel('Reset Defaults', 0.16, ry, 0.008, 0.62, 'center', '#ffffff'));
  }
});
