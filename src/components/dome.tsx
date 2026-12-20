import { useId } from 'react';
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Rect } from 'react-native-svg';

import { Colors } from '@/constants/theme';

export type DomeMood = 'awake' | 'sleepy' | 'resting' | 'happy';
export type DomeAccessory =
  | 'none'
  | 'gradcap'
  | 'glasses'
  | 'cup'
  | 'padlock'
  | 'partyhat'
  // Free-day looks: calm, no task on the list.
  | 'zzz'
  | 'sleepmask'
  | 'sunglasses'
  | 'sprout'
  | 'beanie'
  | 'book';

type Props = {
  width: number;
  mood?: DomeMood;
  accessory?: DomeAccessory;
  /** Horizontal pupil offset, -1 (left) … 1 (right). */
  look?: number;
  /**
   * Remaining share of the timer, 1 → 0. When given, the dome is drawn empty
   * (soft blue) and filled with solid blue up to this level, animated on the UI thread.
   */
  fill?: SharedValue<number>;
  /** Colour of the drained part when `fill` is given. */
  emptyColor?: string;
  /** The light line around the hat's outer edge, so the black cap reads on dark gray. */
  outline?: string;
};

const AnimatedRect = Animated.createAnimatedComponent(Rect);

// Dome geometry in a 200 × 120 box: a half circle (r = 100) on a 20-unit base.
const W = 200;
const H = 120;
const BODY = `M0 ${H} V100 A100 100 0 0 1 ${W} 100 V${H} Z`;
const OUTLINE_WIDTH = 2.5;
// Graduation cap: a band hugging the dome's top and a flat board above it.
const CAP_BAND = 'M72 6 Q100 -4 128 6 L126 -10 Q100 -18 74 -10 Z';
const CAP_BOARD = 'M100 -34 L150 -18 L100 -2 L50 -18 Z';
const EYE_Y = 62;
const EYE_R = 13;
const EYES = [78, 122];

/** How far each accessory reaches above the dome (y < 0), so nothing gets clipped. */
const TOP: Record<DomeAccessory, number> = {
  none: -6,
  glasses: -6,
  cup: -6,
  padlock: -6,
  sleepmask: -6,
  sunglasses: -6,
  book: -6,
  gradcap: -40,
  partyhat: -52,
  zzz: -62,
  sprout: -42,
  beanie: -52,
};

function viewBoxFor(accessory: DomeAccessory) {
  const top = TOP[accessory];
  return { x: 0, y: top, w: W, h: H - top };
}

/** The app's character: a flat blue dome whose eyes and accessory react to state. */
export function Dome({
  width,
  mood = 'awake',
  accessory = 'none',
  look = 0,
  fill,
  emptyColor = Colors.blueSoft,
  outline = Colors.hatOutline,
}: Props) {
  const box = viewBoxFor(accessory);
  const clipId = `dome-${useId().replace(/:/g, '')}`;
  const shift = Math.max(-1, Math.min(1, look)) * 4;

  const fillProps = useAnimatedProps(() => {
    const level = fill ? Math.max(0, Math.min(1, fill.value)) : 1;
    return { y: H - level * H, height: level * H };
  });

  return (
    <Svg width={width} height={(width * box.h) / box.w} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}>
      <Defs>
        <ClipPath id={clipId}>
          <Path d={BODY} />
        </ClipPath>
      </Defs>

      {outline && accessory === 'gradcap' && (
        // Drawn behind the dome, so only the cap's outer edge shows the line,
        // never the part where the cap sits on the blue.
        <G fill={outline} stroke={outline} strokeWidth={OUTLINE_WIDTH * 2 + 3} strokeLinejoin="round">
          <Path d={CAP_BAND} />
          <Path d={CAP_BOARD} />
        </G>
      )}

      {fill ? (
        <G clipPath={`url(#${clipId})`}>
          <Rect x={0} y={0} width={W} height={H} fill={emptyColor} />
          <AnimatedRect x={0} width={W} fill={Colors.blue} animatedProps={fillProps} />
        </G>
      ) : (
        <Path d={BODY} fill={Colors.blue} />
      )}

      <Eyes mood={mood} shift={shift} />
      <Accessory kind={accessory} />
    </Svg>
  );
}

