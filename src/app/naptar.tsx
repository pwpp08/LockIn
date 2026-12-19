import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useAnimatedRef, useSharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { CheckBox } from '@/components/check-box';
import { Screen } from '@/components/screen';
import { SortableList } from '@/components/sortable-list';
import { Colors, Radius, Spacing, Type } from '@/constants/theme';
import { EventSheet, type EventDraft } from '@/features/calendar/event-sheet';
import { eventsOn, useEvents, type CalendarEvent } from '@/features/calendar/events';
import { MonthGrid, dayMarks, monthCells, type DayRange } from '@/features/calendar/month-grid';
import { PALETTE, colorOf, setCategoryName, useCategoryNames } from '@/features/notes/categories';
import { dayPage, indentOf, isTask, moveGroup, normalizeIndents, toggleDone, type Block } from '@/features/notes/model';
import { NotesStore, getDayPage, useNotes } from '@/features/notes/store';
import { dayKey, formatLongDay, parseDayKey } from '@/lib/dates';
import { useToday } from '@/lib/use-today';

const hasText = (b: Block) => isTask(b) && b.text.trim() !== '';

/**
 * The month at a glance: each day shows its tasks' colours. Below, the chosen day's
 * tasks: drag one by its handle onto another day to move it there, or up and down
 * to reorder. Tap a chosen day again (or "Megnyitás") for the whole day.
 */
export default function CalendarScreen() {
  const today = useToday();
  const notes = useNotes();
  const names = useCategoryNames();
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(() => dayKey(today));
  const [editingCategories, setEditingCategories] = useState(false);
  const events = useEvents();
  const [range, setRange] = useState<DayRange | null>(null);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const dayEvents = eventsOn(events, selected);

  const cells = monthCells(month);
  const gridRef = useAnimatedRef<View>();
  const hovered = useSharedValue(-1);
  const rows = useSharedValue(cells.length / 7);
  useEffect(() => {
    rows.set(cells.length / 7);
  }, [cells.length, rows]);

  const page = dayPage(notes, selected);
  const tasks = page?.blocks.filter(hasText) ?? [];

  const openDay = (day: string) => router.push({ pathname: '/nap/[day]', params: { day } });

  /** The list shows only the tasks; text lines on the page keep their places. */
  const reorder = (from: number, to: number) => {
    const blocks = getDayPage(selected)?.blocks;
    if (!blocks) return;
    const visible = blocks.filter(hasText);
    const moved = moveGroup(visible, from, to);
    let k = 0;
    NotesStore.setDayBlocks(selected, normalizeIndents(blocks.map((b) => (hasText(b) ? moved[k++] : b))));
  };

  const dropOnDay = (index: number, cell: number) => {
    const block = tasks[index];
    const date = cells[cell];
    if (!block || !date || !page) return;
    NotesStore.moveGroupToDay(page.id, block.id, dayKey(date));
  };

  return (
    <Screen withTabBar={false}>
      <View style={styles.header}>
        <IconButton label="Vissza" onPress={() => router.back()}>
          <Path d="M14 5 L7 12 L14 19" stroke={Colors.ink} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </IconButton>
        <AppText variant="title" style={styles.flex}>
          Naptár
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: editingCategories }}
          onPress={() => setEditingCategories(!editingCategories)}
          style={[styles.pill, editingCategories && styles.pillActive]}>
          <View style={styles.pillDots}>
            {PALETTE.slice(0, 3).map((p) => (
              <View key={p.key} style={[styles.miniDot, { backgroundColor: p.color }]} />
            ))}
          </View>
          <AppText variant="small" color={editingCategories ? 'onAccent' : 'ink'}>
            Kategóriák
          </AppText>
        </Pressable>
      </View>

      {editingCategories && (
        <View style={styles.card}>
          <AppText variant="small" color="inkMuted">
            Írd be, mit jelent egy szín, például „Edzés” vagy „Suli”. A feladatnál ezzel a névvel választhatod.
          </AppText>
          {PALETTE.map((p) => (
            <View key={p.key} style={styles.categoryRow}>
              <View style={[styles.swatch, { backgroundColor: p.color }]} />
              <TextInput
                value={names[p.key] ?? ''}
                onChangeText={(name) => setCategoryName(p.key, name)}
                placeholder="Kategória neve"
                placeholderTextColor={Colors.inkMuted}
                maxLength={24}
                returnKeyType="done"
                style={[Type.body, styles.categoryInput]}
              />
            </View>
          ))}
        </View>
      )}

      <View style={styles.card}>
        <MonthGrid
          month={month}
          onMonthChange={(d) => setMonth(new Date(month.getFullYear(), month.getMonth() + d, 1))}
          selected={selected}
          today={dayKey(today)}
          onPressDay={(day) => (day === selected ? openDay(day) : setSelected(day))}
          marks={dayMarks(notes)}
          gridRef={gridRef}
          hovered={hovered}
          events={events}
          range={range}
          onRangeChange={setRange}
          onRangeEnd={(r) => {
            setRange(r);
            setDraft({ range: r });
          }}
        />
        <AppText variant="small" color="inkMuted" style={styles.hint}>
          {range ? rangeLabel(range) : 'Tartsd nyomva egy napot, és húzd tovább több naphoz: így adsz hozzá eseményt.'}
        </AppText>
      </View>

      <View style={styles.card}>
        <View style={styles.dayHead}>
          <View style={styles.flex}>
            <AppText variant="heading">{capitalize(formatLongDay(parseDayKey(selected)))}</AppText>
            <AppText variant="small" color="inkMuted">
              {tasks.length === 0
                ? dayEvents.length > 0
                  ? 'Nincs feladat erre a napra.'
                  : 'Nincs feladat vagy esemény erre a napra.'
                : `${tasks.filter((t) => t.done).length} / ${tasks.length} kész · húzd a pöttyöknél egy másik napra`}
            </AppText>
          </View>
          <Pressable accessibilityRole="button" onPress={() => openDay(selected)} style={styles.pill}>
            <AppText variant="small">Megnyitás</AppText>
          </Pressable>
        </View>
        {dayEvents.length > 0 && (
          <View style={styles.events}>
            {dayEvents.map((e) => (
              <EventRow key={e.id} event={e} day={selected} onPress={() => setDraft({ event: e })} />
            ))}
          </View>
        )}
        <View style={styles.list}>
          <SortableList
            items={tasks}
            keyOf={(b) => b.id}
            gap={2}
            onMove={(from, to) => from !== to && reorder(from, to)}
            dropZone={{ ref: gridRef, columns: 7, rows, hovered, onDrop: dropOnDay }}
            renderItem={(block, handle) => (
              <TaskRow
                block={block}
                handle={handle}
                categoryName={block.color ? names[block.color]?.trim() : undefined}
                onToggle={() => {
                  const blocks = getDayPage(selected)?.blocks;
                  if (blocks) NotesStore.setDayBlocks(selected, toggleDone(blocks, block.id));
                }}
                onOpen={() => openDay(selected)}
              />
            )}
          />
        </View>
      </View>
      <EventSheet
        draft={draft}
        onClose={() => {
          setDraft(null);
          setRange(null);
        }}
      />
    </Screen>
  );
}

