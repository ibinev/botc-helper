import { LitElement, html, nothing } from 'lit';
import { ROLE_ICONS } from '../data.js';
import { wasAliveOnDay, STORYTELLER } from '../utils.js';

/**
 * <botc-nominations-modal>
 *
 * Nominations history bottom sheet.
 *
 * Properties:
 *   open        {Boolean}
 *   nominations {Object}   – { 'day-N': [{from, to, votes, aliveCount}] }
 *   seats       {Array}
 *   phase       {String}
 *   round       {Number}
 *
 * Fires:
 *   nom-delete       – { detail: { key, idx } }
 *   vote-mode-start  – { detail: { key, idx } }
 *   new-nom          – (no detail)
 *   modal-close      – (no detail)
 */
export class BotcNominationsModal extends LitElement {
  static properties = {
    open:        { type: Boolean },
    nominations: { type: Object  },
    seats:       { type: Array   },
    phase:       { type: String  },
    round:       { type: Number  },
  };

  createRenderRoot() { return this; }

  constructor() {
    super();
    this.open        = false;
    this.nominations = {};
    this.seats       = [];
    this.phase       = 'day';
    this.round       = 1;
  }

  updated(changed) {
    if (changed.has('open')) {
      this.querySelector('#modal-nominations')?.classList.toggle('visible', this.open);
    }
  }

  firstUpdated() {
    const overlay = this.querySelector('#modal-nominations');
    const sheet   = overlay?.querySelector('.modal-sheet');
    const dragbar = this.querySelector('#modal-nominations-dragbar');
    const inner   = overlay?.querySelector('.modal-inner');
    if (!overlay || !sheet || !dragbar) return;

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

    overlay.addEventListener('click', e => { if (e.target === overlay) this._onClose(); });
  }

  _seatLabel(idx) {
    if (idx === STORYTELLER) return 'Storyteller';
    const s = this.seats[idx];
    return (s && s.name) ? s.name : 'Seat ' + (idx + 1);
  }

  _alignClass(idx) {
    if (idx === STORYTELLER) return 'align-none';
    const a = this.seats[idx]?.alignment;
    if (a === 'good') return 'align-good';
    if (a === 'evil') return 'align-evil';
    if (a === 'suspicious') return 'align-susp';
    return 'align-none';
  }

  _claimedRole(idx) {
    if (idx === STORYTELLER) return null;
    const s = this.seats[idx];
    if (!s) return null;
    const claimed = (Array.isArray(s.roleClaims) && s.roleClaims.length)
      ? s.roleClaims.filter(Boolean)
      : (s.role ? [s.role] : []);
    return claimed[0] || null;
  }

  _nomPlayerHtml(idx, extra = nothing) {
    if (idx === STORYTELLER) {
      return html`
        <span class="nom-player align-none">
          <span class="nom-player-icon nom-player-icon--st">🧙</span>${this._seatLabel(idx)}${extra}
        </span>
      `;
    }
    const role = this._claimedRole(idx);
    const icon = role ? ROLE_ICONS[role] : null;
    return html`
      <span class="nom-player ${this._alignClass(idx)}">
        ${icon ? html`<img class="nom-player-icon" src="${icon}" alt="" title="${role}">` : nothing}${this._seatLabel(idx)}${extra}
      </span>
    `;
  }

  _onClose() {
    this.dispatchEvent(new CustomEvent('modal-close', { bubbles: true, composed: true }));
  }

  _onDelete(key, idx) {
    this.dispatchEvent(new CustomEvent('nom-delete', {
      detail: { key, idx }, bubbles: true, composed: true
    }));
  }

  _onVoteMode(key, idx) {
    this.dispatchEvent(new CustomEvent('vote-mode-start', {
      detail: { key, idx }, bubbles: true, composed: true
    }));
  }

  _onNewNom() {
    this.dispatchEvent(new CustomEvent('new-nom', { bubbles: true, composed: true }));
  }
  
  _notVotedForDay(key) {
    const dayNoms = this.nominations[key] || [];
    // Only show if at least one nomination has votes recorded
    const anyVotes = dayNoms.some(e => (e.votes || []).length > 0);
    if (!anyVotes) return [];
    const dayNum = parseInt(key.split('-')[1], 10);
    const voted = new Set();
    dayNoms.forEach(e => (e.votes || []).forEach(vi => voted.add(vi)));
    return this.seats
      .map((s, i) => ({ s, i }))
      .filter(({ s, i }) => wasAliveOnDay(s, dayNum) && !voted.has(i));
  }

  // Every alive-at-the-time seat plus any dead seat that ghost-voted on this
  // nomination, each flagged voted/not-voted so both states can be shown side
  // by side. Voted seats are listed first, then not-voted; within each group
  // the order follows the clockwise voting order (starting right after the nominee).
  _nomVoteRows(entry, dayNum) {
    const votedSet = new Set(entry.votes || []);
    const idxs = new Set();
    this.seats.forEach((s, i) => { if (wasAliveOnDay(s, dayNum)) idxs.add(i); });
    votedSet.forEach(i => idxs.add(i));
    const n = this.seats.length;
    const start = Number.isInteger(entry.to) ? (entry.to + 1) % n : 0;
    const clockwiseDist = i => (i - start + n) % n;
    return [...idxs]
      .sort((a, b) => clockwiseDist(a) - clockwiseDist(b))
      .map(i => ({ i, voted: votedSet.has(i) }))
      .sort((a, b) => (a.voted === b.voted) ? 0 : a.voted ? -1 : 1);
  }