function Eyes({ mood, shift }: { mood: DomeMood; shift: number }) {
  return (
    <>
      {EYES.map((cx) => {
        if (mood === 'resting') {
          return (
            <Line key={cx} x1={cx - EYE_R} y1={EYE_Y} x2={cx + EYE_R} y2={EYE_Y} stroke={Colors.onAccent} strokeWidth={5} strokeLinecap="round" />
          );
        }
        if (mood === 'happy') {
          return (
            <Path
              key={cx}
              d={`M${cx - EYE_R} ${EYE_Y + 5} Q${cx} ${EYE_Y - 14} ${cx + EYE_R} ${EYE_Y + 5}`}
              stroke={Colors.onAccent}
              strokeWidth={5}
              strokeLinecap="round"
              fill="none"
            />
          );
        }
        return (
          <G key={cx}>
            <Circle cx={cx} cy={EYE_Y} r={EYE_R} fill={Colors.white} />
            <Circle cx={cx + shift} cy={EYE_Y + 2} r={EYE_R * 0.55} fill={Colors.onAccent} />
            {mood === 'sleepy' && (
              // Heavy lid: the top half of the eye in dome blue.
              <Path d={`M${cx - EYE_R - 1} ${EYE_Y} A${EYE_R + 1} ${EYE_R + 1} 0 0 1 ${cx + EYE_R + 1} ${EYE_Y} Z`} fill={Colors.blue} />
            )}
          </G>
        );
      })}
    </>
  );
}