function rangeLabel(range: DayRange): string {
  const days = Math.round((parseDayKey(range.end).getTime() - parseDayKey(range.start).getTime()) / 86_400_000) + 1;
  return days === 1 ? '1 nap kijelölve' : `${days} nap kijelölve`;
}

/** One of the day's events: its colour, title and time (or which day of several it is). */
function EventRow({ event, day, onPress }: { event: CalendarEvent; day: string; onPress(): void }) {
  const multi = event.start !== event.end;
  const when = event.allDay
    ? multi
      ? `Egész napos · ${formatLongDay(parseDayKey(event.start))} – ${formatLongDay(parseDayKey(event.end))}`
      : 'Egész napos'
    : multi
      ? day === event.start
        ? `${event.startTime} kezdés`
        : day === event.end
          ? `${event.endTime} vége`
          : 'Egész nap'
      : `${event.startTime} – ${event.endTime}`;
  return (
    <Pressable accessibilityRole="button" accessibilityHint="Szerkesztés" onPress={onPress} style={styles.eventRow}>
      <View style={[styles.eventStripe, { backgroundColor: colorOf(event.color) ?? Colors.blue }]} />
      <View style={styles.flex}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {event.title.trim() || 'Névtelen esemény'}
        </AppText>
        <AppText variant="small" color="inkMuted">
          {when}
        </AppText>
      </View>
    </Pressable>
  );
}

function TaskRow({
  block,
  handle,
  categoryName,
  onToggle,
  onOpen,
}: {
  block: Block;
  handle: ReactNode;
  categoryName: string | undefined;
  onToggle(): void;
  onOpen(): void;
}) {
  const tint = colorOf(block.color);
  return (
    <View style={[styles.taskRow, { paddingLeft: indentOf(block) * 28 }]}>
      {handle}
      <CheckBox
        checked={block.done}
        onToggle={onToggle}
        label={block.text}
        size={indentOf(block) > 0 ? 20 : 24}
        color={tint ?? undefined}
      />
      <Pressable accessibilityRole="button" onPress={onOpen} style={styles.taskText}>
        <AppText numberOfLines={2} color={block.done ? 'inkMuted' : 'ink'} style={block.done && styles.done}>
          {block.text}
        </AppText>
        {categoryName ? (
          <AppText variant="small" style={{ color: tint ?? Colors.inkMuted }}>
            {categoryName}
          </AppText>
        ) : null}
      </Pressable>
    </View>
  );
}

function IconButton({ label, onPress, children }: { label: string; onPress(): void; children: ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={styles.iconButton}>
      <Svg width={24} height={24} viewBox="0 0 24 24">
        {children}
      </Svg>
    </Pressable>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceHigh,
  },
  pillActive: { backgroundColor: Colors.blue },
  pillDots: { flexDirection: 'row', gap: 2 },
  miniDot: { width: 7, height: 7, borderRadius: 4 },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.card, padding: Spacing.md, gap: Spacing.sm },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  swatch: { width: 24, height: 24, borderRadius: 12 },
  categoryInput: {
    flex: 1,
    color: Colors.ink,
    backgroundColor: Colors.bg,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    minHeight: 44,
  },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.xs },
  list: { marginLeft: -Spacing.xs },
  hint: { textAlign: 'center' },
  events: { gap: Spacing.xs },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 48,
    paddingVertical: 6,
    paddingRight: Spacing.sm,
    borderRadius: 12,
    backgroundColor: Colors.surfaceHigh,
    overflow: 'hidden',
  },
  eventStripe: { width: 5, alignSelf: 'stretch' },
  taskRow: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Colors.surface, minHeight: 44 },
  taskText: { flex: 1, paddingVertical: 6 },
  done: { textDecorationLine: 'line-through' },
});
