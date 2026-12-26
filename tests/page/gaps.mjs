// Read the rendered boxes once. Cropped rows and controls behind a sheet cannot
// be judged from their layout sizes alone.
export function boxes() {
  const w = innerWidth, h = innerHeight, top = document.elementFromPoint(w / 2, h / 2);
  const root = top?.closest('dialog[open]') ?? [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  const controls = 'button,summary,input:not([type=file],[type=hidden]),textarea,select,a[href],[role=button],.switch label';
  const all = [], pictures = [], style = getComputedStyle;
  const name = e => e.id ? '#' + e.id : e.localName + [...e.classList].map(c => '.' + c).join('');
  function visit(e, parent, clip, target) {
    if (!(e instanceof HTMLElement) || e.matches('script,style,option,[inert]')) return;
    const s = style(e);
    if (s.display === 'none' || s.opacity === '0' || s.clipPath === 'inset(50%)') return;
    const r = e.getBoundingClientRect(), fixed = s.position === 'fixed';
    const [x, y, end, bottom] = fixed ? [0, 0, w, h] : clip;
    const l = Math.max(x, r.left), t = Math.max(y, r.top), b = Math.min(bottom, r.bottom), a = Math.min(end, r.right);
    let id = parent;
    const press = !target && e.matches(controls) && s.pointerEvents !== 'none';
    if (a - l > 1 && b - t > 1 && s.visibility === 'visible') {
      const hit = (u, v) => e.contains(document.elementFromPoint(l + (a - l) * u, t + (b - t) * v));
      const seen = hit(.5, .5) || hit(.15, .15) || hit(.85, .85) || hit(.85, .15) || hit(.15, .85);
      id = all.length;
      if (seen && e instanceof HTMLImageElement && e.naturalWidth) {
        const fit = s.objectFit === 'contain' ? Math.min(r.width / e.naturalWidth, r.height / e.naturalHeight) : 0;
        pictures.push({name: name(e), owner: name(e.parentElement), width: fit ? e.naturalWidth * fit : r.width,
          height: fit ? e.naturalHeight * fit : r.height});
      }
      all.push({id, parent, name: name(e), press, seen, l, t, r: a, b, height: r.height, width: r.width,
        label: press ? (e.getAttribute('aria-label') || e.innerText || e.title || '').trim().slice(0, 12) : '',
        primary: e.matches('.primary'), wrap: s.flexWrap !== 'nowrap' && s.display.includes('flex'),
        auto: e.computedStyleMap().get('margin-left')?.toString() === 'auto', autoEnd: e.computedStyleMap().get('margin-right')?.toString() === 'auto',
        row: s.display.includes('flex') && s.flexDirection.startsWith('row'), grid: s.display.includes('grid'),
        gap: [parseFloat(s.columnGap) || 0, parseFloat(s.rowGap) || 0], align: s.justifyContent,
        floating: fixed || s.position === 'absolute', padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(parseFloat)});
    }
    const cx = s.overflowX !== 'visible', cy = s.overflowY !== 'visible';
    const area = [cx ? l : x, cy ? t : y, cx ? a : end, cy ? b : bottom];
    for (const c of e.children) visit(c, id, area, target || press);
  }
  visit(root, -1, [0, 0, w, h], false);
  const page = document.querySelector('#desktop');
  return {w, h, all, pictures, scroll: [page.scrollWidth - page.clientWidth, page.scrollHeight - page.clientHeight]};
}


// Compare visible siblings for spacing. Compare controls again across wrappers,
// for example the last chip in the tools and the main button in the next row.
export function inspect({all, overlaps}) {
  const pairs = [], edges = [], failures = [...overlaps], rows = new Map();
  const visible = all.filter(x => x.seen), parent = x => all[x.parent];
  const name = x => x.name + (x.label ? ' ' + x.label.replace(/\s+/g, ' ') : '') + ' [' + x.id + ']';
  const near = (a, b) => Math.abs(a - b) < .55, round = x => +x.toFixed(2);
  function ancestor(x, pattern) {
    for (let p = x; p; p = parent(p)) if (pattern.test(p.name)) return p;
  }
  const sheet = x => ancestor(x, /^#(?:history|talk|info|setBox|isleSheet|moreBox)$|\.sheet\b/);
  const wallTile = x => x.name === '#bigOpen' || /^button\.tile\b(?!-)/.test(x.name);
  const primary = x => x.primary || /^(#submit|#talkSend|#trainGo|#recipeSave|#pickUse|#drawApply|#setGo|#diagnoseGo|button\.primary)$/.test(x.name);
  const joined = p => /\.switch\b|\.mosaic\b|^#(?:seedLasts|backdropLasts|modeSwitch|waySwitch|takeSecond|diagnoseWay|trainTabs|trainParts)$/.test(p.name);
  const groups = new Map();
  for (const e of visible.filter(x => !x.floating && x.parent >= 0)) {
    if (!groups.has(e.parent)) groups.set(e.parent, []);
    groups.get(e.parent).push(e);
  }
  const middle = e => (e.t + e.b) / 2;
  function record(a, b, axis, gap, kind) {
    const group = parent(a), siblings = a.parent === b.parent;
    const row = siblings && (group?.row || group?.grid);
    const seam = (siblings && joined(group) || wallTile(a) && wallTile(b)) && near(gap, 2);
    const scale = seam || [4, 8, 16, 24, 32].some(n => near(gap, n));
    const line = name(a) + ' → ' + name(b), pair = {kind, line, axis, gap: round(gap), scale};
    if (kind === 'target') {
      if (gap < (primary(a) || primary(b) ? 15.5 : 7.5) && !seam) pair.close = true;
      if (axis === 'x' && row) {
        if (!near(a.height, b.height)) pair.height = [a.height, b.height];
        if (!near(middle(a), middle(b)) && near(a.height, a.b - a.t) && near(b.height, b.b - b.t)) pair.center = true;
      }
    } else {
      // A row with a title at one end and actions at the other has spare
      // width. The space between the two groups is not a gap between buttons.
      const spread = axis === 'x' && (group.align.startsWith('space-') || b.auto || a.autoEnd);
      const across = axis === 'y' && row && groups.get(a.parent).some(x => x !== a && x.t < a.b && x.b > a.b + .5 && x.b <= b.t + .5);
      if (!scale && gap > .5 && gap < 32.5 && (row || axis === 'y') && !spread && !across) pair.off = true;
      if (row && axis === 'x' && !spread && !primary(a) && !primary(b)) { // The button that starts keeps more room than its neighbours do.
        const key = group.id + ':' + Math.round(middle(a));
        if (!rows.has(key)) rows.set(key, []);
        rows.get(key).push(pair);
      }
      for (const key of axis === 'y' ? ['l', 'r'] : ['t', 'b']) {
        const delta = Math.abs(a[key] - b[key]);
        if (delta >= 1 && delta <= 6) edges.push({line, key, delta: round(delta)});
      }
    }
    pairs.push(pair);
  }
  function compare(list, kind) {
    for (const a of list) for (const axis of ['x', 'y']) {
      const [start, end, u, v] = axis === 'x' ? ['l', 'r', 't', 'b'] : ['t', 'b', 'l', 'r'];
      const ahead = list.filter(b => b !== a && b[start] >= a[end] - .5 && b[v] > a[u] + 1 && b[u] < a[v] - 1)
        .sort((x, y) => x[start] - y[start]);
      let open = [[a[u], a[v]]];
      for (const b of ahead) {
        if (!open.some(([i, j]) => Math.min(j, b[v]) - Math.max(i, b[u]) > 1)) continue;
        record(a, b, axis, b[start] - a[end], kind);
        // Do not see through the space above and below a short label.
        if (kind === 'layout' && axis === 'x' && parent(a).row) break;
        open = open.flatMap(([i, j]) => [[i, Math.min(b[u], j)], [Math.max(b[v], i), j]]).filter(([i, j]) => j > i + 1);
        if (!open.length) break;
      }
    }
  }
  for (const group of groups.values()) {
    compare(group, 'layout');
    const row = parent(group[0]);
    if (row.wrap && row.row && group.length > 1 && !near(...row.gap)) {
      failures.push('wrap ' + name(group[0]) + ' → ' + name(group[1]) + ' (' + row.gap.join(' / ') + ' px)');
    }
  }
  const targets = new Map();
  for (const e of visible.filter(x => x.press)) {
    const layer = sheet(e);
    if (!targets.has(layer)) targets.set(layer, []);
    targets.get(layer).push(e);
    if (!primary(e)) continue;
    const bar = ancestor(e, /^#(?:form|talkForm|setBox|\w+Dialog)$/);
    if (!bar) continue;
    for (const [side, gap] of Object.entries({top: e.t - bar.t, bottom: bar.b - e.b, left: e.l - bar.l, right: bar.r - e.r})) {
      if (gap < 15.5) failures.push(name(e) + ' → ' + name(bar) + ' ' + side + ' ' + round(gap) + ' px');
    }
  }
  for (const group of targets.values()) {
    compare(group, 'target');
    // A remove badge can cover its own thumbnail. Never let it spill into another control.
    for (const a of group.filter(e => /^#rm[12]$/.test(e.name))) for (const b of group) {
      if (a.parent === b.parent || Math.min(a.r, b.r) <= Math.max(a.l, b.l) || Math.min(a.b, b.b) <= Math.max(a.t, b.t)) continue;
      failures.push('overlap ' + name(a) + ' → ' + name(b));
    }
  }
  for (const row of rows.values()) if (row.some(p => !near(p.gap, row[0].gap))) row[0].uneven = row.map(p => p.gap);
  for (const pair of pairs) for (const issue of ['off', 'close', 'height', 'uneven', 'center']) {
    if (pair[issue]) failures.push(issue + ' ' + pair.line + ' (' + pair.gap + ' px)');
  }
  return {pairs, edges, failures};
}
