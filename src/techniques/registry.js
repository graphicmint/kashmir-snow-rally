/**
 * Modular Technique Switchboard.
 * Manages independent on/off rendering techniques, guarantees clean baseline
 * restoration when switched off, and renders the floating UI switches.
 */
export function createTechniqueRegistry(ctx, definitions = []) {
  const entries = new Map();
  const ordered = [];

  const listEl = document.getElementById('technique-list');
  const bulkEl = document.getElementById('switchboard-bulk');
  const subtitleEl = document.getElementById('switchboard-subtitle');
  const activeCountEl = document.getElementById('hud-active-count');
  const baselineTagEl = document.getElementById('baseline-tag');
  const btnAllOff = document.getElementById('btn-all-off');
  const btnAllOn = document.getElementById('btn-all-on');

  function register(def) {
    if (entries.has(def.id)) return;
    const entry = {
      def,
      enabled: false,
      state: {},
      rowEl: null,
      inputEl: null,
    };
    entries.set(def.id, entry);
    ordered.push(entry);
  }

  function setEnabled(id, nextEnabled) {
    const entry = entries.get(id);
    if (!entry || entry.enabled === nextEnabled) return;

    if (nextEnabled) {
      entry.enabled = true;
      entry.def.enable?.(ctx, entry.state);
    } else {
      entry.enabled = false;
      entry.def.disable?.(ctx, entry.state);
    }

    syncRowUI(entry);
    syncSummaryUI();
  }

  function toggle(id) {
    const entry = entries.get(id);
    if (!entry) return;
    setEnabled(id, !entry.enabled);
  }

  function setAll(enabled) {
    for (const entry of ordered) {
      setEnabled(entry.def.id, enabled);
    }
  }

  function syncRowUI(entry) {
    if (entry.inputEl) entry.inputEl.checked = entry.enabled;
    if (entry.rowEl) entry.rowEl.classList.toggle('enabled', entry.enabled);
  }

  function syncSummaryUI() {
    let active = 0;
    for (const entry of ordered) {
      if (entry.enabled) active++;
    }

    if (activeCountEl) activeCountEl.textContent = String(active);

    if (baselineTagEl) {
      baselineTagEl.textContent = active === 0 ? 'Flat · 1 Light' : `+${active} Technique${active === 1 ? '' : 's'}`;
    }

    if (subtitleEl) {
      if (ordered.length === 0) {
        subtitleEl.textContent = 'Baseline: plain flat materials + 1 light';
      } else {
        subtitleEl.textContent = `${active} of ${ordered.length} enabled`;
      }
    }
  }

  function renderUI() {
    if (!listEl) return;
    listEl.innerHTML = '';

    if (ordered.length === 0) {
      if (bulkEl) bulkEl.hidden = true;
      const empty = document.createElement('div');
      empty.className = 'switch-empty';
      empty.innerHTML =
        '<strong>Baseline active.</strong> Plain flat materials and one directional light. Each technique you ask for next will appear here as an on/off switch.';
      listEl.appendChild(empty);
      syncSummaryUI();
      return;
    }

    if (bulkEl) bulkEl.hidden = false;

    for (const entry of ordered) {
      const label = document.createElement('label');
      label.className = 'switch-row' + (entry.enabled ? ' enabled' : '');
      label.htmlFor = `tech-switch-${entry.def.id}`;

      const meta = document.createElement('span');
      meta.className = 'switch-meta';

      const nameEl = document.createElement('span');
      nameEl.className = 'switch-name';
      nameEl.textContent = entry.def.name;
      meta.appendChild(nameEl);

      if (entry.def.description) {
        const descEl = document.createElement('span');
        descEl.className = 'switch-desc';
        descEl.textContent = entry.def.description;
        meta.appendChild(descEl);
      }

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.role = 'switch';
      input.className = 'toggle-input';
      input.id = `tech-switch-${entry.def.id}`;
      input.checked = entry.enabled;
      input.addEventListener('change', () => setEnabled(entry.def.id, input.checked));

      const track = document.createElement('span');
      track.className = 'toggle-track';
      const thumb = document.createElement('span');
      thumb.className = 'toggle-thumb';
      track.appendChild(thumb);

      label.appendChild(meta);
      label.appendChild(input);
      label.appendChild(track);
      listEl.appendChild(label);

      entry.rowEl = label;
      entry.inputEl = input;
    }

    syncSummaryUI();
  }

  function update(dt, elapsed) {
    for (const entry of ordered) {
      if (entry.enabled && entry.def.update) {
        entry.def.update(ctx, dt, elapsed, entry.state);
      }
    }
  }

  function onResize(width, height) {
    for (const entry of ordered) {
      if (entry.def.onResize) {
        entry.def.onResize(ctx, width, height, entry.state);
      }
    }
  }

  /**
   * Optional custom render pipeline support (for post-processing techniques later).
   * Returns true if an active technique performed the render pass.
   */
  function renderFrame() {
    for (let i = ordered.length - 1; i >= 0; i--) {
      const entry = ordered[i];
      if (entry.enabled && entry.def.render) {
        entry.def.render(ctx, entry.state);
        return true;
      }
    }
    return false;
  }

  if (btnAllOff) btnAllOff.addEventListener('click', () => setAll(false));
  if (btnAllOn) btnAllOn.addEventListener('click', () => setAll(true));

  for (const def of definitions) {
    register(def);
  }
  renderUI();

  for (const def of definitions) {
    if (def.defaultEnabled) {
      setEnabled(def.id, true);
    }
  }

  return {
    register,
    setEnabled,
    toggle,
    setAll,
    update,
    onResize,
    renderFrame,
    isEnabled: (id) => Boolean(entries.get(id)?.enabled),
    list: () => ordered.map((e) => ({ id: e.def.id, name: e.def.name, enabled: e.enabled })),
  };
}
