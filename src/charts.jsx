import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { fmtMinutes } from './api.js';
import { Icon } from './ui.jsx';

// Small, dependency-free charts (SVG and HTML). Colours follow the entity, not its rank: a project keeps its own
// colour everywhere, "other" is always grey, and one-series charts use the accent. Every chart has a hover readout,
// reachable by keyboard, and a table view (ChartCard) so no number lives only in a tooltip.

export const ACCENT = '#0f766e';
export const OTHER = '#b8b4aa';
const INK = '#7a766e'; // axis text
const GRID = '#ebe8e2';
const SURFACE = '#ffffff';
export const HEAT = ['#f0eee9', '#c5e5e0', '#7fc7be', '#34a094', '#0f766e']; // one hue, light to dark

export const colorOf = (x) => x?.color || ACCENT;

/** Width of an element, kept up to date. */
export function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return undefined;
    setW(ref.current.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** One tooltip per chart. `show(point, content)` takes a pointer event or an element (keyboard focus). */
function useTip() {
  const ref = useRef(null);
  const [tip, setTip] = useState(null);
  const show = (src, content) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    let x; let y;
    if (src.clientX !== undefined) { x = src.clientX - box.left; y = src.clientY - box.top; } else {
      const r = src.getBoundingClientRect();
      x = r.left + r.width / 2 - box.left; y = r.top - box.top;
    }
    setTip({ x, y, align: x < 90 ? 'start' : x > box.width - 90 ? 'end' : 'mid', ...content });
  };
  const hide = () => setTip(null);
  const node = tip && (
    <div className={`chart-tip ${tip.align}`} style={{ left: tip.x, top: tip.y }} role="status">
      {tip.title && <div className="chart-tip-title">{tip.title}</div>}
      {tip.rows.map((r, i) => (
        <div key={i} className="chart-tip-row">
          {r.color && <i style={{ background: r.color }} />}
          <strong>{r.value}</strong>
          {r.label && <span>{r.label}</span>}
        </div>
      ))}
    </div>
  );
  return { ref, show, hide, node };
}

