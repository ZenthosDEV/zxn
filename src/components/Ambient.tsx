/** Decorative Home Page backdrop. Only transform and opacity animate, so it stays on the compositor. */
const PULSES = [['v', 2, 0, 15], ['v', 7, -9, 19], ['v', 12, -4, 17], ['v', 16, -13, 21], ['h', 2, -6, 20], ['h', 5, -15, 24], ['h', 8, -2, 22]] as const
const NODES = [[3, 2], [7, 5], [11, 1], [12, 7], [16, 3], [18, 6], [5, 8], [14, 9]] as const
const DUST = Array.from({ length: 22 }, (_, i) => ({ left: (i * 37.7 + 9) % 100, top: (i * 23.3 + 6) % 100, size: 2 + (i % 3), delay: -(i * 2.3), dur: 16 + (i % 6) * 3 }))

export const Ambient = () => (
  <div className="ambient" aria-hidden>
    <div className="glow a" /><div className="glow b" /><div className="grid" />
    {PULSES.map(([axis, line, delay, dur], i) => <i key={i} className={`pulse ${axis}`} style={{ [axis === 'v' ? 'left' : 'top']: `calc(var(--cell) * ${line})`, animationDelay: `${delay}s`, animationDuration: `${dur}s` }} />)}
    {NODES.map(([x, y], i) => <i key={i} className="node" style={{ left: `calc(var(--cell) * ${x})`, top: `calc(var(--cell) * ${y})`, animationDelay: `${-i * 1.1}s` }} />)}
    {DUST.map((d, i) => <i key={i} className="dust" style={{ left: `${d.left}%`, top: `${d.top}%`, width: d.size, height: d.size, animationDelay: `${d.delay}s`, animationDuration: `${d.dur}s` }} />)}
  </div>
)
