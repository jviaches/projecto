import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { api, sys, fmtRelative } from '../api.js';
import { Icon, IconButton, Button, useFeedback } from '../ui.jsx';

// pdf.js is large, so it is only loaded the first time a PDF is opened.
let pdfjsPromise;
function loadPdfjs() {
  pdfjsPromise ??= Promise.all([
    import('pdfjs-dist/build/pdf.mjs'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  });
  return pdfjsPromise;
}

const CSS_UNITS = 96 / 72; // pdf.js scale 1 is 72 dpi; 100% here means the page at its real size on screen
const MIN_SCALE = 0.2 * CSS_UNITS;
const MAX_SCALE = 5 * CSS_UNITS;
const PAD = 16; // space around the pages
const MAX_CANVAS_PIXELS = 16_000_000; // keeps very high zoom from exhausting memory
const clampScale = (s) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
const WHEEL_KEY = 'projecto.pdf.wheel';

/** One page. The canvas is drawn only while the page is near the viewport, so long documents stay light. */
const PageView = memo(function PageView({ doc, n, scale, renderScale, size, root, onSize, pins, selectedId, onSelect, draft, placing, onPlace, registerEl }) {
  const elRef = useRef(null);
  const holderRef = useRef(null);
  const [near, setNear] = useState(n <= 2);

  useEffect(() => {
    registerEl(n, elRef.current);
    return () => registerEl(n, null);
  }, [n, registerEl]);

  useEffect(() => {
    if (!root) return undefined;
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root, rootMargin: '900px 0px' });
    io.observe(elRef.current);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    const holder = holderRef.current;
    if (!near) { holder.replaceChildren(); return undefined; }
    let cancelled = false;
    let task = null;
    let page = null;
    (async () => {
      try {
        page = await doc.getPage(n);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        onSize(n, base.width, base.height);
        let out = window.devicePixelRatio || 1;
        const px = base.width * base.height * (renderScale * out) ** 2;
        if (px > MAX_CANVAS_PIXELS) out *= Math.sqrt(MAX_CANVAS_PIXELS / px);
        const viewport = page.getViewport({ scale: renderScale * out });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        task = page.render({ canvas, viewport });
        await task.promise;
        if (!cancelled) holder.replaceChildren(canvas); // swap only when ready, so zooming does not flash white
      } catch (e) {
        if (e?.name !== 'RenderingCancelledException' && !cancelled) console.error(`PDF page ${n}`, e);
      }
    })();
    return () => { cancelled = true; task?.cancel(); };
  }, [doc, n, near, renderScale, onSize]);

  const w = size[0] * scale;
  const h = size[1] * scale;
  return (
    <div ref={elRef} className="pdf-page" data-page={n} style={{ width: w, height: h }}>
      <div ref={holderRef} className="pdf-canvas" />
      <span className="pdf-page-no">{n}</span>
      {pins.map((p) => (
        <button key={p.id} type="button" data-pin={p.id}
          className={`pdf-pin ${p.resolved ? 'resolved' : ''} ${p.id === selectedId ? 'selected' : ''}`}
          style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
          title={p.body} onClick={(e) => { e.stopPropagation(); onSelect(p.id); }}>
          <span>{p.no}</span>
        </button>
      ))}
      {draft && <span className="pdf-pin draft" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}><span>+</span></span>}
      {placing && <div className="pdf-hit" onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onPlace({ page: n, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
      }} />}
    </div>
  );
});

