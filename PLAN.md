# LockIn — plan

The app is called **LockIn** (Android package stays `app.studyapp`, so updates install over earlier builds).

A study app for one person (built for your girlfriend): chained countdown timers, notes that mix text and checklists, tasks by day with importance shown as size, and phone apps that stay locked until today's tasks are done.

**Decided so far**
- Phone: your girlfriend's Samsung Galaxy S22 (One UI). Also used on the computer, with the same data.
- Test phone: your OnePlus 13s (OxygenOS). Day-to-day development and the blocking tests run there; the S22 gets each finished build for a check of the Samsung-specific parts (battery killing, Now Bar).
- Interface language: Hungarian.
- Blocking: phone apps only. Each lock is either *locked from the start of the day* or *X free minutes, then locked*. Every lock opens when **all of today's tasks** are checked.
- Emergency unlock: a 10-second wait that can be cancelled. Cancelling jumps back into the study app.
- Look: inspired by the reference screenshot (warm off-white, pink / olive / slate blue, bold type, big flat shapes), with our own character so it doesn't copy that brand.

---

## 1. Features in detail

### 1.1 Timer chains (Időzítő)
- A **chain** (*Sorozat*) is an ordered list of segments, e.g. `Tanulás 45p → Szünet 10p → Tanulás 2ó`.
- Each segment has a label, a duration and a kind (*tanulás* = study, *szünet* = break). The kind sets its colour and shape.
- Chains are saved as templates (*Reggeli blokk*, *Vizsga nap*). Starting one runs every segment automatically, one after another.
- Between segments there's a short sound and vibration, and the next segment starts automatically. A per-chain setting, "várjon koppintásra" (wait for a tap), pauses until you tap instead.
- While running you can pause, skip a segment, add a minute, or edit the segments still to come.
- **Satisfying to watch:**
  - The blue dome drains from the top down at 60 fps as time passes (solid blue = time left). Tapping it pauses.
  - Digits roll from one to the next rather than snapping.
  - A strip along the bottom shows the whole chain. Finished segments collapse, the current one shrinks as it runs, and the next ones wait in line.
  - A soft haptic tick every minute (can be turned off).
  - At the end of a segment the shape morphs into the next one's.
- **Works with the screen off and the app closed:** time comes from timestamps, not a ticking counter. A notification shows a live countdown (Android's countdown chronometer), and the end of each segment is scheduled as an exact alarm, so it rings even if Samsung kills the app.
- **Fókusz view:** a full-screen, dark version of the running timer (big clock, the dome draining at the bottom, the same controls). Open it with the expand button on the Időzítő screen. On the computer it also puts the browser in full screen. On the phone it also shows over the lock screen (see §3.5).
- Each study segment is logged, so the Ma (Today) screen can show "ma 2ó 35p tanulás" (2 h 35 min studied today).
- *Optional later:* "szigorú mód" (strict mode), which locks the same apps during study segments.

### 1.2 Notes that mix text and checklists (Jegyzetek)
- A note is a list of **blocks**: text paragraph, heading, or task (checkbox). You can switch between them freely within one note: write a paragraph, make a list, write more text, make another list.
- Editing works like a normal notes app:
  - Typing `[] ` or `- [ ] `, or tapping the checkbox button on the keyboard toolbar, turns the line into a task.
  - Enter in a task starts a new task. Enter on an empty task turns it back into text.
  - Backspace at the start of a block merges it into the one above.
- **Checked tasks stay where they are.** They get a strike-through that draws across from left to right, then fade to about 45 % opacity. Nothing moves to the bottom.
- **Importance = size.** Each task has 3 levels:
  - **Fontos** (important): large, extra bold
  - **Normál**: normal size
  - Ráér (can wait): small, lighter
  - You change it with the size buttons on the keyboard toolbar, or by long-pressing the task and picking a size.
- **Sort by importance** (*Rendezés: fontosság*) reorders tasks **within each list** of a note: important first, original order kept among equals. Text blocks stay in place. This is a view toggle, so turning it off restores your order.
- **Day:** any task can get a day (*hétfő, kedd…*). Tapping the little day chip on a task opens a week picker.
- Each note can have a colour (blue / olive / sand) for its card on the note list.

### 1.3 Today and the week (Ma)
- The home screen has:
  - A week strip at the top (H K Sze Cs P Szo V) with a dot on each day that has tasks.
  - All tasks for the chosen day, gathered from every note, each shown at its importance size and with a small label naming its note.
  - Tasks added here go into an automatic note for that day, so everything lives in the same block system.
  - A progress shape: "5 / 7 kész". While anything is open: "Instagram, TikTok zárva" (locked).
  - A large "Időzítő indítása" (start timer) button, plus your last chain as a one-tap shortcut.
- Unchecked tasks from past days show a "Áthozás mára?" (carry over to today?) prompt instead of piling up silently.

### 1.4 App locks (Zárak)
- A lock rule has:
  - the apps it covers (picked from the installed apps by name)
  - its mode:
    - **Reggeltől zárva**: locked from a chosen time (e.g. 06:00) until today's tasks are done
    - **X perc szabad**: e.g. 30 minutes of use per day, then locked until today's tasks are done
  - the days it applies (e.g. weekdays)
  - an on/off switch
- **When the lock opens:** every task dated today is checked. If no tasks are dated today, nothing is locked. This avoids locking you out on a free day, and can be changed in settings.
- **Blocked screen:** opening a locked app immediately shows our full-screen page in the app's style. It shows "Előbb a mai lista!" (today's list first), the open tasks (which you can tick right there) and two buttons:
  - **Vissza tanulni** (back to studying): opens the study app.
  - **Vészhelyzet** (emergency): a 10-second countdown with **Mégse** (cancel), which jumps back to the study app. After the 10 seconds the app opens for a set time (proposed: 10 minutes, adjustable), then locks again. Each emergency unlock is logged, so the Ma screen can show "ezen a héten 2× vészhelyzet" (2 emergency unlocks this week).
