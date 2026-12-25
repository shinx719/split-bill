export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function button(text, label, onclick) {
  const node = el('button', { type: 'button', textContent: text, onclick });
  if (label) node.setAttribute('aria-label', label);
  return node;
}