function Accessory({ kind }: { kind: DomeAccessory }) {
  const ink = Colors.onAccent;
  switch (kind) {
    case 'gradcap':
      return (
        <G>
          <Path d={CAP_BAND} fill={ink} />
          <Path d={CAP_BOARD} fill={ink} stroke={ink} strokeWidth={3} strokeLinejoin="round" />
          <Circle cx={100} cy={-18} r={3} fill={Colors.orange} />
          <Path d="M100 -18 Q128 -14 140 -6 L140 14" stroke={Colors.orange} strokeWidth={3} fill="none" strokeLinecap="round" />
          <Rect x={135} y={12} width={10} height={14} rx={3} fill={Colors.orange} />
        </G>
      );
    case 'glasses':
      return (
        <G stroke={ink} strokeWidth={4} fill="none">
          {EYES.map((cx) => (
            <Circle key={cx} cx={cx} cy={EYE_Y} r={EYE_R + 7} />
          ))}
          <Line x1={98} y1={EYE_Y - 2} x2={102} y2={EYE_Y - 2} strokeLinecap="round" />
          <Line x1={58} y1={EYE_Y - 3} x2={40} y2={EYE_Y - 10} strokeLinecap="round" />
          <Line x1={142} y1={EYE_Y - 3} x2={160} y2={EYE_Y - 10} strokeLinecap="round" />
        </G>
      );
    case 'partyhat':
      return (
        <G>
          <Path d="M76 8 L100 -38 L124 8 Z" fill={Colors.orange} stroke={ink} strokeWidth={3} strokeLinejoin="round" />
          <Line x1={88} y1={-14} x2={112} y2={-14} stroke={Colors.white} strokeWidth={4} />
          <Circle cx={100} cy={-40} r={7} fill={Colors.olive} stroke={ink} strokeWidth={3} />
        </G>
      );
    case 'zzz':
      // Three floating Z's, growing as they drift up and away.
      return (
        <G stroke={Colors.ink} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none">
          <Path d="M134 -6 H148 L134 8 H148" />
          <Path d="M156 -30 H174 L156 -12 H174" />
          <Path d="M174 -58 H196 L174 -36 H196" />
        </G>
      );
    case 'sleepmask':
      // A sleep mask pushed up on the forehead.
      return (
        <G>
          <Path d="M25 36 L48 34 M152 34 L175 36" stroke={ink} strokeWidth={3} strokeLinecap="round" />
          <Path
            d="M46 34 Q46 12 74 12 Q92 12 100 22 Q108 12 126 12 Q154 12 154 34 Q154 48 126 48 Q108 48 100 41 Q92 48 74 48 Q46 48 46 34 Z"
            fill={Colors.olive}
          />
          <Path d="M62 30 Q74 22 86 30 M114 30 Q126 22 138 30" stroke={Colors.oliveSoft} strokeWidth={3} strokeLinecap="round" fill="none" />
        </G>
      );
    case 'sunglasses':
      return (
        <G>
          <Path d={`M${EYES[0] + 20} ${EYE_Y - 6} H${EYES[1] - 20} M${EYES[0] - 20} ${EYE_Y - 8} L36 ${EYE_Y - 14} M${EYES[1] + 20} ${EYE_Y - 8} L164 ${EYE_Y - 14}`} stroke={ink} strokeWidth={4} strokeLinecap="round" />
          {EYES.map((cx) => (
            <G key={cx}>
              <Path d={`M${cx - 21} ${EYE_Y - 12} H${cx + 21} V${EYE_Y + 2} Q${cx + 21} ${EYE_Y + 16} ${cx} ${EYE_Y + 16} Q${cx - 21} ${EYE_Y + 16} ${cx - 21} ${EYE_Y + 2} Z`} fill={ink} />
              <Path d={`M${cx - 12} ${EYE_Y - 5} L${cx - 5} ${EYE_Y - 5}`} stroke={Colors.white} strokeWidth={3} strokeLinecap="round" opacity={0.8} />
            </G>
          ))}
        </G>
      );
    case 'sprout':
      return (
        <G>
          <Path d="M100 2 Q98 -10 101 -22" stroke={Colors.olive} strokeWidth={5} strokeLinecap="round" fill="none" />
          <Path d="M100 -14 Q86 -34 66 -28 Q78 -10 100 -14 Z" fill={Colors.olive} />
          <Path d="M101 -20 Q114 -42 138 -38 Q128 -16 101 -20 Z" fill={Colors.olive} />
        </G>
      );
    case 'beanie':
      // A knitted beanie: ribbed brim, round crown, pom-pom.
      return (
        <G>
          <Path d="M38 16 Q100 -20 162 16 Q160 -32 100 -34 Q40 -32 38 16 Z" fill={Colors.olive} />
          <Path d="M32 32 Q100 -6 168 32 L164 14 Q100 -20 36 14 Z" fill={Colors.olive} />
          <G stroke={Colors.oliveSoft} strokeWidth={3} strokeLinecap="round">
            <Path d="M36 14 Q100 -20 164 14" fill="none" opacity={0.6} />
            {[52, 68, 84, 100, 116, 132, 148].map((x) => {
              // Follow the brim's top and bottom curves, a little inset.
              const k = 1 - ((x - 100) / 66) ** 2;
              return <Line key={x} x1={x} y1={14 - 17 * k + 4} x2={x} y2={32 - 19 * k - 4} />;
            })}
          </G>
          <Circle cx={100} cy={-40} r={11} fill={Colors.white} />
        </G>
      );
    case 'book':
      // An open book held below the eyes.
      return (
        <G stroke={ink} strokeWidth={3} strokeLinejoin="round">
          <Path d="M58 94 Q80 86 100 96 V118 Q80 108 58 116 Z" fill={Colors.white} />
          <Path d="M142 94 Q120 86 100 96 V118 Q120 108 142 116 Z" fill={Colors.white} />
          <Path d="M68 98 Q80 94 92 99 M68 105 Q80 101 92 106 M108 99 Q120 94 132 98 M108 106 Q120 101 132 105" stroke={Colors.blue} strokeWidth={2.5} strokeLinecap="round" fill="none" />
        </G>
      );
    case 'cup':
      return (
        <G stroke={ink} strokeWidth={3}>
          <Path d="M138 84 H162 V104 Q162 112 154 112 H146 Q138 112 138 104 Z" fill={Colors.white} />
          <Path d="M162 89 Q172 89 172 96 Q172 103 162 103" fill="none" />
          <Path d="M145 78 Q142 72 146 66 M155 78 Q152 72 156 66" fill="none" strokeLinecap="round" />
        </G>
      );
    case 'padlock':
      return (
        <G stroke={ink} strokeWidth={3}>
          <Path d="M92 88 V80 A8 8 0 0 1 108 80 V88" fill="none" strokeLinecap="round" />
          <Rect x={86} y={88} width={28} height={22} rx={5} fill={Colors.orange} />
          <Circle cx={100} cy={98} r={2.5} fill={ink} strokeWidth={0} />
        </G>
      );
    default:
      return null;
  }
}
