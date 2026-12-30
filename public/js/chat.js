const MAX_DOM_MESSAGES = 120;

export class ChatFeed {
  constructor(feedElements) {
    this.feeds = Array.isArray(feedElements) ? feedElements.filter(Boolean) : [];
  }

  clear() {
    for (const el of this.feeds) {
      el.replaceChildren();
    }
  }

  appendMessage(msg) {
    if (!msg) return;
    for (const feed of this.feeds) {
      const shouldStick = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 72;
      const row = this._createRow(msg);
      feed.appendChild(row);

      while (feed.children.length > MAX_DOM_MESSAGES) {
        feed.removeChild(feed.firstElementChild);
      }

      if (shouldStick || msg.kind === 'correct' || msg.kind === 'close') {
        feed.scrollTop = feed.scrollHeight;
      }
    }
  }

  _createRow(msg) {
    const div = document.createElement('div');
    const kind = msg.kind || 'chat';
    div.className = `chat-msg ${kind}`;

    if (kind === 'system' || kind === 'correct' || kind === 'close') {
      div.textContent = String(msg.text || '');
      return div;
    }

    const author = document.createElement('span');
    author.className = 'chat-msg-author';
    author.textContent = `${msg.name || 'Player'}:`;

    const body = document.createElement('span');
    body.textContent = ` ${msg.text || ''}`;

    div.appendChild(author);
    div.appendChild(body);
    return div;
  }
}