- Ticking off the last task on the computer also unlocks the phone, once the phone syncs (see §3.4).
- You can't edit lock rules while a lock is active. Otherwise unlocking would be one tap away.

### 1.5 Settings (Beállítások)
- **Setup wizard** for the Android permissions (see §3.3), with a live ✓/✗ check for each, so it's obvious when Samsung has switched something off.
- Sound, vibration and minute ticks for the timer; how long an emergency unlock lasts; the "no tasks means no lock" rule.
- Sign-in for syncing, and export of all data as JSON.

---

## 2. Screens and navigation

The bottom tab bar has 4 tabs: **Ma · Időzítő · Jegyzetek · Zárak**. Settings is the gear icon at the top right.

| Screen | What's on it |
|---|---|
| Ma | Week strip, the day's tasks (sized by importance), progress and lock state, start timer |
| Időzítő – running | Draining shape, rolling digits, chain strip, pause / skip / +1p |
| Időzítő – chains | Saved chains as cards; editor with drag-to-reorder segments and a duration picker |
| Jegyzetek – list | Note cards in their colours, search |
| Jegyzet – editor | Block editor, keyboard toolbar (text / task / size / day), sort toggle |
| Zárak | Lock rules with today's state ("12 perc maradt", "zárva", "nyitva") |
| Zárolt képernyő | Shown over a locked app: today's open tasks, back to studying, emergency |
| Beállítások | Permissions wizard, preferences, account |

The computer version (web) has the same screens except Zárak, since app locks only exist on the phone. On a wide screen, the notes list and the editor sit side by side, and Ma shows the whole week at once.

---

## 3. Technical plan

### 3.1 Stack
- **Expo (React Native) + TypeScript**, one codebase for:
  - the **Android app**, built as a development build (needed for our own native code)
  - the **web app** for the computer, made from the same code by Expo's web build. It's hosted on Vercel and can be installed as a PWA.
- Expo Router for navigation, Reanimated + React Native Skia for the timer animations, expo-haptics, and expo-notifications for alarms.
- Fonts: **Bricolage Grotesque** (headings, very bold, tight letter spacing) and **Inter** (body). Both are free and both include the Hungarian **ő ű** characters, which must be checked at every weight we use.

### 3.2 Data and sync
Sync works **offline first**: every change is saved on the device straight away and synced in the background, so the app never waits for the network.

- Backend: **Supabase** (Postgres + sign-in). One account, yours. Row-level security limits every table to that account.
- The sync library is decided in Phase 0. The recommendation is **Legend-State with its Supabase sync plugin**: local storage, offline queue and two-way sync, on both Android and web. If it fails the test, the fallback is our own small sync: every row has `updated_at` and `deleted`, the last write wins per row, and Supabase Realtime sends changes to the other device.
- Each block is its own row. Editing a paragraph on the computer and ticking a task on the phone at the same time therefore never conflict.

