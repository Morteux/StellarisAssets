// Stellaris Assets browser: reads index.json (written by the Codex Ignis extractor, tools/extract/export_assets.py)
// and lists every image by folder, searchable by file, sprite key (GFX_...) or English game name.
const REPOSITORY = 'Morteux/StellarisAssets';
const BRANCH = 'main';
const INDEX_URL = 'index.json';
const API_URL = `https://api.github.com/repos/${REPOSITORY}/git/trees/${BRANCH}?recursive=1`;
const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
const PAGE_SIZE = 240;

const state = { assets: [], folder: '', query: '', sort: 'name', shown: PAGE_SIZE, meta: null };
const $ = (s) => document.querySelector(s);

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}

function assetUrl(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function folderOf(path) {
  const i = path.lastIndexOf('/');
  return i === -1 ? '(root)' : path.slice(0, i);
}

function filenameOf(path) {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Index row → asset of the page (with the lower-case text the search looks into). */
function toAsset(row) {
  const asset = { path: row.file, category: row.category || '', name: row.name || '', sprites: row.sprites || [],
    w: row.w, h: row.h, source: row.source || '', frame: row.frame, frames: row.frames, gfx: row.gfx || [] };
  asset.search = [asset.path, asset.name, ...asset.sprites].join('\n').toLowerCase();
  return asset;
}

function renderFolders() {
  const counts = new Map();
  for (const asset of state.assets) {
    const folder = folderOf(asset.path);
    counts.set(folder, (counts.get(folder) || 0) + 1);
  }
  const folders = [...counts.keys()].sort((a, b) => a.localeCompare(b));
  $('#folder-count').textContent = folders.length;
  const button = (folder, label, count, depth = 0) =>
    `<button class="folder-button ${state.folder === folder ? 'active' : ''}" data-folder="${escapeHtml(folder)}" style="padding-left:${9 + depth * 12}px"><span class="folder-name">${label}</span><span class="folder-count">${count}</span></button>`;
  $('#folders').innerHTML = button('', 'All assets', state.assets.length) + folders.map(folder => {
    const depth = folder === '(root)' ? 0 : folder.split('/').length - 1;
    return button(folder, `▱ ${escapeHtml(depth ? filenameOf(folder) : folder)}`, counts.get(folder), depth);
  }).join('');
  $('#folders').querySelectorAll('.folder-button').forEach(btn => btn.addEventListener('click', () => {
    state.folder = btn.dataset.folder;
    state.shown = PAGE_SIZE;
    renderFolders();
    renderAssets();
  }));
}

function filteredAssets() {
  const words = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const result = state.assets.filter(asset => {
    if (state.folder && folderOf(asset.path) !== state.folder) return false;
    return words.every(w => asset.search.includes(w));
  });
  const label = a => (a.name || filenameOf(a.path)).toLowerCase();
  result.sort((a, b) => {
    if (state.sort === 'folder') return folderOf(a.path).localeCompare(folderOf(b.path)) || filenameOf(a.path).localeCompare(filenameOf(b.path));
    if (state.sort === 'game-name') return label(a).localeCompare(label(b)) || a.path.localeCompare(b.path);
    return filenameOf(a.path).localeCompare(filenameOf(b.path)) || a.path.localeCompare(b.path);
  });
  return result;
}

function copyText(text, button) {
  navigator.clipboard.writeText(text).then(() => {
    const old = button.textContent;
    button.textContent = 'Copied';
    setTimeout(() => { button.textContent = old; }, 1000);
  });
}

function saveTextAsFile(text, button) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'StellarisAssetsFileTree.txt';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  const old = button.textContent;
  button.textContent = 'Saved';
  setTimeout(() => { button.textContent = old; }, 1000);
}

function details(asset) {
  const parts = [];
  if (asset.w) parts.push(`${asset.w}×${asset.h}`);
  if (asset.frame) parts.push(`frame ${asset.frame}/${asset.frames}`);
  if (asset.source) parts.push(asset.source);
  return parts.join(' · ');
}

function openLightbox(asset) {
  const url = new URL(assetUrl(asset.path), document.baseURI).href;
  $('#lightbox-image').src = url;
  $('#lightbox-image').alt = asset.name || filenameOf(asset.path);
  $('#lightbox-name').textContent = asset.name ? `${asset.name} — ${asset.path}` : asset.path;
  $('#lightbox-details').textContent = [asset.sprites.join(', '), details(asset), asset.gfx.join(', ')].filter(Boolean).join(' · ');
  $('#lightbox-copy').onclick = () => copyText(url, $('#lightbox-copy'));
  $('#lightbox').hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeLightbox() {
  $('#lightbox').hidden = true;
  $('#lightbox-image').src = '';
  document.body.style.overflow = '';
}

function buildFileTree(paths) {
  const root = { dirs: new Map(), files: [] };
  for (const path of paths) {
    const parts = path.split('/').filter(Boolean);
    const name = parts.pop();
    let node = root;
    for (const part of parts) {
      if (!node.dirs.has(part)) node.dirs.set(part, { dirs: new Map(), files: [] });
      node = node.dirs.get(part);
    }
    node.files.push(name);
  }
  function renderNode(node, prefix) {
    const entries = [
      ...[...node.dirs.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, child]) => ({ type: 'dir', name, child })),
      ...node.files.sort((a, b) => a.localeCompare(b)).map(name => ({ type: 'file', name })),
    ];
    return entries.map((entry, index) => {
      const isLast = index === entries.length - 1;
      const branch = isLast ? '└── ' : '├── ';
      if (entry.type === 'dir') return prefix + branch + entry.name + '/\n' + renderNode(entry.child, prefix + (isLast ? '    ' : '│   '));
      return prefix + branch + entry.name;
    }).join('\n');
  }
  const body = renderNode(root, '');
  return body ? 'StellarisAssets/\n' + body : 'StellarisAssets/';
}

