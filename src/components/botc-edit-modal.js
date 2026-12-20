import { LitElement, html, nothing } from 'lit';
import './botc-combo.js';
import './botc-role-field.js';
import { ROLE_ICONS, getAllRoles, CAT_LABELS } from '../data.js';
import { isPoisoned, hapticTick } from '../utils.js';

/**
 * <botc-edit-modal>
 *
 * Edit-seat bottom sheet.
 *
 * Properties:
 *   open    {Boolean}       – show/hide
 *   seat      {Object|null}   – seat data
 *   seatIdx   {Number|null}
 *   seatCount {Number}
 *
 * Fires:
 *   seat-save   – { detail: { idx, data, moveTo, swapWith } }  moveTo/swapWith
 *                 are the pending "Seat #"/"Swap" picks (or null), applied
 *                 atomically together with `data` only when Save is pressed
 *   seat-clear  – { detail: { idx } }
 *   modal-close – (no detail)
 *
 * Role claimed: seat.roleClaims is the multi-select array of claimed roles
 * (seat.role is kept in sync as roleClaims[0] for other code that still reads
 * a single string). Edited via the `multi` mode of <botc-role-field>.
 */
export class BotcEditModal extends LitElement {
  static properties = {
    open:              { type: Boolean },
    seat:              { type: Object  },
    seatIdx:           { type: Number  },
    seatCount:         { type: Number  },
    seats:             { type: Array   },
    script:            { type: String  },
    round:             { type: Number  },
    phase:             { type: String  },
    playerPool:        { type: Array   },
    fullPool:          { type: Array   },
    filterSuggestions: { type: Boolean },
    _swapOpen:         { state: true   },
    _pendingMoveTo:    { state: true   },
    _pendingSwapWith:  { state: true   },
    _poolOpen:         { state: true   },
    _poolHighlight:    { state: true   },
    _nameQuery:        { state: true   },
    _poolManageOpen:   { state: true   },
    _poolManageAdding: { state: true   },
    _poolManageName:   { state: true   },
    _alignOpen:        { state: true   },
    _alignmentValue:   { state: true   },
    _deadActive:       { state: true   },
    _killedByValue:    { state: true   },
  };

  createRenderRoot() { return this; }

  constructor() {
    super();
    this.open    = false;
    this.seat       = null;
    this.seatIdx    = null;
    this.seatCount  = 12;
    this.seats           = [];
    this.script          = 'tb';
    this.round           = 1;
    this.phase           = 'day';
    this.playerPool        = [];
    this.fullPool           = [];
    this.filterSuggestions  = false;
    this._pendingMoveTo     = null;
    this._pendingSwapWith   = null;
    this._poolOpen          = false;
    this._poolHighlight     = -1;
    this._nameQuery         = '';
    this._poolOpen          = false;
    this._poolManageOpen    = false;
    this._poolManageAdding  = false;
    this._poolManageName    = '';
    this._alignOpen         = false;
    this._alignmentValue    = 'unknown';
    this._killedByValue     = '';
    this._poolLpTimer       = null;
    this._poolLpFired       = false;
    this._roleByName        = new Map(getAllRoles().map(r => [r.name, r]));
    // Internal toggle state (not in seat object — updated imperatively)
    this._deadActive     = false;
    this._voteActive     = false;
    this._drunkActive    = false;
    this._poisonActive   = false;
    this._isTravelerSeat = false;
  }

  // Bundled/homebrew scripts register their roles into the catalog
  // asynchronously after this (persistent) component is first constructed —
  // rebuild the lookup on every update instead of caching it once.
  willUpdate() {
    this._roleByName = new Map(getAllRoles().map(r => [r.name, r]));
  }