export default function PdfViewer({ version, fileName, onClose, onChanged }) {
  const { error } = useFeedback();
  const [mode, setMode] = useState('70'); // '70' = 70% of the window, 'full' = whole screen
  const [doc, setDoc] = useState(null);
  const [failed, setFailed] = useState(null);
  const [sizes, setSizes] = useState({});
  const [scale, setScale] = useState(CSS_UNITS);
  const [renderScale, setRenderScale] = useState(CSS_UNITS);
  const [fit, setFit] = useState(true); // follows the width of the window until the user zooms by hand
  const [wheel, setWheel] = useState(() => localStorage.getItem(WHEEL_KEY) === 'scroll' ? 'scroll' : 'zoom');
  const [root, setRoot] = useState(null);
  const [current, setCurrent] = useState(1);
  const [pageText, setPageText] = useState('1');
  const [comments, setComments] = useState([]);
  const [panel, setPanel] = useState(false);
  const [tool, setTool] = useState('view'); // 'view' | 'comment'
  const [draft, setDraft] = useState(null);
  const [selectedId, setSelectedId] = useState(null);

  const scaleRef = useRef(scale);
  const wheelRef = useRef(wheel);
  const sizesRef = useRef(sizes);
  const pageEls = useRef([]);
  const fullscreenWas = useRef(null);
  scaleRef.current = scale;
  wheelRef.current = wheel;
  sizesRef.current = sizes;

  const numPages = doc?.numPages || 0;
  const firstSize = sizes[1] || [612, 792];
  const registerEl = useCallback((n, el) => { pageEls.current[n] = el; }, []);
  const onSize = useCallback((n, w, h) => setSizes((s) => (s[n]?.[0] === w && s[n]?.[1] === h ? s : { ...s, [n]: [w, h] })), []);

  // ---- load the document and its comments
  useEffect(() => {
    let dead = false;
    let loaded = null;
    (async () => {
      try {
        const lib = await loadPdfjs();
        const task = lib.getDocument({
          url: `projecto://version/${version.id}`,
          cMapUrl: 'projecto://pdfjs/cmaps/', cMapPacked: true,
          standardFontDataUrl: 'projecto://pdfjs/standard_fonts/',
          wasmUrl: 'projecto://pdfjs/wasm/', iccUrl: 'projecto://pdfjs/iccs/',
          isEvalSupported: false, verbosity: 0, // errors only: a damaged PDF is reported in the viewer, not as console noise
        });
        loaded = task;
        const d = await task.promise;
        if (!dead) setDoc(d);
      } catch (e) { if (!dead) setFailed(String(e?.message || e)); }
    })();
    api('listPdfComments', version.id).then((c) => { if (!dead) setComments(c); }).catch(error);
    return () => { dead = true; loaded?.destroy(); };
  }, [version.id, error]);

  // ---- full screen: the viewer covers the whole window and the window itself goes full screen
  useEffect(() => {
    if (mode !== 'full') return undefined;
    sys.setFullScreen(true).then((r) => { if (fullscreenWas.current === null) fullscreenWas.current = r.was; }).catch(() => {});
    return () => { if (fullscreenWas.current === false) sys.setFullScreen(false).catch(() => {}); fullscreenWas.current = null; };
  }, [mode]);

  // ---- zoom
  useEffect(() => {
    const t = setTimeout(() => setRenderScale(scale), 180);
    return () => clearTimeout(t);
  }, [scale]);

  const fitScale = useCallback(() => {
    if (!root) return CSS_UNITS;
    const pageWidth = sizesRef.current[1]?.[0] || 612;
    return clampScale(Math.min((root.clientWidth - PAD * 2) / pageWidth, 2 * CSS_UNITS));
  }, [root]);

  // Keeps the same spot of the document under the pointer while the scale changes.
  const zoomTo = useCallback((next, clientX, clientY, keepFit = false) => {
    if (!root) return;
    next = clampScale(next);
    if (Math.abs(next - scaleRef.current) < 0.0005) return;
    const rect = root.getBoundingClientRect();
    const mx = (clientX ?? rect.left + rect.width / 2) - rect.left;
    const my = (clientY ?? rect.top + rect.height / 2) - rect.top;
    // the page under the pointer (or the nearest one) and where in it the pointer is
    const els = pageEls.current;
    const y = root.scrollTop + my;
    let n = 1;
    for (let i = 1; i < els.length; i++) { if (els[i] && els[i].offsetTop <= y) n = i; else if (els[i]) break; }
    const el = els[n];
    const fy = el ? (y - el.offsetTop) / el.offsetHeight : 0;
    const fx = el ? (root.scrollLeft + mx - el.offsetLeft) / el.offsetWidth : 0;
    if (!keepFit) setFit(false);
    flushSync(() => setScale(next));
    if (el) {
      root.scrollTop = el.offsetTop + fy * el.offsetHeight - my;
      root.scrollLeft = el.offsetLeft + fx * el.offsetWidth - mx;
    }
  }, [root]);

  const zoomBy = (f) => zoomTo(scaleRef.current * f);
  const fitWidth = useCallback(() => { setFit(true); setScale(fitScale()); }, [fitScale]);

  // follow the width of the window while "fit" is on
  useEffect(() => {
    if (!root || !doc || !sizes[1]) return undefined;
    if (fit) setScale(fitScale());
    const ro = new ResizeObserver(() => { if (fit) setScale(fitScale()); });
    ro.observe(root);
    return () => ro.disconnect();
  }, [root, doc, fit, fitScale, sizes[1]?.[0]]); // eslint-disable-line react-hooks/exhaustive-deps

  // mouse wheel: zoom (default) or scroll; Ctrl + wheel always zooms and Shift + wheel always scrolls
  useEffect(() => {
    if (!root) return undefined;
    const onWheel = (e) => {
      const zoomMode = (wheelRef.current === 'zoom' && !e.shiftKey) || e.ctrlKey;
      if (!zoomMode) return;
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 120 : e.deltaY;
      zoomTo(scaleRef.current * Math.exp(-dy * 0.0016), e.clientX, e.clientY);
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  }, [root, zoomTo]);

  // drag to pan (when not placing a comment)
  useEffect(() => {
    if (!root) return undefined;
    let drag = null;
    const down = (e) => {
      if (e.button !== 0 || e.target.closest('.pdf-pin, .pdf-hit')) return;
      drag = { x: e.clientX, y: e.clientY, sl: root.scrollLeft, st: root.scrollTop };
      root.classList.add('panning');
    };
    const move = (e) => {
      if (!drag) return;
      root.scrollLeft = drag.sl - (e.clientX - drag.x);
      root.scrollTop = drag.st - (e.clientY - drag.y);
    };
    const up = () => { drag = null; root.classList.remove('panning'); };
    root.addEventListener('mousedown', down);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => { root.removeEventListener('mousedown', down); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
  }, [root]);

  // ---- which page is in view
  useEffect(() => {
    if (!root) return undefined;
    let raf = 0;
    const update = () => {
      raf = 0;
      const mid = root.scrollTop + root.clientHeight * 0.35;
      const els = pageEls.current;
      let n = 1;
      for (let i = 1; i < els.length; i++) { if (els[i] && els[i].offsetTop <= mid) n = i; else if (els[i]) break; }
      setCurrent(n);
      setPageText(String(n));
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    root.addEventListener('scroll', onScroll, { passive: true });
    return () => { root.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, [root, doc]);

  const goTo = useCallback((n) => {
    const el = pageEls.current[Math.min(Math.max(1, n), numPages)];
    if (el && root) root.scrollTo({ top: el.offsetTop - PAD / 2 });
  }, [root, numPages]);

  // ---- comments
  const numbered = useMemo(() => comments.map((c, i) => ({ ...c, no: i + 1 })), [comments]);
  const pinsByPage = useMemo(() => {
    const m = {};
    for (const c of numbered) (m[c.page] ??= []).push(c);
    return m;
  }, [numbered]);
  const sortComments = (list) => [...list].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x || a.id - b.id);
  const open = comments.filter((c) => !c.resolved).length;

  const select = useCallback((id) => {
    setSelectedId(id);
    setPanel(true);
    requestAnimationFrame(() => {
      root?.querySelector(`[data-pin="${id}"]`)?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
      document.querySelector(`[data-comment="${id}"]`)?.scrollIntoView({ block: 'nearest' });
    });
  }, [root]);

  const place = useCallback((at) => { setDraft(at); setSelectedId(null); setPanel(true); }, []);
  const saveDraft = async (body) => {
    try {
      const c = await api('addPdfComment', version.id, { ...draft, body });
      setComments((list) => sortComments([...list, c]));
      setDraft(null); setTool('view'); setSelectedId(c.id);
      onChanged?.();
    } catch (e) { error(e); }
  };
  const editComment = async (id, patch) => {
    try {
      const c = await api('updatePdfComment', id, patch);
      setComments((list) => list.map((x) => (x.id === id ? c : x)));
      onChanged?.();
    } catch (e) { error(e); }
  };
  const removeComment = async (c) => {
    try {
      await api('deletePdfComment', c.id);
      setComments((list) => list.filter((x) => x.id !== c.id));
      if (selectedId === c.id) setSelectedId(null);
      onChanged?.();
    } catch (e) { error(e); }
  };

  // ---- keyboard (captured, so a drawer or dialog underneath does not also close on Escape)
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        if (draft) setDraft(null);
        else if (tool === 'comment') setTool('view');
        else if (mode === 'full') setMode('70');
        else onClose();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.2); }
      else if (e.key === '-') { e.preventDefault(); zoomBy(1 / 1.2); }
      else if (e.key === '0') { e.preventDefault(); fitWidth(); }
      else if (e.key === 'PageDown' || e.key === 'ArrowRight') { e.preventDefault(); goTo(current + 1); }
      else if (e.key === 'PageUp' || e.key === 'ArrowLeft') { e.preventDefault(); goTo(current - 1); }
      else if (e.key === 'Home') { e.preventDefault(); goTo(1); }
      else if (e.key === 'End') { e.preventDefault(); goTo(numPages); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }); // re-bound each render so it always sees the latest state

  const pct = Math.round((scale / CSS_UNITS) * 100);
  const setWheelMode = (m) => { setWheel(m); localStorage.setItem(WHEEL_KEY, m); };

  return createPortal(
    <div className={`overlay pdf-overlay ${mode === 'full' ? 'full' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget && mode !== 'full') onClose(); }}>
      <div className={`pdf-viewer ${mode === 'full' ? 'full' : ''}`} role="dialog" aria-label={`PDF viewer: ${fileName}`}>
        <header className="pdf-bar">
          <div className="pdf-group pdf-title" title={fileName}>
            <Icon name="file" size={16} />
            <strong>{fileName}</strong>
            <span className="muted small">v{version.version_no}</span>
          </div>

          <div className="pdf-group pages" aria-label="Pages">
            <IconButton icon="chevronLeft" title="Previous page" onClick={() => goTo(current - 1)} disabled={current <= 1} />
            <input className="pdf-page-input" value={pageText} aria-label="Page number" inputMode="numeric"
              onChange={(e) => setPageText(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => { if (e.key === 'Enter') goTo(Number(pageText) || 1); }}
              onBlur={() => setPageText(String(current))} />
            <span className="muted small">/ {numPages || '…'}</span>
            <IconButton icon="chevronRight" title="Next page" onClick={() => goTo(current + 1)} disabled={current >= numPages} />
          </div>

          <div className="pdf-group zoom" aria-label="Zoom">
            <IconButton icon="minus" title="Zoom out (−)" onClick={() => zoomBy(1 / 1.2)} />
            <span className="pdf-zoom" title="Current zoom">{pct}%</span>
            <IconButton icon="plus" title="Zoom in (+)" onClick={() => zoomBy(1.2)} />
            <Button size="sm" onClick={fitWidth} title="Fit the page width to the window (0)">Fit width</Button>
            <Button size="sm" onClick={() => setWheelMode(wheel === 'zoom' ? 'scroll' : 'zoom')}
              title="What the mouse wheel does. Click to switch. Ctrl + wheel always zooms; Shift + wheel always scrolls.">
              Wheel: {wheel === 'zoom' ? 'zoom' : 'scroll'}
            </Button>
          </div>

          <div className="pdf-group tools">
            <Button size="sm" variant={tool === 'comment' ? 'primary' : 'default'} icon="comment"
              title="Click, then click a spot on a page to add a comment there" onClick={() => { setTool((t) => (t === 'comment' ? 'view' : 'comment')); setDraft(null); }}>
              Comment
            </Button>
            <Button size="sm" icon="panel" className={panel ? 'on' : ''} title="Show or hide the comments" onClick={() => setPanel((p) => !p)}>
              {comments.length ? `${comments.length}` : '0'}
            </Button>
          </div>

          <div className="pdf-group win">
            <div className="seg sm" aria-label="Viewer size">
              <button type="button" className={mode === '70' ? 'active' : ''} onClick={() => setMode('70')}>70%</button>
              <button type="button" className={mode === 'full' ? 'active' : ''} onClick={() => setMode('full')}>Full screen</button>
            </div>
            <IconButton icon="external" title="Open in the default PDF app" onClick={() => sys.openVersion(version.id).catch(error)} />
            <IconButton icon="x" title="Close (Esc)" onClick={onClose} />
          </div>
          <span className="pdf-break" />
        </header>

        <div className="pdf-body">
          <div ref={setRoot} className={`pdf-scroll ${tool === 'comment' ? 'placing' : ''}`} tabIndex={-1}>
            {failed && <div className="pdf-msg"><Icon name="alert" size={22} /><strong>This PDF could not be shown.</strong><span className="muted">{failed}</span>
              <Button icon="external" onClick={() => sys.openVersion(version.id).catch(error)}>Open in the default app</Button></div>}
            {!doc && !failed && <div className="pdf-msg muted">Opening…</div>}
            {doc && (
              <div className="pdf-pages">
                {Array.from({ length: numPages }, (_, i) => i + 1).map((n) => (
                  <PageView key={n} doc={doc} n={n} scale={scale} renderScale={renderScale} size={sizes[n] || firstSize} root={root}
                    onSize={onSize} pins={pinsByPage[n] || []} selectedId={selectedId} onSelect={select}
                    draft={draft?.page === n ? draft : null} placing={tool === 'comment'} onPlace={place} registerEl={registerEl} />
                ))}
              </div>
            )}
            {tool === 'comment' && !draft && <div className="pdf-hint">Click on the page where the comment belongs. Esc cancels.</div>}
          </div>

          {panel && (
            <aside className="pdf-panel" aria-label="Comments">
              <div className="pdf-panel-head">
                <h3>Comments</h3>
                <span className="muted small">{open} open{comments.length - open ? ` · ${comments.length - open} resolved` : ''}</span>
              </div>
              <div className="pdf-panel-list">
                {draft && <DraftBox page={draft.page} onSave={saveDraft} onCancel={() => { setDraft(null); }} />}
                {numbered.length === 0 && !draft && (
                  <div className="pdf-panel-empty">
                    <Icon name="comment" size={22} />
                    <p>No comments on this version yet.</p>
                    <Button size="sm" icon="plus" onClick={() => setTool('comment')}>Add a comment</Button>
                    <p className="muted small">Comments stay in Projecto. The PDF file itself is never changed.</p>
                  </div>
                )}
                {numbered.map((c) => (
                  <CommentCard key={c.id} c={c} selected={c.id === selectedId} onSelect={() => select(c.id)}
                    onEdit={(patch) => editComment(c.id, patch)} onDelete={() => removeComment(c)} />
                ))}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function DraftBox({ page, onSave, onCancel }) {
  const [text, setText] = useState('');
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="pdf-comment draft">
      <div className="pdf-comment-meta"><strong>New comment</strong><span className="muted small">page {page}</span></div>
      <textarea ref={ref} rows={3} value={text} placeholder="Write your comment" onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && text.trim()) onSave(text); }} />
      <div className="row end gap-sm">
        <Button size="sm" onClick={onCancel}>Cancel</Button>
        <Button size="sm" variant="primary" disabled={!text.trim()} onClick={() => onSave(text)}>Add comment</Button>
      </div>
    </div>
  );
}

function CommentCard({ c, selected, onSelect, onEdit, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState(c.body);
  return (
    <div data-comment={c.id} className={`pdf-comment ${selected ? 'selected' : ''} ${c.resolved ? 'resolved' : ''}`} onClick={onSelect}>
      <div className="pdf-comment-meta">
        <span className={`pdf-pin static ${c.resolved ? 'resolved' : ''}`}><span>{c.no}</span></span>
        <span className="muted small">page {c.page} · {fmtRelative(c.created_at)}{c.updated_at !== c.created_at ? ' · edited' : ''}</span>
        <span className="grow" />
        <span className="pdf-comment-actions" onClick={(e) => e.stopPropagation()}>
          <IconButton icon="check" title={c.resolved ? 'Reopen' : 'Mark as resolved'} onClick={() => onEdit({ resolved: !c.resolved })} />
          <IconButton icon="edit" title="Edit" onClick={() => { setText(c.body); setEditing(true); }} />
          <IconButton icon="trash" title="Delete" onClick={() => setAsking(true)} />
        </span>
      </div>
      {editing ? (
        <div onClick={(e) => e.stopPropagation()}>
          <textarea autoFocus rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row end gap-sm">
            <Button size="sm" onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="sm" variant="primary" disabled={!text.trim()} onClick={() => { onEdit({ body: text }); setEditing(false); }}>Save</Button>
          </div>
        </div>
      ) : <p className="pdf-comment-body">{c.body}</p>}
      {asking && (
        <div className="pdf-ask" onClick={(e) => e.stopPropagation()}>
          <span>Delete this comment?</span>
          <Button size="sm" onClick={() => setAsking(false)}>Keep</Button>
          <Button size="sm" variant="danger" onClick={onDelete}>Delete</Button>
        </div>
      )}
    </div>
  );
}
