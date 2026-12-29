import { game } from './game-store';
import type { ItemId } from '../packages/core-engine/src/types';
import type { BuildingType } from '../packages/core-engine/src/types';
import { BOSS_POSITION } from '../packages/core-engine/src/world';



const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Missing #app root.');

app.innerHTML = `
  <canvas id="game-canvas" aria-label="Hearthfall 3D game world"></canvas>
  <div class="vignette"></div>
  <header class="topbar">
    <div class="brand"><span class="brand-mark">◆</span><div><strong>HEARTHFALL</strong><small>A LIVING SANDBOX</small></div></div>
    <div class="world-status"><span class="status-dot"></span><span>PERSISTENT COAST</span><span class="divider">/</span><span id="peer-status">SOLO SHARD</span></div>
    <button class="icon-button" id="help-button" aria-label="How to play">?</button>
  </header>
  <aside class="hud-left">
    <section class="panel-card vitals">
      <div class="eyebrow">WAYFARER</div>
      <div class="health-row"><span>HEALTH</span><strong id="health-value">100</strong></div>
      <div class="health-track"><div id="health-fill"></div></div>
      <div class="location"><span id="location-name">Sunlit Frontier Coast</span><small id="playtime">00:00 ACTIVE</small></div>
    </section>
    <section class="panel-card inventory">
      <div class="eyebrow">SATCHEL</div>
      <div class="resource-grid">
        <div><span class="resource-icon wood">▰</span><strong id="wood-value">0</strong><small>WOOD</small></div>
        <div><span class="resource-icon stone">◆</span><strong id="stone-value">0</strong><small>STONE</small></div>
        <div><span class="resource-icon shard">✦</span><strong id="shard-value">0</strong><small>SHARDS</small></div>
      </div>
    </section>
    <section class="panel-card objective">
      <div class="eyebrow">CURRENT THREAD</div>
      <strong id="objective-title">Make yourself at home</strong>
      <p id="objective-copy">Gather resources. Craft a tool. Raise a Hearth.</p>
    </section>
  </aside>
  <aside class="hud-right">
    <section class="panel-card controls-card">
      <div class="eyebrow">FIELD GUIDE <span class="key-hint">H</span></div>
      <div class="control-row"><span>Move</span><span><kbd>WASD</kbd> / <kbd>ARROWS</kbd></span></div>
      <div class="control-row"><span>Gather</span><kbd>E</kbd></div>
      <div class="control-row"><span>Craft</span><kbd>C</kbd></div>
      <div class="control-row"><span>Build</span><kbd>B</kbd></div>
      <div class="control-row"><span>Attack / Parry</span><span><kbd>F</kbd> / <kbd>Q</kbd></span></div>
      <div class="control-row"><span>Wish Forge</span><kbd>V</kbd></div>
    </section>
    <section class="panel-card shard-card">
      <div class="eyebrow">CO-OP SHARD</div>
      <div class="shard-row"><input id="room-code" maxlength="12" placeholder="SHARD CODE" aria-label="Shard code" /><button id="shard-button" class="small-button">HOST / JOIN</button></div>
      <small id="shard-copy">Up to 8 players · host-authoritative</small>
    </section>
  </aside>
  <div class="boss-card" id="boss-card">
    <div><span class="eyebrow">OPT-IN PVP / SKILL ZONE</span><strong>MIST WARDEN</strong></div>
    <div class="boss-health"><div id="boss-fill"></div></div>
    <small id="boss-status">Craft gear or master the parry</small>
  </div>
  <div class="message" id="message" role="status"></div>
  <div class="action-dock">
    <button data-action="gather"><kbd>E</kbd><span>Gather</span></button>
    <button data-action="craft"><kbd>C</kbd><span>Craft</span></button>
    <button data-action="build"><kbd>B</kbd><span>Build</span></button>
    <button data-action="attack"><kbd>F</kbd><span>Strike</span></button>
    <button data-action="parry"><kbd>Q</kbd><span>Parry</span></button>
    <button data-action="wish" class="wish-button"><kbd>V</kbd><span>Wish Forge</span></button>
  </div>
  <div class="touch-controls" aria-label="Touch movement controls">
    <div class="touch-pad" aria-label="Movement pad">
      <button data-touch="up" aria-label="Move forward">▲</button>
      <button data-touch="left" aria-label="Move left">◀</button>
      <button data-touch="down" aria-label="Move backward">▼</button>
      <button data-touch="right" aria-label="Move right">▶</button>
    </div>
  </div>
  <div id="modal-root"></div>
  <div class="footer-note">NO WIPES <span>·</span> NO UPKEEP TAX <span>·</span> YOUR WORLD, YOUR RULES</div>
`;

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing UI element: ${selector}`);
  return element;
};

const modalRoot = $('#modal-root');
const message = $('#message');

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function modal(title: string, eyebrow: string, content: string): void {
  const active = document.activeElement;
  const focusedId = active instanceof HTMLElement ? active.id : '';
  const selectionStart = active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement ? active.selectionStart : null;
  const selectionEnd = active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement ? active.selectionEnd : null;

  modalRoot.innerHTML = `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-label="${title}"><button class="modal-close" aria-label="Close">×</button><div class="eyebrow">${eyebrow}</div><h2>${title}</h2>${content}</section></div>`;
  const closeModal = (): void => {
    modalRoot.innerHTML = '';
    game.openPanel(null);
  };
  $('.modal-close').addEventListener('click', closeModal);
  modalRoot.querySelector('.modal-backdrop')?.addEventListener('click', (event) => {
    if (event.target === event.currentTarget) closeModal();
  });
  if (panelHasTextInput()) {
    const input = modalRoot.querySelector<HTMLTextAreaElement>('textarea');
    if (input) {
      input.value = game.wishDraft;
      input.focus({ preventScroll: true });
      const start = focusedId === 'wish-input' && selectionStart !== null ? selectionStart : input.value.length;
      const end = focusedId === 'wish-input' && selectionEnd !== null ? selectionEnd : input.value.length;
      input.setSelectionRange(start, end);
    }
  } else {
    const target = focusedId ? modalRoot.querySelector<HTMLElement>(`#${focusedId}`) : null;
    (target ?? $('.modal-close')).focus({ preventScroll: true });
  }

}