  updated(changed) {
    if (changed.has('open')) {
      const overlay = this.querySelector('#modal-edit');
      overlay?.classList.toggle('visible', this.open);
      if (!this.open) {
        this._poolOpen = false;
        this._poolHighlight = -1;
        this._poolManageOpen = false;
        this._alignOpen = false;
        this._swapOpen = false;
        this._nameQuery = '';
        this._pendingMoveTo = null;
        this._pendingSwapWith = null;
      }
    }
    if (changed.has('seat') && this.seat) {
      this._alignOpen = false;
      this._pendingMoveTo = null;
      this._pendingSwapWith = null;
      this._populateForm(this.seat);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback?.();
    if (this._onDocClick) {
      document.removeEventListener('pointerdown', this._onDocClick);
      this._onDocClick = null;
    }
    if (this._onGlobalDropdownOpen) {
      window.removeEventListener('botc-dropdown-open', this._onGlobalDropdownOpen);
      this._onGlobalDropdownOpen = null;
    }
  }

  _populateForm(s) {
    const nameInput = this.querySelector('#f-name');
    const notesTA   = this.querySelector('#f-notes');

    if (nameInput) nameInput.value = s.name ?? '';
    this._alignmentValue = s.alignment ?? 'unknown';
    if (notesTA)   notesTA.value   = s.notes ?? '';

    const roleClaims = (Array.isArray(s.roleClaims) && s.roleClaims.length)
      ? s.roleClaims
      : (s.role ? [s.role] : []);
    this._isTravelerSeat = this._roleMeta(s.trueRole || roleClaims[0])?.cat === 'traveler';
    this._deadActive     = !!s.dead;
    this._voteActive     = this._isTravelerSeat ? this._deadActive : !!s.usedVote;
    this._drunkActive    = !!s.drunk;
    this._poisonActive   = isPoisoned(s, this.round);
    this._killedByValue  = s.killedBy || '';
    this._syncToggles();

    // Set role fields after Lit has re-rendered
    requestAnimationFrame(() => {
      this.querySelector('#field-role')?.setValue(roleClaims);
      this.querySelector('#field-true-role')?.setValue(s.trueRole ?? '');
    });
  }

  _syncToggles() {
    this._setTog('tog-dead',     this._deadActive,     'on-dead');
    this._setTog('tog-vote',     this._voteActive,     'on-vote');
    this._setTog('tog-drunk',    this._drunkActive,    'on-drunk');
    this._setTog('tog-poison',   this._poisonActive,   'on-poison');
    const voteBtn = this.querySelector('#tog-vote');
    if (voteBtn) {
      voteBtn.style.display = this._deadActive ? '' : 'none';
      voteBtn.disabled  = this._isTravelerSeat;
      voteBtn.classList.toggle('tog-disabled', this._isTravelerSeat);
      voteBtn.textContent = this._isTravelerSeat ? '\uD83D\uDC7B No ghost vote' : '\uD83D\uDDF3 Ghost vote';
    }
  }

  _setTog(id, active, cls) {
    const el = this.querySelector('#' + id);
    if (!el) return;
    el.className = 'tog' + (active ? ' ' + cls : '');
  }

  _onToggle(id) {
    hapticTick();
    switch (id) {
      case 'tog-dead':
        this._deadActive = !this._deadActive;
        if (this._deadActive) {
          // Travelers never get a ghost vote — mark it used immediately on death
          if (this._isTravelerSeat) this._voteActive = true;
        } else {
          this._voteActive = false;
          this._killedByValue = '';
        }
        break;
      case 'tog-vote':
        if (this._isTravelerSeat) break; // travelers can't toggle their (non-existent) ghost vote
        this._voteActive = !this._voteActive;
        break;
      case 'tog-drunk':
        this._drunkActive = !this._drunkActive;
        break;
      case 'tog-poison':
        this._poisonActive = !this._poisonActive;
        break;
    }
    this._syncToggles();
  }

  _pickPoolName(name) {
    const input = this.querySelector('#f-name');
    if (input) input.value = name;
    this._poolOpen = false;
    this._poolHighlight = -1;
    this._nameQuery = '';
  }

  // Type-to-filter suggestions against the saved name pool — only active
  // when `filterSuggestions` is set (currently just the seat edit modal's
  // player-name field), so typing doesn't force all names to open.
  _onNameInput(e) {
    if (!this.filterSuggestions) return;
    this._nameQuery = e.target.value;
    const opening = !this._poolOpen && !!this._nameQuery.trim();
    this._poolOpen = !!this._nameQuery.trim();
    this._poolHighlight = -1;
    if (opening) this._announceDropdownOpen('pool');
  }

  // Arrow Up/Down walk the open suggestion list, Enter picks the highlighted
  // one (falls back to the normal Enter->save behavior otherwise), Escape
  // closes the dropdown without saving.
  _onNameKeydown(e) {
    if (this._poolOpen) {
      const list = this._filteredPool();
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (list.length) this._poolHighlight = (this._poolHighlight + 1) % list.length;
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (list.length) this._poolHighlight = (this._poolHighlight - 1 + list.length) % list.length;
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        this._poolOpen = false;
        this._poolHighlight = -1;
        return;
      }
      if (e.key === 'Enter' && this._poolHighlight >= 0 && this._poolHighlight < list.length) {
        e.preventDefault();
        e.stopPropagation();
        this._pickPoolName(list[this._poolHighlight]);
        return;
      }
    }
    if (e.key === 'Enter') { e.stopPropagation(); this._onSave(); }
  }