function openTreeModal() {
  $('#file-tree-output').value = buildFileTree(state.assets.map(a => a.path));
  $('#tree-modal').hidden = false;
  document.body.style.overflow = 'hidden';
  $('#file-tree-output').focus();
}

function closeTreeModal() {
  $('#tree-modal').hidden = true;
  document.body.style.overflow = '';
}

function card(asset) {
  const file = filenameOf(asset.path);
  const url = assetUrl(asset.path);
  const title = asset.name || file;
  const key = asset.sprites[0] || '';
  return `<article class="asset-card" data-file="${escapeHtml(asset.path)}">
    <button class="thumb-button" type="button" data-preview="${escapeHtml(asset.path)}" aria-label="Preview ${escapeHtml(title)}"><img class="thumb" loading="lazy" decoding="async" src="${url}" alt="${escapeHtml(title)}"></button>
    <div class="asset-info">
      <div class="asset-name" title="${escapeHtml(title)}">${escapeHtml(title)}</div>
      ${asset.name ? `<div class="asset-file" title="${escapeHtml(file)}">${escapeHtml(file)}</div>` : ''}
      ${key ? `<div class="asset-key" title="${escapeHtml(asset.sprites.join(', '))}">${escapeHtml(key)}${asset.sprites.length > 1 ? ` +${asset.sprites.length - 1}` : ''}</div>` : ''}
      <div class="asset-path" title="${escapeHtml(asset.path)} · ${escapeHtml(details(asset))}">${escapeHtml(asset.w ? `${asset.w}×${asset.h}` : asset.path)}</div>
      <div class="asset-actions">
        <a class="button open-link" href="${url}" target="_blank" rel="noreferrer">Open</a>
        <button class="button copy-button" type="button" data-copy="${escapeHtml(url)}">Copy URL</button>
      </div>
    </div>
  </article>`;
}