**Tables**
```
notes          id, title, color, is_day_note, day, created_at, updated_at, deleted
blocks         id, note_id, position (fractional index), type (text|heading|task),
               text, checked, checked_at, priority (1|2|3), day (date, null), updated_at, deleted
chains         id, name, wait_for_tap, segments jsonb [{label, minutes, kind}], updated_at, deleted
study_log      id, chain_id, segment_label, kind, started_at, ended_at
lock_rules     id, name, packages text[], mode (from_morning|free_minutes), start_time,
               free_minutes, weekdays int[], enabled, updated_at, deleted
unlock_log     id, rule_id, kind (emergency|done), at
```
- `position` uses fractional indexing (keys like "a0", "a0V"), so moving one block changes only that block's row.
- The running timer lives only on the phone, not in the database.

### 3.3 App blocking on Android (the hardest part)
This is our own native module, written in Kotlin inside the Expo project.

- **Spotting the app:** an **Accessibility Service** sees instantly when another app comes to the front. If the app is locked, it shows our blocked screen over it. This reacts immediately; a polling approach would lag about a second.
- **Measuring free minutes:** **UsageStatsManager** (the "Usage access" permission) gives today's screen time for each app, which drives the *X perc szabad* mode.
- **Lock state:** the JS side recalculates "today's tasks done?" and "minutes left" whenever tasks change or sync. It writes a small state (`lockedPackages`, `emergencyUntil`, rules) to storage the Kotlin code reads. The Kotlin side therefore works even when the JS app isn't running.
- **Blocked screen:** a native Activity hosting a small React Native screen, so it can show today's tasks and tick them.
- **Permissions (setup wizard):**
  - Accessibility service
  - Usage access
  - Notifications
  - Exact alarms
  - "Display over other apps"
  - **Samsung (S22):** set battery use to *Unrestricted* and add the app to *Never sleeping apps*. Otherwise One UI kills the service after a while.
  - **OnePlus (test phone):** App info → Battery → *Unrestricted* / allow background activity. OxygenOS also kills background services.
- **Sideloading:** because the app is installed from a file rather than the Play Store, Android 13+ blocks turning on its accessibility service at first. The fix is one-time: *App info → ⋮ → Allow restricted settings*. The wizard explains this.
- Honest limit: you can always turn off the accessibility service or uninstall the app yourself. The emergency flow just makes the honest route quicker than the cheating route.

### 3.4 Computer to phone
- Ticking tasks on the computer syncs through Supabase. If the phone app is closed, the phone catches up the next time:
  - the blocked screen opens (it syncs before deciding), or
  - you open the app, or
  - a periodic background check runs (WorkManager, about every 15 minutes).

### 3.5 Timer over the lock screen (like Google Maps navigation)
While a chain runs, locking the phone and waking it again shows the Fókusz view instead of the lock screen. Swiping or tapping "Feloldás" (unlock) goes to the normal PIN or fingerprint screen. Nothing is exposed: the view shows only the timer, and you can't reach other apps from it.
- **The screen:** a separate Activity that may appear over the keyguard (`setShowWhenLocked(true)`, `setTurnScreenOn(true)`). It hosts the same React Native Fókusz screen, so there's one design for both places.
- **Showing it at the right moment:** while a chain runs, a foreground service (the one that already keeps the countdown notification) listens for the screen turning off and brings the Fókusz Activity to the front then, so it's waiting when you wake the phone. Android normally forbids starting screens from the background. We're allowed because the app already has the accessibility service and "Display over other apps" for the locks (§3.3). A full-screen-intent notification is the fallback.
- **Unlocking:** "Feloldás" calls `requestDismissKeyguard`, which asks for the PIN or fingerprint and then opens the app on the Időzítő tab. Closing it from the view (✕) just lets the normal lock screen through.
- **When it stops:** the chain ends, you stop it, or you turn it off in settings ("Időzítő a zárképernyőn").
- **Also, small:** the ongoing countdown notification shows on the lock screen and, on One UI 8 / Android 16, as a Live Update in the Now Bar. That's the light option for people who don't want the full screen.
- **Not possible on the web:** browsers can't draw over a locked computer. There, full screen plus keeping the screen awake is as close as it gets.
- **Status:** the Fókusz view works now (web preview). The lock-screen part needs the Android build, which is blocked until the project lives in a folder path without accented letters (`Felhasználó` breaks the native build tools).

### 3.6 Tools to install on this PC
- **Android Studio** (Android SDK + emulator) and **JDK 17** (already installed).
- Node is already installed. Expo CLI runs through `npx`.
- USB debugging on the OnePlus 13s, to install development builds and test the accessibility service on a real device. The S22 gets installable builds (APK) for checks; it needs USB debugging only if something Samsung-specific has to be debugged.

---

## 4. Design system

Inspired by the reference: flat, warm, bold and friendly, with no gradients and almost no shadows. **Dark theme:** a warm dark gray, not black.