  _filteredPool() {
    const pool = this.playerPool || [];
    const q = this.filterSuggestions ? this._nameQuery.trim().toLowerCase() : '';
    return q ? pool.filter(n => n.toLowerCase().includes(q)) : pool;
  }

  _startLongPress() {
    this._poolLpFired = false;
    clearTimeout(this._poolLpTimer);
    this._poolLpTimer = setTimeout(() => {
      this._poolLpFired = true;
      this._poolOpen = false;
      this._poolHighlight = -1;
      this._poolManageOpen = true;
    }, 5000);
  }

  _endLongPress(wasRelease) {
    clearTimeout(this._poolLpTimer);
    if (wasRelease && !this._poolLpFired) {
      this._poolManageOpen = false;
      this._poolOpen = !this._poolOpen;
      this._poolHighlight = -1;
      if (this._poolOpen) this._announceDropdownOpen('pool');
    }
    this._poolLpFired = false;
  }

  _addToPool() {
    const name = this._poolManageName.trim();
    if (!name) return;
    this.dispatchEvent(new CustomEvent('player-pool-change', {
      detail: { pool: [...(this.fullPool || []), name] },
      bubbles: true, composed: true
    }));
    this._poolManageName   = '';
    this._poolManageAdding = false;
  }

  _removeFromPool(idx) {
    this.dispatchEvent(new CustomEvent('player-pool-change', {
      detail: { pool: (this.fullPool || []).filter((_, i) => i !== idx) },
      bubbles: true, composed: true
    }));
  }

  _onSave() {
    this._poolOpen = false;
    this._poolHighlight = -1;
    this._poolManageOpen = false;
    this._alignOpen = false;
    this._nameQuery = '';
    const roleField     = this.querySelector('#field-role');
    const trueCombo     = this.querySelector('#field-true-role');
    const roleClaims = roleField?.getValue() ?? [];
    const alignment = this._alignmentValue || 'unknown';
    const data = {
      name:      (this.querySelector('#f-name')?.value ?? '').trim(),
      role:      roleClaims[0] || '',
      roleClaims: [...roleClaims],
      trueRole:  trueCombo?.getValue() ?? '',
      alignment,
      notes:     (this.querySelector('#f-notes')?.value ?? '').trim(),
      dead:      this._deadActive,
      usedVote:  this._voteActive,
      drunk:     this._drunkActive,
      poisoned:  this._poisonActive,
      suspicious: alignment === 'suspicious',
      killedBy:  this._deadActive ? this._killedByValue : '',
    };
    this.dispatchEvent(new CustomEvent('seat-save', {
      detail: { idx: this.seatIdx, data, moveTo: this._pendingMoveTo, swapWith: this._pendingSwapWith },
      bubbles: true, composed: true
    }));
    this._pendingMoveTo = null;
    this._pendingSwapWith = null;
  }