function panelHasTextInput(): boolean {
  return game.panel === 'wish';
}

function renderModal(): void {
  const panel = game.panel;
  if (!panel || panel === 'help') {
    if (panel === 'help') renderHelp();
    else modalRoot.innerHTML = '';
    return;
  }
  if (panel === 'craft') renderCraft();
  else if (panel === 'build') renderBuild();
  else if (panel === 'wish') renderWish();
}

function renderCraft(): void {
  const cards = game.availableItems.map((item) => {
    const owned = game.world.inventory.items[item.id] ?? 0;
    const affordable = game.world.inventory.wood >= item.cost.wood && game.world.inventory.stone >= item.cost.stone && game.world.inventory.shard >= item.cost.shard;
    return `<button class="content-card ${affordable ? '' : 'unaffordable'}" data-item="${item.id}"><div class="card-top"><span class="item-glyph">${item.id === 'blade' ? '⚔' : item.id === 'turret' ? '⌖' : item.id === 'ward' ? '◇' : item.id === 'wayfarer' ? '➶' : '⚒'}</span><span class="tier">TIER ${item.tier}${owned ? ` · OWNED ${owned}` : ''}</span></div><strong>${item.name}</strong><p>${item.description}</p><div class="cost"><span>${item.cost.wood} wood</span><span>${item.cost.stone} stone</span><span>${item.cost.shard} shards</span></div></button>`;
  }).join('');
  modal('Craft your path', 'WORKBENCH · EARNABLE PARITY', `<p class="modal-intro">Every tool can be earned through play. Choose craftsmanship or mechanical mastery.</p><div class="content-grid">${cards}</div>`);
  modalRoot.querySelectorAll<HTMLButtonElement>('[data-item]').forEach((button) => button.addEventListener('click', () => game.craft(button.dataset.item as ItemId)));
}

function renderBuild(): void {
  const cards = game.availableStructures.map((structure) => `<button class="content-card ${structure.id === game.selectedBuilding ? 'selected' : ''}" data-building="${structure.id}"><div class="card-top"><span class="item-glyph">▦</span><span class="tier">PRIMITIVE ${structure.primitive + 1}</span></div><strong>${structure.name}</strong><div class="cost"><span>${structure.cost.wood} wood</span><span>${structure.cost.stone} stone</span><span>${structure.cost.shard} shards</span></div></button>`).join('');
  modal('Build without upkeep', 'HEARTH ANCHOR · LAZY DECAY', `<p class="modal-intro">Choose a primitive, then press <kbd>B</kbd> or <kbd>Enter</kbd> to place it on the grid. Structures weather gracefully and archive their blueprints forever.</p><div class="content-grid">${cards}</div><button class="primary-button" id="place-building">Place selected · Enter</button> <button class="text-button" id="maintain-button">Maintain nearest structure · no tax</button>`);
  modalRoot.querySelectorAll<HTMLButtonElement>('[data-building]').forEach((button) => button.addEventListener('click', () => game.selectBuilding(button.dataset.building as BuildingType)));
  $('#place-building').addEventListener('click', () => game.place());
  $('#maintain-button').addEventListener('click', () => { game.maintain(); renderModal(); });
}

