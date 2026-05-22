function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, '&#96;');
}

if (typeof window !== 'undefined') {
  window.RenderUtils = {
    escapeHtml,
    escapeAttribute
  };
}

if (typeof module !== 'undefined') {
  module.exports = {
    escapeHtml,
    escapeAttribute
  };
}