  // Stages a seat-number change — only actually applied when Save is pressed.
  _onMoveSeat(newIdx) {
    if (this.seatIdx === null) return;
    this._pendingMoveTo = (newIdx === this.seatIdx) ? null : newIdx;
  }

  // Stages a swap-partner pick — only actually applied when Save is pressed.
  _onSwapSeat(targetIdx) {
    this._swapOpen = false;
    if (this.seatIdx === null) return;
    this._pendingSwapWith = (this._pendingSwapWith === targetIdx) ? null : targetIdx;
  }

  _onClear() {
    this._poolOpen = false;
    this._poolManageOpen = false;
    this._alignOpen = false;
    this._nameQuery = '';
    this._pendingMoveTo = null;
    this._pendingSwapWith = null;
    this.dispatchEvent(new CustomEvent('seat-clear', {
      detail: { idx: this.seatIdx }, bubbles: true, composed: true
    }));
  }

  _onClose() {
    this._alignOpen = false;
    this.dispatchEvent(new CustomEvent('modal-close', { bubbles: true, composed: true }));
  }

  _onBackdrop(e) {
    if (e.target === this.querySelector('#modal-edit')) this._onClose();
  }

  _roleMeta(roleName) {
    const name = (roleName || '').trim();
    if (!name) return null;
    return this._roleByName.get(name) || { name, cat: 'unknown', align: 'unknown', ability: 'No description available for this role.' };
  }

  _alignmentLabel(v) {
    if (v === 'good') return 'Good';
    if (v === 'evil') return 'Evil';
    if (v === 'suspicious') return 'Suspicious';
    return 'Unknown';
  }

  _setAlignment(v) {
    this._alignmentValue = v || 'unknown';
    this._alignOpen = false;
  }

  // Prefills Alignment from the true role's category — only a suggestion,
  // the storyteller can still override it with the Alignment dropdown.
  _onTrueRoleChange(roleName) {
    const cat = this._roleMeta(roleName)?.cat;
    if (cat === 'townsfolk' || cat === 'outsider') this._setAlignment('good');
    else if (cat === 'minion' || cat === 'demon') this._setAlignment('evil');
  }

  // Broadcast so any other open dropdown (combo, pool, alignment) closes itself —
  // keeps only one select-style popup open across the whole modal at a time.
  _announceDropdownOpen(source) {
    window.dispatchEvent(new CustomEvent('botc-dropdown-open', { detail: { source } }));
  }