function renderWish(): void {
  const forgeUnlocked = game.world.player.activePlaySeconds >= 15 * 60;
  const votingUnlocked = game.world.player.activePlaySeconds >= 3 * 60 * 60 || game.world.player.voiceCredits > 0;
  const proposals = game.proposals.length ? game.proposals.map((proposal) => `<article class="proposal"><div><span class="eyebrow">${proposal.tier.toUpperCase()} · ROI ${proposal.roi}</span><strong>${proposal.intent.mechanic_type}</strong><p>${proposal.intent.balance_tradeoff}</p></div><div class="vote-control"><button data-vote="${proposal.id}" ${votingUnlocked ? '' : 'disabled'}>+${game.voteAmount} vote</button><small>${proposal.votes} votes · ${proposal.valueAdd} value</small></div></article>`).join('') : '<p class="empty-state">No wishes yet. The first idea is yours.</p>';
  modal('Wish Forge', 'PLAYER-GUIDED EVOLUTION', `<p class="modal-intro">Describe a mechanic. Your words are sanitized, structured, and scored for value and difficulty.</p><textarea id="wish-input" maxlength="1200" placeholder="I wish for a cursed glass sword that deals triple damage but shatters after five hits…"></textarea><div class="wish-actions"><span>Zero-tool extraction · no secrets</span><button class="primary-button" id="submit-wish" ${forgeUnlocked ? '' : 'disabled'}>${forgeUnlocked ? 'Forge wish' : `Unlocks in ${formatTime(15 * 60 - game.world.player.activePlaySeconds)}`}</button></div><div class="backlog-title"><span>COMMUNITY BACKLOG</span><small>${votingUnlocked ? `VOICE CREDITS: ${game.world.player.voiceCredits}` : `${formatTime(3 * 60 * 60 - game.world.player.activePlaySeconds)} UNTIL VOTING`}</small></div><div class="proposal-list">${proposals}</div>`);
  const wishInput = $('#wish-input') as HTMLTextAreaElement;
  wishInput.addEventListener('input', (event) => { game.wishDraft = (event.target as HTMLTextAreaElement).value; });
  wishInput.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') game.openPanel(null);
  });
  $('#submit-wish').addEventListener('click', () => game.submitWish());
  modalRoot.querySelectorAll<HTMLButtonElement>('[data-vote]').forEach((button) => button.addEventListener('click', () => game.vote(button.dataset.vote ?? '')));
}

function renderHelp(): void {
  modal('A world that remembers', 'FIELD GUIDE', `<div class="help-grid"><section><span>01</span><h3>Gather & craft</h3><p>Walk to a glowing resource sprite and press E. Craft six baseline tools at the workbench.</p></section><section><span>02</span><h3>Build & remember</h3><p>Press B to choose a primitive. Your world saves locally and never wipes.</p></section><section><span>03</span><h3>Choose your mastery</h3><p>Defeat the Mist Warden with crafted gear and a turret, or three well-timed parries.</p></section><section><span>04</span><h3>Guide the world</h3><p>Open the Wish Forge after 15 minutes of play. Earn Voice Credits after three hours.</p></section></div><p class="modal-intro">The Mist Warden is in the purple ruins to the west. Red telegraph means strike incoming.</p>`);
}