function renderAssets() {
  const assets = filteredAssets();
  const visible = assets.slice(0, state.shown);
  $('#result-count').textContent = `${assets.length.toLocaleString()} asset${assets.length === 1 ? '' : 's'}`;
  $('#status').style.display = assets.length ? 'none' : 'block';
  $('#status').textContent = state.query ? 'No matching assets.' : 'No assets in this folder.';

  const groups = new Map();
  for (const asset of visible) {
    const folder = folderOf(asset.path);
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder).push(asset);
  }
  $('#asset-groups').innerHTML = [...groups.entries()].map(([folder, items]) => `
    <section class="asset-group">
      <div class="group-header"><h2>${escapeHtml(folder)}</h2><span>${items.length}</span></div>
      <div class="asset-grid">${items.map(card).join('')}</div>
    </section>`).join('');
  const more = $('#show-more');
  more.hidden = assets.length <= visible.length;
  more.textContent = `Show more (${(assets.length - visible.length).toLocaleString()} left)`;
  $('#asset-groups').querySelectorAll('[data-preview]').forEach(el => el.addEventListener('click', () => {
    const asset = state.assets.find(a => a.path === el.dataset.preview);
    if (asset) openLightbox(asset);
  }));
  $('#asset-groups').querySelectorAll('[data-copy]').forEach(el => el.addEventListener('click', () => copyText(new URL(el.dataset.copy, document.baseURI).href, el)));
}

async function loadIndex() {
  const response = await fetch(INDEX_URL, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`index.json: HTTP ${response.status}`);
  const data = await response.json();
  state.meta = data;
  return data.items.map(toAsset);
}

async function loadTree() {
  const response = await fetch(API_URL, { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return data.tree.filter(item => item.type === 'blob' && IMAGE_EXTENSIONS.test(item.path)).map(item => toAsset({ file: item.path }));
}

async function init() {
  const params = new URLSearchParams(location.search);
  state.query = params.get('q') || '';
  state.folder = params.get('folder') || '';
  $('#search').value = state.query;
  try {
    try {
      state.assets = await loadIndex();
      $('#index-version').textContent = state.meta.gameVersion ? `Game files ${state.meta.gameVersion}` : '';
    } catch (error) {
      console.warn('No index.json, listing the GitHub repository tree instead.', error);
      state.assets = await loadTree();
    }
    $('#tree-button').disabled = false;
    renderFolders();
    renderAssets();
  } catch (error) {
    console.error(error);
    $('#status').style.display = 'block';
    $('#status').textContent = 'Could not load the asset index.';
  }
}

$('#search').addEventListener('input', e => { state.query = e.target.value; state.shown = PAGE_SIZE; renderAssets(); });
$('#sort').addEventListener('change', e => { state.sort = e.target.value; renderAssets(); });
$('#show-more').addEventListener('click', () => { state.shown += PAGE_SIZE; renderAssets(); });
$('#tree-button').addEventListener('click', openTreeModal);
$('#tree-close').addEventListener('click', closeTreeModal);
$('#tree-copy').addEventListener('click', () => copyText($('#file-tree-output').value, $('#tree-copy')));
$('#tree-save').addEventListener('click', () => saveTextAsFile($('#file-tree-output').value, $('#tree-save')));
$('#tree-modal').addEventListener('click', e => { if (e.target.id === 'tree-modal') closeTreeModal(); });
$('#lightbox-close').addEventListener('click', closeLightbox);
$('#lightbox').addEventListener('click', e => { if (e.target.id === 'lightbox') closeLightbox(); });
document.addEventListener('keydown', e => {
  if (e.key === '/' && document.activeElement !== $('#search')) { e.preventDefault(); $('#search').focus(); }
  if (e.key === 'Escape') {
    if (!$('#tree-modal').hidden) closeTreeModal();
    else closeLightbox();
  }
});
init();
