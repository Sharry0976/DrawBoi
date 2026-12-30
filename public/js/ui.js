export const AVATAR_COLORS = [
  '#EF4444', '#F97316', '#F59E0B', '#22C55E',
  '#06B6D4', '#3B82F6', '#6366F1', '#A855F7',
  '#EC4899', '#14B8A6', '#E11D48', '#475569',
];

export const AVATAR_ICONS = [
  'fox', 'cat', 'frog', 'duck', 'owl', 'bear',
  'star', 'ghost', 'bolt', 'rocket', 'pizza', 'brush',
];

const ICON_SVG_INNER = {
  fox: '<path d="M4 9l4-5 4 4 4-4 4 5-2 9-6 3-6-3-2-9z"/><circle cx="9.5" cy="12" r="1"/><circle cx="14.5" cy="12" r="1"/>',
  cat: '<path d="M5 10l2-5 4 3h2l4-3 2 5v4a6 6 0 0 1-14 0v-4z"/><circle cx="9.5" cy="13" r="1"/><circle cx="14.5" cy="13" r="1"/>',
  frog: '<circle cx="8" cy="8" r="2.5"/><circle cx="16" cy="8" r="2.5"/><path d="M4 13a8 6 0 0 0 16 0 8 6 0 0 0-16 0z"/>',
  duck: '<path d="M12 5a4 4 0 0 1 4 4c0 1.4-.7 2.6-1.8 3.3L19 14l-1.5 4H6.5L5 13c0-2.5 2-4 4.2-4.2A4 4 0 0 1 12 5z"/>',
  owl: '<circle cx="9" cy="11" r="2.2"/><circle cx="15" cy="11" r="2.2"/><path d="M5 8l3-3 4 2 4-2 3 3v7a5 5 0 0 1-14 0V8z"/>',
  bear: '<circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="7" r="2.5"/><circle cx="12" cy="13" r="6.5"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.6l6.2-.9L12 3z"/>',
  ghost: '<path d="M12 3a7 7 0 0 0-7 7v10l3-2 4 2 4-2 3 2V10a7 7 0 0 0-7-7z"/><circle cx="9.5" cy="11" r="1"/><circle cx="14.5" cy="11" r="1"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
  rocket: '<path d="M12 2c3.5 3 5 7 5 11l-2 2H9l-2-2c0-4 1.5-8 5-11z"/><path d="M9 15l-2 4 4-1 1 3 1-3 4 1-2-4"/>',
  pizza: '<path d="M12 3L3 19a15 15 0 0 0 18 0L12 3z"/><circle cx="11" cy="12" r="1"/><circle cx="14" cy="15" r="1"/>',
  brush: '<path d="M18.4 2.6a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4z"/><path d="M4 20c1.5-2 2.5-3 4-3"/>',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

export function createAvatarSvg(iconName) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  // Static developer-defined icon paths only (no user data).
  svg.innerHTML = ICON_SVG_INNER[iconName] || ICON_SVG_INNER.star;
  return svg;
}

export function createAvatarBadge(avatar, sizeClass = '') {
  const badge = document.createElement('div');
  badge.className = `avatar-badge ${sizeClass}`.trim();
  const color = avatar && AVATAR_COLORS.includes(avatar.color) ? avatar.color : AVATAR_COLORS[0];
  const icon = avatar && AVATAR_ICONS.includes(avatar.icon) ? avatar.icon : AVATAR_ICONS[0];
  badge.style.backgroundColor = color;
  badge.appendChild(createAvatarSvg(icon));
  return badge;
}

export function showToast(message, variant = 'info', durationMs = 2800) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast ${variant}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, durationMs);
}

export function renderLobbyPlayers(container, players, myPlayerId, speakingIds = new Set()) {
  container.replaceChildren();
  const maxSlots = 12;

  for (const player of players) {
    const tile = document.createElement('div');
    tile.className = 'lobby-player-tile';
    if (player.id === myPlayerId) tile.classList.add('is-me');

    const avatarBadge = createAvatarBadge(player.avatar);
    avatarBadge.dataset.playerId = player.id;
    if (speakingIds.has(player.id)) avatarBadge.classList.add('is-speaking');
    tile.appendChild(avatarBadge);

    const meta = document.createElement('div');
    meta.className = 'lobby-player-meta';

    const name = document.createElement('div');
    name.className = 'lobby-player-name';
    name.textContent = player.name;
    meta.appendChild(name);

    const tags = document.createElement('div');
    tags.className = 'lobby-player-tags';
    if (player.isHost) {
      const hostTag = document.createElement('span');
      hostTag.className = 'tag-chip host';
      hostTag.textContent = 'HOST';
      tags.appendChild(hostTag);
    }
    if (player.id === myPlayerId) {
      const youTag = document.createElement('span');
      youTag.className = 'tag-chip you';
      youTag.textContent = 'YOU';
      tags.appendChild(youTag);
    }
    if (player.voiceJoined) {
      const voiceTag = document.createElement('span');
      voiceTag.className = `voice-chip ${player.voiceMuted ? 'muted' : ''}`.trim();
      voiceTag.textContent = player.voiceMuted ? 'MIC OFF' : 'VOICE';
      tags.appendChild(voiceTag);
    }
    if (tags.children.length > 0) meta.appendChild(tags);

    tile.appendChild(meta);
    container.appendChild(tile);
  }

  const remaining = Math.max(0, maxSlots - players.length);
  for (let i = 0; i < remaining; i++) {
    const empty = document.createElement('div');
    empty.className = 'lobby-player-tile empty';
    empty.textContent = 'Open slot';
    container.appendChild(empty);
  }
}