**Colours** (built around the blue dome)
| Token | Value | Used for |
|---|---|---|
| `bg` | `#262523` warm dark gray | page background |
| `surface` / `surfaceHigh` | `#33312E` / `#403D39` | cards, rows, tab bar / buttons and chips inside cards |
| `ink` / `inkMuted` | `#F2EFE9` / 62% | text |
| `onAccent` | `#1E1D1B` | text and icons on blue, olive or pink; the dome's eyes and black cap |
| `blue` | `#8EA4BA` | the dome, main buttons, selected tab/day, study segments |
| `blueSoft` / `blueMist` | `#46525F` / `#2E353C` | the drained part of the dome, study timer card |
| `olive` / `oliveSoft` | `#9AA851` / `#3D4230` | breaks, ticked tasks, break timer card |
| `hatOutline` | light, 70% | the rim around the dome's black cap, so it reads on dark gray |
| `pink` | `#FF8FCF` | only the dome's accessories (cap tassel, hats, padlock) |

Text is always ink. Ink on blue is 6.2:1, which passes WCAG AA.

**Type** (Bricolage Grotesque for display, Inter for text)
- Display 56/0.95, extra bold, tracking −2 %: timer digits and big headlines ("Ma 5 feladat")
- Title 32/1.05, bold: screen titles
- Task sizes: **Fontos** 22 bold · **Normál** 17 medium · Ráér 14 regular, muted
- Body 16/1.45, Inter

**Shapes and components**
- Radius: 24 for cards, full pill for buttons and chips.
- Main button: blue pill with ink text. Secondary: an ink pill, or an off-white pill with a 1.5 px ink outline.
- Segmented control (Ma/Hét, chains): a sand track with a dark ink pill on the selected option, like Annual/Monthly in the reference.
- Big flat shapes (dome, arch, half-circle) as the main visuals: the timer, empty states and the blocked screen.
- **The character:** one blue dome everywhere, always standing on the bottom edge of a card (floating, its flat base looks cut off). Each screen gives it a small accessory: a graduation cap while studying, a cup on breaks, a nightcap on a free day, glasses on notes, a padlock on locks, a party hat when a chain is finished. The eyes react to state: looking around while you study, heavy when paused or near the end, closed on breaks, happy at the finish.
- **App icon:** the dome with its graduation cap rising from the bottom edge on warm dark gray (`scripts/make-icons.ps1` draws every size from the same geometry as `dome.tsx`: adaptive layers, a monochrome layer for themed icons, the splash tile and the favicon).
- Motion: springs for shape morphs, about 250 ms for the strike-through, and nothing that loops forever outside the timer. Everything respects Android's "remove animations" setting.

---

## 5. Build order

Each phase ends with something you can use on your phone.

| Phase | Contents | Done when |
|---|---|---|
| **0. Foundation + blocking spike** | Expo project, fonts, colours, tab navigation, Supabase project + tables + sign-in, dev build on the OnePlus. **Spike:** a bare accessibility service that blocks one hard-coded app | The app opens on the OnePlus in the new look, and Instagram is blocked by test code |
| **1. Notes and tasks** | Block editor, text↔task switching, strike-through that stays in place, importance sizes, sort toggle, day picker, local storage | You can write mixed notes and lists and tick them |
| **2. Ma screen** | Week strip, tasks gathered by day, day notes, carry over to today, progress | You plan your week in it |
| **3. Timer chains** | Chain editor, runner, draining shape + rolling digits, notification countdown, exact alarms, study log | A 45/10/120 chain runs correctly with the screen off |
| **4. Sync + computer** | Sync layer, web build, wide layouts, deploy to Vercel | A task ticked on the computer shows as ticked on the phone |
| **5. App locks** | Lock rules UI, both modes, usage minutes, blocked screen with tasks, 10-second emergency, setup wizard, Samsung battery guide | A day of real use with locks on, and no way around them except the honest ones |
| **6. Polish** | Character animations, sounds and haptics, home-screen widget (today's progress + running timer), weekly stats | It feels finished |

Phase 0 includes the blocking spike on purpose: blocking is the riskiest part, so we prove it works on a real phone (the OnePlus, then once on the S22) before building everything else.

---

## 6. Assumptions to confirm or change
- An emergency unlock lasts **10 minutes**, then the app locks again (adjustable in settings).
- A day with **no tasks** means **no locks**.
- Free minutes (*X perc szabad*) reset at midnight.
- Importance has **3 levels** (Fontos / Normál / Ráér).
- Breaks never lock anything; only the lock rules do (until the optional strict mode).