  // Swipe-down to close
  firstUpdated() {
    const overlay = this.querySelector('#modal-edit');
    const sheet   = overlay?.querySelector('.modal-sheet');
    const dragbar = this.querySelector('#modal-edit-dragbar');
    const inner   = overlay?.querySelector('.modal-inner');
    if (!overlay || !sheet || !dragbar) return;

    // Close pool/align/swap dropdowns when clicking outside
    this._onDocClick = (e) => {
      if (!this._poolOpen && !this._poolManageOpen && !this._alignOpen && !this._swapOpen) return;
      const nameControl = this.querySelector('.player-name-control');
      const poolFloat = this.querySelector('.pool-float');
      const alignWrap = this.querySelector('.align-combo-wrap');
      const swapWrap = this.querySelector('.seat-swap-field');
      const inPool  = (nameControl && nameControl.contains(e.target)) || (poolFloat && poolFloat.contains(e.target));
      const inAlign = alignWrap && alignWrap.contains(e.target);
      const inSwap  = swapWrap && swapWrap.contains(e.target);
      if ((this._poolOpen || this._poolManageOpen) && !inPool) {
        this._poolOpen = false;
        this._poolHighlight = -1;
        this._poolManageOpen = false;
        this._poolManageAdding = false;
        this._poolManageName = '';
        this._nameQuery = '';
      }
      if (this._alignOpen && !inAlign) this._alignOpen = false;
      if (this._swapOpen && !inSwap) this._swapOpen = false;
    };
    document.addEventListener('pointerdown', this._onDocClick);

    // A combo (Role claimed / True role) opened elsewhere — close our own
    // pool/alignment/swap popups so only one select-style popup stays open.
    this._onGlobalDropdownOpen = (e) => {
      const source = e.detail?.source;
      if (this._alignOpen && source !== 'align') this._alignOpen = false;
      if (this._swapOpen && source !== 'swap') this._swapOpen = false;
      if ((this._poolOpen || this._poolManageOpen) && source !== 'pool') {
        this._poolOpen = false;
        this._poolHighlight = -1;
        this._poolManageOpen = false;
        this._poolManageAdding = false;
        this._poolManageName = '';
        this._nameQuery = '';
      }
    };
    window.addEventListener('botc-dropdown-open', this._onGlobalDropdownOpen);

    let ty0 = 0, dragging = false, startedNearTop = false;

    dragbar.addEventListener('click', () => this._onClose());

    overlay.addEventListener('touchstart', e => {
      // Don't arm the drag-to-dismiss gesture for taps starting on a control —
      // otherwise tiny incidental finger movement during a tap gets treated
      // as a drag and suppresses the button's click event.
      const onControl = e.target.closest('button, a, input, select, textarea');
      startedNearTop = !onControl && (dragbar.contains(e.target) || (inner && inner.scrollTop <= 4));
      ty0 = e.touches[0].clientY;
      dragging = false;
    }, { passive: true });

    overlay.addEventListener('touchmove', e => {
      if (!startedNearTop) return;
      const dy = e.touches[0].clientY - ty0;
      if (dy > 6) dragging = true;
      if (dragging && dy > 0) {
        sheet.style.transition = 'none';
        sheet.style.transform  = 'translateY(' + dy + 'px)';
      }
    }, { passive: true });

    overlay.addEventListener('touchend', e => {
      sheet.style.transition = '';
      sheet.style.transform  = '';
      if (dragging && (e.changedTouches[0].clientY - ty0) > 72) this._onClose();
      dragging = false;
    });
  }

