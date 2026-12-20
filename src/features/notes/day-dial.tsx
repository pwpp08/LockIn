import { useEffect, useRef, type ComponentRef, type ReactNode, type Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, useExclusiveGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { Colors } from '@/constants/theme';

/**
 * The whole day on one 24-hour dial: noon at the top, midnight at the bottom, the
 * evening on the right. Each planned task and timed event is an arc of the ring, so
 * the day reads at a glance, gaps included. Overlapping ones share the ring in
 * lanes (outer to inner).
 */

export const DIAL_STEP = 15;
/** Fraction of the outer radius where the ring starts. */
const INNER = 0.6;

export type DialArc = {
  id: string;
  start: number;
  end: number;
  color: string;
  /** Muted events and ticked tasks: drawn faint. */
  dim?: boolean;
  /** A task with only a rough start: outlined, not filled. */
  rough?: boolean;
  lane?: number;
  lanes?: number;
};

export type DialGeometry = { size: number; cx: number; cy: number; r0: number; r1: number; pad: number };

export function dialGeometry(size: number): DialGeometry {
  const pad = Math.max(16, Math.round(size * 0.075));
  const r1 = size / 2 - pad;
  return { size, cx: size / 2, cy: size / 2, r0: r1 * INNER, r1, pad };
}

/** Radians from 12 o'clock, clockwise, for a minute of the day (12:00 is the top). */
function angleOf(minute: number): number {
  return (minute / 1440) * Math.PI * 2 - Math.PI;
}

function point(cx: number, cy: number, r: number, angle: number): [number, number] {
  return [cx + r * Math.sin(angle), cy - r * Math.cos(angle)];
}

/** The minute of the day at a spot on the dial, and how far it is from the centre. */
export function minuteAt(g: Pick<DialGeometry, 'cx' | 'cy'>, x: number, y: number): { minute: number; radius: number } {
  const angle = Math.atan2(x - g.cx, -(y - g.cy));
  const minute = (((angle + Math.PI) / (Math.PI * 2)) * 1440 + 1440) % 1440;
  return { minute, radius: Math.hypot(x - g.cx, y - g.cy) };
}

export const snapMinute = (minute: number) => (Math.round(minute / DIAL_STEP) * DIAL_STEP) % 1440;

/**
 * A ring segment from `start` to `end` minutes, between radii r0 and r1, with its
 * four corners rounded by `corner` (shrunk to fit thin or short segments).
 */
function arcPath(cx: number, cy: number, r0: number, r1: number, start: number, end: number, corner = 0): string {
  const span = Math.min(1439.5, Math.max(1, end - start));
  const a0 = angleOf(start);
  const a1 = angleOf(start + span);
  const f = (n: number) => n.toFixed(2);
  const c = Math.max(0, Math.min(corner, (r1 - r0) / 2 - 0.5, ((a1 - a0) * r0) / 2 - 0.5));
  if (c < 0.5) {
    const large = span > 720 ? 1 : 0;
    const [x0, y0] = point(cx, cy, r1, a0);
    const [x1, y1] = point(cx, cy, r1, a1);
    const [x2, y2] = point(cx, cy, r0, a1);
    const [x3, y3] = point(cx, cy, r0, a0);
    return `M${f(x0)} ${f(y0)} A${f(r1)} ${f(r1)} 0 ${large} 1 ${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)} A${f(r0)} ${f(r0)} 0 ${large} 0 ${f(x3)} ${f(y3)} Z`;
  }
  const o0 = a0 + c / r1;
  const o1 = a1 - c / r1;
  const i0 = a0 + c / r0;
  const i1 = a1 - c / r0;
  const largeOuter = o1 - o0 > Math.PI ? 1 : 0;
  const largeInner = i1 - i0 > Math.PI ? 1 : 0;
  const p = (r: number, a: number) => point(cx, cy, r, a).map(f).join(' ');
  return [
    `M${p(r1, o0)}`,
    `A${f(r1)} ${f(r1)} 0 ${largeOuter} 1 ${p(r1, o1)}`,
    `A${f(c)} ${f(c)} 0 0 1 ${p(r1 - c, a1)}`,
    `L${p(r0 + c, a1)}`,
    `A${f(c)} ${f(c)} 0 0 1 ${p(r0, i1)}`,
    `A${f(r0)} ${f(r0)} 0 ${largeInner} 0 ${p(r0, i0)}`,
    `A${f(c)} ${f(c)} 0 0 1 ${p(r0 + c, a0)}`,
    `L${p(r1 - c, a0)}`,
    `A${f(c)} ${f(c)} 0 0 1 ${p(r1, o0)}`,
    'Z',
  ].join(' ');
}

/** The radii of an arc's lane: lane 0 is the outer edge of the ring. */
function laneRadii(g: DialGeometry, lane = 0, lanes = 1): [number, number] {
  const width = (g.r1 - g.r0) / Math.max(1, lanes);
  const outer = g.r1 - lane * width;
  return [outer - width, outer];
}

/** The ring itself: hour segments, arcs, the new event, and today's hand. Drawing only. */
function DialArt({
  g,
  arcs,
  ghost,
  now,
  segments = true,
  highlight,
}: {
  g: DialGeometry;
  arcs: DialArc[];
  ghost?: { start: number; end: number; color?: string } | null;
  now?: number | null;
  segments?: boolean;
  highlight?: string | null;
}) {
  const { cx, cy, r0, r1, size } = g;
  const mid = (r0 + r1) / 2;
  const gap = Math.max(1, size / 260);
  /** How round the arcs' corners are: a little, in proportion to the dial. */
  const corner = Math.max(3, size / 42);
  return (
    <Svg width={size} height={size}>
      <Circle cx={cx} cy={cy} r={mid} stroke={Colors.surfaceHigh} strokeWidth={r1 - r0} fill="none" />
      {/* The part of today that has passed sits a shade darker. */}
      {typeof now === 'number' && now > 0 && <Path d={arcPath(cx, cy, r0, r1, 0, now)} fill="rgba(0, 0, 0, 0.14)" />}
      {segments &&
        Array.from({ length: 24 }, (_, h) => {
          const a = angleOf(h * 60);
          const [x0, y0] = point(cx, cy, r0, a);
          const [x1, y1] = point(cx, cy, r1, a);
          return <Line key={h} x1={x0} y1={y0} x2={x1} y2={y1} stroke={Colors.surface} strokeWidth={h % 6 === 0 ? gap * 2.2 : gap} />;
        })}
      {arcs.map((arc) => {
        const [a, b] = laneRadii(g, arc.lane, arc.lanes);
        const lit = highlight === arc.id;
        return (
          <Path
            key={arc.id}
            d={arcPath(cx, cy, a + gap / 2, b - gap / 2, arc.start, arc.end, corner)}
            fill={arc.rough ? Colors.surfaceHigh : arc.color}
            fillOpacity={arc.dim ? 0.3 : 1}
            stroke={arc.rough || lit ? (lit ? Colors.ink : arc.color) : Colors.surface}
            strokeOpacity={arc.dim ? 0.5 : 1}
            strokeWidth={arc.rough || lit ? gap * 2 : gap}
            strokeDasharray={arc.rough ? [4, 3] : undefined}
          />
        );
      })}
      {ghost && (
        <Path
          d={arcPath(cx, cy, r0 - 3, r1 + 3, ghost.start, ghost.end, corner + 1)}
          fill={ghost.color ?? Colors.ink}
          stroke={Colors.ink}
          strokeWidth={2}
        />
      )}
      {typeof now === 'number' && <NowHand g={g} now={now} />}
    </Svg>
  );
}

function NowHand({ g, now }: { g: DialGeometry; now: number }) {
  const a = angleOf(now);
  const [x0, y0] = point(g.cx, g.cy, g.r0 - 6, a);
  const [x1, y1] = point(g.cx, g.cy, g.r1 + 6, a);
  return (
    <>
      <Line x1={x0} y1={y0} x2={x1} y2={y1} stroke={Colors.ink} strokeWidth={3} strokeLinecap="round" />
      <Circle cx={x1} cy={y1} r={4.5} fill={Colors.olive} stroke={Colors.surface} strokeWidth={1.5} />
    </>
  );
}

/** The hour numbers around the ring; the quarter hours (0, 6, 12, 18) a little brighter. */
function HourLabels({ g }: { g: DialGeometry }) {
  const r = g.r1 + g.pad / 2 + 1;
  return (
    <>
      {Array.from({ length: 24 }, (_, h) => {
        const [x, y] = point(g.cx, g.cy, r, angleOf(h * 60));
        const major = h % 6 === 0;
        return (
          <AppText
            key={h}
            variant="small"
            color={major ? 'ink' : 'inkMuted'}
            style={[styles.hour, { left: x - 14, top: y - 9 }, major && styles.hourMajor]}>
            {h}
          </AppText>
        );
      })}
    </>
  );
}

export type DialPress = { minute: number; radius: number; arcId: string | null };

/**
 * The big dial on Napirend. Tap an arc to open it; hold the ring to drop a new
 * one-hour event where the finger is and slide around the ring to move it; let go
 * and it is named in the sheet. Gestures run on the JS thread (no touch worklets:
 * those crashed Android while scrolling).
 */
export function DayDial({
  size,
  arcs,
  ghost,
  now,
  highlight,
  center,
  viewRef,
  onPress,
  onDrawStart,
  onDrawMove,
  onDrawEnd,
}: {
  size: number;
  arcs: DialArc[];
  ghost?: { start: number; end: number; color?: string } | null;
  now?: number | null;
  highlight?: string | null;
  center: ReactNode;
  viewRef?: Ref<ComponentRef<typeof View>>;
  onPress(press: DialPress): void;
  onDrawStart(minute: number): void;
  onDrawMove(minute: number): void;
  onDrawEnd(): void;
}) {
  const g = dialGeometry(size);
  // The callbacks can be from an older render: read the latest ones through a ref.
  const latest = useRef({ g, arcs, onPress, onDrawStart, onDrawMove, onDrawEnd });
  useEffect(() => {
    latest.current = { g, arcs, onPress, onDrawStart, onDrawMove, onDrawEnd };
  });
  const drawing = useRef(false);
  const lastMinute = useRef(-1);

  const onRing = (radius: number) => radius >= latest.current.g.r0 * 0.75 && radius <= latest.current.g.r1 + latest.current.g.pad;

  const hold = usePanGesture({
    runOnJS: true,
    activateAfterLongPress: 220,
    onActivate: (e) => {
      const { minute, radius } = minuteAt(latest.current.g, e.x, e.y);
      if (!onRing(radius)) return;
      drawing.current = true;
      lastMinute.current = snapMinute(minute);
      latest.current.onDrawStart(lastMinute.current);
    },
    onUpdate: (e) => {
      if (!drawing.current) return;
      const m = snapMinute(minuteAt(latest.current.g, e.x, e.y).minute);
      if (m === lastMinute.current) return;
      lastMinute.current = m;
      latest.current.onDrawMove(m);
    },
    onFinalize: () => {
      if (!drawing.current) return;
      drawing.current = false;
      lastMinute.current = -1;
      latest.current.onDrawEnd();
    },
  });

  const tap = useTapGesture({
    runOnJS: true,
    maxDuration: 400,
    onActivate: (e) => {
      const cur = latest.current;
      const { minute, radius } = minuteAt(cur.g, e.x, e.y);
      if (!onRing(radius)) return;
      cur.onPress({ minute, radius, arcId: hitArc(cur.g, cur.arcs, minute, radius) });
    },
  });

  const gestures = useExclusiveGestures(hold, tap);

  return (
    <GestureDetector gesture={gestures}>
      <View ref={viewRef} collapsable={false} style={{ width: size, height: size }}>
        <DialArt g={g} arcs={arcs} ghost={ghost} now={now} highlight={highlight} />
        <HourLabels g={g} />
        <View pointerEvents="none" style={[styles.center, { left: g.cx - g.r0, top: g.cy - g.r0, width: g.r0 * 2, height: g.r0 * 2, borderRadius: g.r0 }]}>
          {center}
        </View>
      </View>
    </GestureDetector>
  );
}

/** Which arc is under a tap: the lane under the finger first, then any arc at that time. */
function hitArc(g: DialGeometry, arcs: DialArc[], minute: number, radius: number): string | null {
  const at = arcs.filter((a) => minute >= a.start - 4 && minute <= a.end + 4);
  if (at.length === 0) return null;
  const inLane = at.find((a) => {
    const [lo, hi] = laneRadii(g, a.lane, a.lanes);
    return radius >= lo - 6 && radius <= hi + 6;
  });
  return (inLane ?? at[0]).id;
}

/** A small dial with no numbers: in the event sheet, to see the new event against the rest of the day. */
export function MiniDial({ size, arcs, ghost }: { size: number; arcs: DialArc[]; ghost: { start: number; end: number; color: string } }) {
  const r1 = size / 2 - 2;
  const g: DialGeometry = { size, cx: size / 2, cy: size / 2, r0: r1 * 0.55, r1, pad: 2 };
  return (
    <View style={{ width: size, height: size }}>
      <DialArt g={g} arcs={arcs.map((a) => ({ ...a, color: Colors.inkMuted, dim: true, rough: false, lane: 0, lanes: 1 }))} ghost={null} segments={false} />
      <View style={StyleSheet.absoluteFill}>
        <Svg width={size} height={size}>
          <Path d={arcPath(g.cx, g.cy, g.r0, g.r1, ghost.start, ghost.end, 3)} fill={ghost.color} />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hour: { position: 'absolute', width: 28, textAlign: 'center', fontSize: 11, lineHeight: 18 },
  hourMajor: { fontWeight: '700' },
  center: { position: 'absolute', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
});