function updateHud(): void {
  $('#health-value').textContent = String(Math.round(game.world.player.health));
  ($('#health-fill') as HTMLDivElement).style.width = `${game.world.player.health}%`;
  $('#wood-value').textContent = String(game.world.inventory.wood);
  $('#stone-value').textContent = String(game.world.inventory.stone);
  $('#shard-value').textContent = String(game.world.inventory.shard);
  $('#playtime').textContent = `${formatTime(game.world.player.activePlaySeconds)} ACTIVE`;
  $('#peer-status').textContent = game.connection.connected ? `SHARD ${game.roomCode} · ${game.connectedPeers + 1}/8` : 'SOLO SHARD';
  $('#shard-copy').textContent = game.connection.connected
    ? `${game.connection.isHost ? 'Host authoritative' : 'Client'} · ${game.connectedPeers} peer(s) connected`
    : 'Up to 8 players · host-authoritative';
  $('#shard-button').textContent = game.connection.connected ? 'LEAVE' : 'HOST / JOIN';
  $('#boss-fill').style.width = `${(game.encounter.health / 18) * 100}%`;
  $('#boss-status').textContent = game.world.boss.defeated ? 'Defeated · the ruins are quiet' : `${game.encounter.parries}/3 parries · ${game.encounter.phase}`;
  $('#boss-card').classList.toggle('defeated', game.world.boss.defeated);
  const nearBoss = Math.hypot(game.world.player.x - BOSS_POSITION.x, game.world.player.z - BOSS_POSITION.z) < 5;
  $('#location-name').textContent = nearBoss ? 'Mist Ruin · Opt-in Skill Zone' : 'Sunlit Frontier Coast';
  const gathered = Object.keys(game.world.gathered).length;
  const built = game.world.structures.length - 1;
  $('#objective-title').textContent = game.world.boss.defeated ? 'A world of your own' : built > 0 ? 'The Mist Warden stirs' : 'Make yourself at home';
  $('#objective-copy').textContent = game.world.boss.defeated ? `${gathered} nodes gathered · ${built} structures raised · keep exploring` : built > 0 ? 'Craft a Shard Blade and turret, or parry three times.' : 'Gather resources. Craft a tool. Raise a Hearth.';
  if (message.textContent !== game.message) {
    message.textContent = game.message;
    message.classList.add('visible');
    window.clearTimeout(messageTimeout);
    messageTimeout = window.setTimeout(() => message.classList.remove('visible'), 4500);
  }
  renderModal();
}

let messageTimeout = 0;

const actions: Record<string, () => void> = {
  gather: () => game.gather(),
  craft: () => game.openPanel(game.panel === 'craft' ? null : 'craft'),
  build: () => game.openPanel(game.panel === 'build' ? null : 'build'),
  attack: () => game.attack(),
  parry: () => game.parry(),
  wish: () => game.openPanel(game.panel === 'wish' ? null : 'wish'),
};

document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((button) => button.addEventListener('click', () => actions[button.dataset.action ?? '']?.()));
$('#help-button').addEventListener('click', () => game.openPanel('help'));
$('#shard-button').addEventListener('click', () => { if (game.connection.connected) game.leaveShard(); else void game.hostOrJoin(($('#room-code') as HTMLInputElement).value); });

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (event.key === 'Escape') {
    game.openPanel(null);
    return;
  }
  if (game.panel === 'build' && (event.key === 'Enter' || key === 'b')) {
    event.preventDefault();
    game.place();
    return;
  }
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || game.panel !== null) return;
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
  if (key === 'e') game.gather();
  if (key === 'c') game.openPanel(game.panel === 'craft' ? null : 'craft');
  if (key === 'b') game.openPanel('build');
  if (key === 'v') game.openPanel(game.panel === 'wish' ? null : 'wish');
  if (key === 'f') game.attack();
  if (key === 'q') game.parry();
  if (key === 'h' || key === '?') game.openPanel(game.panel === 'help' ? null : 'help');
  if (key === 'escape') game.openPanel(null);
});

const pressed = new Set<string>();
window.addEventListener('keydown', (event) => {
  if (game.panel === null && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) pressed.add(event.key.toLowerCase());
});
window.addEventListener('keyup', (event) => pressed.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => pressed.clear());

document.querySelectorAll<HTMLButtonElement>('[data-touch]').forEach((button) => {
  const key = button.dataset.touch === 'up' ? 'w' : button.dataset.touch === 'down' ? 's' : button.dataset.touch === 'left' ? 'a' : 'd';
  const release = (): void => { pressed.delete(key); };
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    pressed.add(key);
  });
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
});

export function updateMovement(delta: number): void {
  if (game.panel !== null) {
    pressed.clear();
    return;
  }
  let dx = 0;
  let dz = 0;
  if (pressed.has('w') || pressed.has('arrowup')) dz -= 1;
  if (pressed.has('s') || pressed.has('arrowdown')) dz += 1;
  if (pressed.has('a') || pressed.has('arrowleft')) dx -= 1;
  if (pressed.has('d') || pressed.has('arrowright')) dx += 1;
  if (dx === 0 && dz === 0) return;
  const length = Math.hypot(dx, dz);
  game.move(dx / length, dz / length, delta, pressed.has('shift'));
}

export { updateHud };