  render() {
    const s = this.seat;
    const title    = this.seatIdx !== null ? `Seat ${this.seatIdx + 1}` : '—';
    const subtitle = s?.name ? `Editing ${s.name}` : 'No player assigned';

    return html`
      <div class="modal-overlay" id="modal-edit" @click="${this._onBackdrop}">
        <div class="modal-sheet">
          <div class="modal-drag-bar" id="modal-edit-dragbar"><div class="pill"></div></div>
          <div class="modal-inner">

            <div class="modal-header">
              <div>
                <div class="modal-title">${title}</div>
                <div class="modal-subtitle">${subtitle}</div>
              </div>
              ${this.seatIdx !== null ? html`
                <div class="seat-header-controls">
                  <div class="seat-move-field">
                    <label class="seat-move-label" for="f-seatnum">Seat #</label>
                    <select id="f-seatnum" class="seat-move-select ${this._pendingMoveTo != null ? 'pending' : ''}"
                      .value="${String(this._pendingMoveTo ?? this.seatIdx)}"
                      @change="${e => this._onMoveSeat(parseInt(e.target.value, 10))}">
                      ${Array.from({ length: this.seatCount }, (_, i) => html`
                        <option value="${i}" ?selected="${i === (this._pendingMoveTo ?? this.seatIdx)}">${i + 1}</option>
                      `)}
                    </select>
                    ${this._pendingMoveTo != null ? html`<span class="seat-pending-hint">on Save</span>` : nothing}
                  </div>
                  <div class="seat-swap-field">
                    <label class="seat-move-label">Swap</label>
                    <button type="button" class="seat-swap-btn ${this._pendingSwapWith != null ? 'pending' : ''}" aria-label="Swap with another seat"
                      aria-expanded="${this._swapOpen ? 'true' : 'false'}"
                      @click="${e => { e.stopPropagation(); const opening = !this._swapOpen; this._swapOpen = opening; if (opening) this._announceDropdownOpen('swap'); }}">⇄</button>
                    ${this._pendingSwapWith != null ? html`<span class="seat-pending-hint">${this.seats?.[this._pendingSwapWith]?.name || `Seat ${this._pendingSwapWith + 1}`}</span>` : nothing}
                    ${this._swapOpen ? html`
                      <div class="swap-float">
                        ${(this.seats || []).length > 1 ? this.seats.map((s, i) => i === this.seatIdx ? nothing : html`
                          <button class="swap-float-item ${i === this._pendingSwapWith ? 'swap-float-item--active' : ''}" type="button"
                            @click="${e => { e.stopPropagation(); this._onSwapSeat(i); }}">
                            <span class="swap-float-num">Seat ${i + 1}</span>
                            <span class="swap-float-name">${s?.name || '(empty)'}</span>
                          </button>
                        `) : html`<div class="pool-float-empty">No other seats</div>`}
                      </div>
                    ` : nothing}
                  </div>
                </div>
              ` : nothing}
            </div>

            <div class="field-grid">
              <div class="field">
                <label class="name-label">Player name</label>
                ${this._poolOpen ? html`
                  <div class="pool-float">
                    ${this._filteredPool().length ? this._filteredPool().map((n, i) => html`
                      <button class="pool-float-item ${i === this._poolHighlight ? 'pool-float-item--active' : ''}" type="button"
                        @mouseenter="${() => { this._poolHighlight = i; }}"
                        @click="${e => { e.stopPropagation(); this._pickPoolName(n); }}">${n}</button>
                    `) : html`<div class="pool-float-empty">${this.filterSuggestions && this._nameQuery.trim() ? 'No matching names' : 'All pool names are already assigned'}</div>`}
                  </div>
                ` : nothing}
                ${this._poolManageOpen ? html`
                  <div class="pool-float pool-float--manage">
                    ${(this.fullPool || []).map((name, i) => html`
                      <div class="pool-row">
                        <span class="pool-name">${name}</span>
                        <button class="pool-remove" @click="${e => { e.stopPropagation(); this._removeFromPool(i); }}">✕</button>
                      </div>
                    `)}
                    ${this._poolManageAdding ? html`
                      <div class="pool-row">
                        <input class="pool-add-input" type="text" .value="${this._poolManageName}"
                          placeholder="Name…"
                          @input="${e => { this._poolManageName = e.target.value; }}"
                          @click="${e => e.stopPropagation()}"
                          @keydown="${e => {
                            if (e.key === 'Enter') { e.stopPropagation(); this._addToPool(); }
                            else if (e.key === 'Escape') { this._poolManageAdding = false; this._poolManageName = ''; }
                          }}">
                        <button class="pool-confirm" @click="${e => { e.stopPropagation(); this._addToPool(); }}">✓</button>
                        <button class="pool-remove" @click="${e => { e.stopPropagation(); this._poolManageAdding = false; this._poolManageName = ''; }}">✕</button>
                      </div>
                    ` : html`
                      <button class="pool-add-btn" @click="${e => { e.stopPropagation(); this._poolManageAdding = true; }}">+ Add</button>
                    `}
                  </div>
                ` : nothing}
                <div class="player-name-control ${this._poolOpen ? 'open' : ''}">
                  <input type="text" id="f-name" placeholder="e.g. Alice" autocomplete="off"
                    @keydown="${this._onNameKeydown}"
                    @input="${this._onNameInput}"
                    @focus="${() => { this._poolOpen = false; this._poolHighlight = -1; this._poolManageOpen = false; }}">
                  ${this.fullPool?.length ? html`
                    <button class="pool-toggle-btn" type="button" aria-label="Open player names"
                      @pointerdown="${e => { if (e.cancelable) e.preventDefault(); this._startLongPress(); }}"
                      @pointerup="${e => { e.stopPropagation(); this._endLongPress(true); }}"
                      @pointerleave="${() => this._endLongPress(false)}"
                      @pointercancel="${() => this._endLongPress(false)}">▾</button>
                  ` : nothing}
                </div>
              </div>
              <div class="field">
                <label>Alignment</label>
                <div class="align-combo-wrap">
                  <button
                    type="button"
                    class="align-combo-btn ${this._alignOpen ? 'open' : ''}"
                    aria-haspopup="listbox"
                    aria-expanded="${this._alignOpen ? 'true' : 'false'}"
                    @click="${() => {
                      const opening = !this._alignOpen;
                      this._alignOpen = opening;
                      if (opening) this._announceDropdownOpen('align');
                    }}"
                  >
                    <span class="align-combo-text">${this._alignmentLabel(this._alignmentValue)}</span>
                    <span class="align-combo-chevron" aria-hidden="true">▾</span>
                  </button>
                  ${this._alignOpen ? html`
                    <div class="align-combo-dropdown" role="listbox" aria-label="Alignment">
                      <button class="align-combo-option ${this._alignmentValue === 'unknown' ? 'selected' : ''}" type="button" @click="${() => this._setAlignment('unknown')}">Unknown</button>
                      <button class="align-combo-option ${this._alignmentValue === 'good' ? 'selected' : ''}" type="button" @click="${() => this._setAlignment('good')}">Good</button>
                      <button class="align-combo-option ${this._alignmentValue === 'evil' ? 'selected' : ''}" type="button" @click="${() => this._setAlignment('evil')}">Evil</button>
                      <button class="align-combo-option ${this._alignmentValue === 'suspicious' ? 'selected' : ''}" type="button" @click="${() => this._setAlignment('suspicious')}">Suspicious</button>
                    </div>
                  ` : nothing}
                </div>
              </div>
            </div>

            <div class="field-grid full">
              <botc-role-field id="field-role" .script="${this.script}" .writable=${false} .multi=${true} .showTravelers=${false} label="Role claimed" placeholder="Washerwoman…"></botc-role-field>
            </div>

            <div class="field-grid full">
              <botc-role-field id="field-true-role" .script="${this.script}" .picker=${true} label="True role" placeholder="Actual role…" @role-change="${(e) => this._onTrueRoleChange(e.detail.value)}"></botc-role-field>
            </div>

            <div class="field-grid full">
              <div class="field">
                <label>Notes</label>
                <textarea id="f-notes" placeholder="Suspicions, night actions, claims…"></textarea>
              </div>
            </div>

            <div class="status-section">
              <label>Status</label>
              <div class="toggles">
                <button class="tog" id="tog-dead" data-on="on-dead"
                  @click="${() => this._onToggle('tog-dead')}">☠ Dead</button>
                <button class="tog d-none" id="tog-vote" data-on="on-vote"
                  @click="${() => this._onToggle('tog-vote')}">🗳 Ghost vote</button>
                <button class="tog" id="tog-drunk" data-on="on-drunk"
                  @click="${() => this._onToggle('tog-drunk')}">
                  <img src="${ROLE_ICONS['Drunk']}"
                    alt="Drunk" class="tog-icon">Drunk
                </button>
                <button class="tog" id="tog-poison" data-on="on-poison" title="Lasts this night + day, clears next night"
                  @click="${() => this._onToggle('tog-poison')}">
                  <img src="${ROLE_ICONS['Poisoner']}"
                    alt="Poisoned" class="tog-icon">Poisoned
                </button>
              </div>
            </div>

            <div class="btn-row">
              <button class="btn btn-danger" @click="${this._onClear}">Clear seat</button>
              <button class="btn btn-primary" @click="${this._onSave}">Save</button>
            </div>

          </div>
        </div>
      </div>
    `;
  }
}

customElements.define('botc-edit-modal', BotcEditModal);