/** A chart's frame: title, subtitle, and a switch to the same numbers as a table. */
export function ChartCard({ title, sub, table, right, legend, children, className = '' }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={`card chart-card ${className}`}>
      <header className="chart-head">
        <div>
          <h3>{title}</h3>
          {sub && <p className="muted small">{sub}</p>}
        </div>
        <div className="chart-head-right">
          {right}
          {table && (
            <button type="button" className={`chart-toggle ${asTable ? 'on' : ''}`} onClick={() => setAsTable((v) => !v)}
              title={asTable ? 'Show the chart' : 'Show the numbers as a table'} aria-pressed={asTable}>
              <Icon name={asTable ? 'chart' : 'grid'} size={14} />{asTable ? 'Chart' : 'Table'}
            </button>
          )}
        </div>
      </header>
      {legend && !asTable && <div className="chart-legend-row">{legend}</div>}
      {asTable && table ? (
        <div className="chart-table-wrap">
          <table className="table chart-table">
            <thead><tr>{table.head.map((h, i) => <th key={h} className={i ? 'right' : ''}>{h}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? 'right num' : ''}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : children}
    </section>
  );
}

export function Legend({ items }) {
  return (
    <ul className="chart-legend">
      {items.map((x) => <li key={x.label}><i style={{ background: x.color }} />{x.label}</li>)}
    </ul>
  );
}

// ---- axis helpers
const STEPS = [0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000]; // hours
function niceAxis(maxMinutes, wanted = 4) {
  const hours = Math.max(maxMinutes / 60, 0.5);
  const step = STEPS.find((s) => hours / s <= wanted) || STEPS[STEPS.length - 1];
  const top = Math.ceil(hours / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v * 60);
  return { top: top * 60, ticks };
}
const hourLabel = (m) => `${Math.round((m / 60) * 100) / 100}h`;

/**
 * Columns, optionally stacked. columns: [{ key, label, tick, segments: [{ key, label, value, color }] }], values in minutes.
 * Marks are at most 24px wide, rounded at the top only, with a 2px gap between stacked segments.
 */
export function Columns({ columns, height = 190, ariaLabel }) {
  const [wrap, width] = useWidth();
  const tip = useTip();
  const [hot, setHot] = useState(null);
  const M = { l: 38, r: 6, t: 10, b: 24 };
  const iw = Math.max(40, width - M.l - M.r);
  const ih = height - M.t - M.b;
  const totals = columns.map((c) => c.segments.reduce((n, s) => n + s.value, 0));
  const axis = useMemo(() => niceAxis(Math.max(0, ...totals)), [totals.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const slot = iw / Math.max(1, columns.length);
  const bw = Math.min(24, slot * 0.62);
  const y = (v) => M.t + ih - (v / axis.top) * ih;
  const every = Math.max(1, Math.ceil(46 / slot));

  const content = (c, i) => ({
    title: c.label,
    rows: [
      ...c.segments.filter((s) => s.value > 0).map((s) => ({ color: s.color, value: fmtMinutes(s.value), label: s.label })),
      ...(c.segments.filter((s) => s.value > 0).length > 1 ? [{ value: fmtMinutes(totals[i]), label: 'total' }] : []),
    ].concat(totals[i] === 0 ? [{ value: 'No time logged' }] : []),
  });

  return (
    <div className="chart-wrap" ref={(el) => { wrap.current = el; tip.ref.current = el; }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} onPointerLeave={() => { tip.hide(); setHot(null); }}>
          {axis.ticks.map((t) => (
            <g key={t}>
              <line x1={M.l} x2={width - M.r} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth="1" />
              <text x={M.l - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize="11" fill={INK}>{hourLabel(t)}</text>
            </g>
          ))}
          {columns.map((c, i) => {
            const cx = M.l + slot * i + slot / 2;
            let base = 0;
            const live = c.segments.filter((s) => s.value > 0);
            return (
              <g key={c.key}>
                {hot === i && <rect x={cx - slot / 2 + 1} y={M.t} width={slot - 2} height={ih} rx="6" fill="#f6f4ef" />}
                {live.map((s, k) => {
                  const y0 = y(base);
                  base += s.value;
                  const y1 = y(base);
                  const gap = k > 0 ? 2 : 0;
                  const h = Math.max(1.5, y0 - y1 - gap);
                  const top = k === live.length - 1;
                  const x0 = cx - bw / 2;
                  const r = top ? Math.min(4, h / 2, bw / 2) : 0;
                  const d = `M${x0},${y0 - gap} V${y0 - gap - h + r} Q${x0},${y0 - gap - h} ${x0 + r},${y0 - gap - h} H${x0 + bw - r} Q${x0 + bw},${y0 - gap - h} ${x0 + bw},${y0 - gap - h + r} V${y0 - gap} Z`;
                  return <path key={s.key} d={d} fill={s.color} />;
                })}
                {i % every === 0 && <text x={cx} y={height - 6} textAnchor="middle" fontSize="11" fill={INK}>{c.tick ?? c.label}</text>}
                <rect x={cx - slot / 2} y={M.t} width={slot} height={ih + M.b} fill="transparent" tabIndex={0}
                  aria-label={`${c.label}: ${fmtMinutes(totals[i])}`}
                  onPointerMove={(e) => { setHot(i); tip.show(e, content(c, i)); }}
                  onFocus={(e) => { setHot(i); tip.show(e.currentTarget, content(c, i)); }}
                  onBlur={() => { setHot(null); tip.hide(); }} />
              </g>
            );
          })}
          <line x1={M.l} x2={width - M.r} y1={y(0)} y2={y(0)} stroke="#d4d0c8" strokeWidth="1" />
        </svg>
      )}
      {tip.node}
    </div>
  );
}

/**
 * Ranked horizontal bars: a name, a thin bar on a shared scale, and the figure. rows: [{ key, label, value, color, extra, lead }].
 */
export function HBars({ rows, total, format = fmtMinutes, onOpen }) {
  const tip = useTip();
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="hbars" ref={tip.ref}>
      {rows.map((r) => {
        const content = { title: r.label, rows: [{ color: r.color, value: format(r.value), label: total ? `${Math.round((r.value / total) * 100)}% of the total` : undefined }, ...(r.extra ? [{ value: r.extra }] : [])] };
        const Tag = onOpen && r.onOpen !== false ? 'button' : 'div';
        return (
          <Tag key={r.key} type={Tag === 'button' ? 'button' : undefined} className="hbar-row" onClick={Tag === 'button' ? () => onOpen(r) : undefined}
            onPointerMove={(e) => tip.show(e, content)} onPointerLeave={tip.hide} onFocus={(e) => tip.show(e.currentTarget, content)} onBlur={tip.hide}>
            <span className="hbar-name">{r.lead}<span>{r.label}</span></span>
            <span className="hbar-track"><span style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%`, background: r.color }} /></span>
            <span className="hbar-value num">{format(r.value)}{total ? <em>{Math.round((r.value / total) * 100)}%</em> : null}</span>
          </Tag>
        );
      })}
      {tip.node}
    </div>
  );
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parse = (iso) => new Date(`${iso}T12:00:00`);
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Activity calendar: one cell per day, weeks as columns (Monday on top), darker means more time. */
export function Calendar({ days, from, weeks = 26, today }) {
  const [wrap, width] = useWidth();
  const tip = useTip();
  const gap = 3;
  const left = 30;
  const cell = Math.max(8, Math.min(17, Math.floor((width - left) / weeks) - gap));
  const max = Math.max(0, ...Object.values(days));
  const level = (m) => (m <= 0 ? 0 : Math.min(4, Math.ceil((m / max) * 4)));
  const start = parse(from);
  const cols = Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d) => {
    const dt = new Date(start); dt.setDate(start.getDate() + w * 7 + d);
    return iso(dt);
  }));
  const height = 16 + 7 * (cell + gap);
  const monthLabels = cols.map((c, w) => {
    const m = parse(c[0]).getMonth();
    const prev = w > 0 ? parse(cols[w - 1][0]).getMonth() : -1;
    return m !== prev && (w === 0 || parse(c[0]).getDate() <= 7) ? { w, text: MONTHS[m] } : null;
  }).filter(Boolean);

  return (
    <div className="chart-wrap" ref={(el) => { wrap.current = el; tip.ref.current = el; }}>
      {width > 0 && (
        <svg width={left + weeks * (cell + gap)} height={height} role="img" aria-label="Time logged on each of the last 26 weeks, one square per day" onPointerLeave={tip.hide}>
          {monthLabels.map((m) => <text key={m.w} x={left + m.w * (cell + gap)} y={10} fontSize="11" fill={INK}>{m.text}</text>)}
          {[0, 2, 4].map((d) => <text key={d} x={0} y={16 + d * (cell + gap) + cell / 2} dominantBaseline="middle" fontSize="11" fill={INK}>{DAY_NAMES[d]}</text>)}
          {cols.map((c, w) => c.map((date, d) => {
            if (date > today) return null;
            const m = days[date] || 0;
            const d0 = parse(date);
            const content = { title: `${DAY_NAMES[d]}, ${MONTHS[d0.getMonth()]} ${d0.getDate()}`, rows: [{ value: m ? fmtMinutes(m) : 'Nothing logged' }] };
            return (
              <rect key={date} x={left + w * (cell + gap)} y={16 + d * (cell + gap)} width={cell} height={cell} rx="3" fill={HEAT[level(m)]}
                tabIndex={m ? 0 : -1} aria-label={`${date}: ${m ? fmtMinutes(m) : 'nothing logged'}`}
                onPointerMove={(e) => tip.show(e, content)} onFocus={(e) => tip.show(e.currentTarget, content)} onBlur={tip.hide} />
            );
          }))}
        </svg>
      )}
      <div className="cal-legend muted small">
        Less {HEAT.map((c) => <i key={c} style={{ background: c }} />)} More
      </div>
      {tip.node}
    </div>
  );
}

/** One whole split in two or three parts, drawn as a single thin bar; the legend carries the figures. */
export function SplitBar({ parts }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  if (!total) return null;
  return (
    <div>
      <div className="split-bar" role="img" aria-label={parts.map((p) => `${p.label} ${fmtMinutes(p.value)}`).join(', ')}>
        {parts.filter((p) => p.value > 0).map((p) => <span key={p.label} style={{ flex: p.value, background: p.color }} title={`${p.label}: ${fmtMinutes(p.value)}`} />)}
      </div>
      <ul className="split-legend">
        {parts.map((p) => (
          <li key={p.label}><i style={{ background: p.color }} /><span>{p.label}</span><strong className="num">{fmtMinutes(p.value)}</strong><em>{Math.round((p.value / total) * 100)}%</em></li>
        ))}
      </ul>
    </div>
  );
}

/** "+3h 20m (12%) vs last month". Neutral colours: more time is not good or bad in itself. */
export function Delta({ now, before, label }) {
  if (before === null || before === undefined) return null;
  const diff = now - before;
  if (before === 0 && now === 0) return <span className="delta muted">No time in the period before</span>;
  const pct = before ? Math.round((Math.abs(diff) / before) * 100) : null;
  return (
    <span className="delta">
      <Icon name={diff >= 0 ? 'trendUp' : 'trendDown'} size={14} />
      <strong>{diff >= 0 ? '+' : '−'}{fmtMinutes(Math.abs(diff))}</strong>
      {pct !== null && <span>({pct}%)</span>}
      <span className="muted">vs {label}</span>
    </span>
  );
}

export { DAY_NAMES, MONTHS };