export function renderScoreboard(container, players, myPlayerId, speakingIds = new Set()) {
  container.replaceChildren();
  const sorted = [...players].sort((a, b) => b.score - a.score);

  sorted.forEach((player, idx) => {
    const row = document.createElement('div');
    row.className = 'score-row';
    if (player.id === myPlayerId) row.classList.add('is-me');
    if (player.isDrawer) row.classList.add('is-drawer');
    else if (player.hasGuessed) row.classList.add('has-guessed');

    const rank = document.createElement('div');
    rank.className = 'score-rank';
    rank.textContent = `#${idx + 1}`;
    row.appendChild(rank);

    const avatarBadge = createAvatarBadge(player.avatar, 'avatar-sm');
    avatarBadge.dataset.playerId = player.id;
    if (speakingIds.has(player.id)) avatarBadge.classList.add('is-speaking');
    row.appendChild(avatarBadge);

    const info = document.createElement('div');
    info.className = 'score-info';

    const name = document.createElement('div');
    name.className = 'score-name';
    name.textContent = player.id === myPlayerId ? `${player.name} (you)` : player.name;
    info.appendChild(name);

    const pts = document.createElement('div');
    pts.className = 'score-pts';
    pts.textContent = player.voiceJoined
      ? `${player.score} pts · ${player.voiceMuted ? '🔇' : '🎙'}`
      : `${player.score} pts`;
    info.appendChild(pts);

    row.appendChild(info);

    const status = document.createElement('div');
    status.className = 'score-status';
    if (player.isDrawer) {
      status.textContent = '✏️';
      status.title = 'Drawing';
    } else if (player.hasGuessed) {
      status.textContent = '✅';
      status.title = 'Guessed!';
    } else if (player.isHost) {
      status.textContent = '👑';
      status.title = 'Host';
    }
    row.appendChild(status);

    container.appendChild(row);
  });
}

export function renderTurnEndScores(container, scores = []) {
  container.replaceChildren();
  for (const entry of scores) {
    const row = document.createElement('div');
    row.className = 'turn-score-row';

    const name = document.createElement('span');
    name.textContent = entry.name;

    const delta = document.createElement('span');
    delta.className = `turn-score-delta ${entry.delta > 0 ? '' : 'zero'}`.trim();
    delta.textContent = entry.delta > 0 ? `+${entry.delta} pts` : '+0';

    row.appendChild(name);
    row.appendChild(delta);
    container.appendChild(row);
  }
}

export function renderGameEndStandings(podiumEl, listEl, leaderboard = []) {
  podiumEl.replaceChildren();
  listEl.replaceChildren();

  const topThree = leaderboard.slice(0, 3);
  const medals = ['1st', '2nd', '3rd'];
  topThree.forEach((player, idx) => {
    const slot = document.createElement('div');
    slot.className = `podium-slot place-${idx + 1}`;

    const medal = document.createElement('div');
    medal.className = 'podium-medal';
    medal.textContent = medals[idx];
    slot.appendChild(medal);

    slot.appendChild(createAvatarBadge(player.avatar, 'avatar-sm'));

    const name = document.createElement('div');
    name.className = 'podium-name';
    name.textContent = player.name;
    slot.appendChild(name);

    const score = document.createElement('div');
    score.className = 'podium-score';
    score.textContent = `${player.score} pts`;
    slot.appendChild(score);

    podiumEl.appendChild(slot);
  });

  const rest = leaderboard.slice(3);
  rest.forEach((player, idx) => {
    const row = document.createElement('div');
    row.className = 'turn-score-row';

    const left = document.createElement('span');
    left.textContent = `#${idx + 4}  ${player.name}`;

    const right = document.createElement('span');
    right.textContent = `${player.score} pts`;

    row.appendChild(left);
    row.appendChild(right);
    listEl.appendChild(row);
  });
}