  render() {
    const allKeys = Object.keys(this.nominations)
      .filter(k => this.nominations[k].length > 0)
      .sort((a, b) => {
        const na = parseInt(a.split('-')[1]);
        const nb = parseInt(b.split('-')[1]);
        return nb - na; // newest day first
      });

    return html`
      <div class="modal-overlay" id="modal-nominations">
        <div class="modal-sheet">
          <div class="modal-drag-bar" id="modal-nominations-dragbar"><div class="pill"></div></div>
          <div class="modal-inner">

            <div class="nom-modal-header">
              <div class="modal-title">⚖️ Nominations</div>
              <div class="nom-modal-header-actions">
                ${this.phase !== 'night' ? html`
                  <button class="btn btn-primary btn-primary--sm"
                    @click="${this._onNewNom}">➕ New</button>
                ` : nothing}
              </div>
            </div>

            ${allKeys.length === 0 ? html`
              <div class="nom-empty">No nominations recorded yet.<br>Use ⚖️ Nominate on the circle to add one.</div>
            ` : allKeys.map(key => {
              const dayNum = key.split('-')[1];
              const entries = [...this.nominations[key].entries()].reverse(); // {0: idx, 1: entry}

              return html`
                <div class="nom-day-group">
                  <div class="nom-day-label">
                    Day ${dayNum}
                    <span class="nom-count-label">
                      ${this.nominations[key].length} nomination${this.nominations[key].length !== 1 ? 's' : ''}
                    </span>
                  </div>
                  ${(() => {
                    const notVoted = this._notVotedForDay(key);
                    return notVoted.length ? html`
                      <div class="nom-notvoted-section">
                        <span class="nom-notvoted-label">Not voted</span>
                        <div class="nom-notvoted-chips">
                          ${notVoted.map(({ s, i }) => html`
                            <span class="nom-notvoted-chip ${this._alignClass(i)}">${this._seatLabel(i)}</span>
                          `)}
                        </div>
                      </div>
                    ` : nothing;
                  })()}
                  ${entries.map(([origIdx, e]) => {
                    const votes = e.votes || [];
                    const voteLabel = votes.length
                      ? `🗳 ${votes.length}/${e.aliveCount ?? '?'} votes`
                      : '🗳 Votes';

                    // Determine outcome: success if nominated player died this same day with enough votes
                    const dayNum = key.split('-')[1];
                    const needed = e.aliveCount ? Math.ceil(e.aliveCount / 2) : null;
                    const target = this.seats[e.to];
                    const diedThisDay = target?.dead
                      && target?.diedAt?.phase === 'day'
                      && String(target?.diedAt?.round) === String(dayNum);
                    const killedByRole = diedThisDay ? (target?.killedBy || '') : '';
                    const killedByIcon = killedByRole ? (ROLE_ICONS[killedByRole] || null) : null;
                    const hasEnoughVotes = needed !== null && votes.length >= needed;
                    const voteOutcome = votes.length === 0 ? ''
                      : (diedThisDay && hasEnoughVotes) ? 'vote-success'
                      : 'vote-fail';

                    return html`
                      <div class="nom-entry nom-entry--stacked">
                        <div class="nom-entry-main">
                          ${this._nomPlayerHtml(e.from)}
                          <span class="nom-arrow">→</span>
                          ${this._nomPlayerHtml(e.to, killedByIcon ? html`
                            <span class="nom-killedby" title="Killed by ${killedByRole}">
                              <img class="nom-killedby-icon" src="${killedByIcon}" alt="${killedByRole}">
                            </span>` : nothing)}
                          <button class="nom-vote-btn ${voteOutcome}"
                            @click="${() => this._onVoteMode(key, origIdx)}">${voteLabel}</button>
                          <button class="nom-del" title="Remove"
                            @click="${() => this._onDelete(key, origIdx)}">✕</button>
                        </div>
                        <div class="nom-voters">
                          ${(() => {
                            const rows = this._nomVoteRows(e, parseInt(dayNum, 10));
                            if (!rows.length) return html`<span class="nom-no-votes">No votes recorded</span>`;
                            const chip = ({ i, voted }) => html`
                              <span class="nom-voter-chip ${voted ? 'nom-vote-yes' : 'nom-vote-no'} ${this._alignClass(i)}">
                                <span class="nom-vote-mark">${voted ? '✓' : '✗'}</span>${this._seatLabel(i)}${voted && (e.ghostVoters || []).includes(i) ? html` <span class="nom-ghost-icon">👻</span>` : nothing}
                              </span>
                            `;
                            const votedRows = rows.filter(r => r.voted);
                            const notVotedRows = rows.filter(r => !r.voted);
                            return html`
                              ${votedRows.length ? html`<div class="nom-voters-row">${votedRows.map(chip)}</div>` : nothing}
                              ${notVotedRows.length ? html`<div class="nom-voters-row">${notVotedRows.map(chip)}</div>` : nothing}
                            `;
                          })()}
                        </div>
                      </div>
                    `;
                  })}
                </div>
              `;
            })}

          </div>
        </div>
      </div>
    `;
  }
}

customElements.define('botc-nominations-modal', BotcNominationsModal);
