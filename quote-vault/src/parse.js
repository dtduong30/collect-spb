const TRAILING_TAG = /(?:^|\s)#([\p{L}\p{N}_-]+)\s*$/u;

export function parseMessage(content) {
  let text = content.trim();
  const tags = [];
  for (let m; (m = TRAILING_TAG.exec(text)); ) {
    tags.unshift(m[1].toLowerCase());
    text = text.slice(0, m.index).trim();
  }
  return { text, tags: [...new Set(tags)] };
}
