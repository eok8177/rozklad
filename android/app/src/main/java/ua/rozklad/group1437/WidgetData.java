package ua.rozklad.group1437;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.HashMap;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Shared, Android-independent calendar and feed logic used by both widgets. */
public final class WidgetData {
    public static final ZoneId KYIV = kyivZone();
    private static ZoneId kyivZone() {
        try { return ZoneId.of("Europe/Kyiv"); }
        catch (RuntimeException oldTimeZoneDatabase) { return ZoneId.of("Europe/Kiev"); }
    }
    public static int minute(ZonedDateTime now) { return now.getHour() * 60 + now.getMinute(); }
    public static int minute(String time) {
        if (!time.matches("(?:[01]\\d|2[0-3]):[0-5]\\d|24:00")) throw new IllegalArgumentException("Invalid time");
        return Integer.parseInt(time.substring(0, 2)) * 60 + Integer.parseInt(time.substring(3));
    }
    public static String clock(int minutes) { return String.format(java.util.Locale.ROOT, "%02d:%02d", minutes / 60, minutes % 60); }
    public static String duration(int minutes) {
        return (minutes / 60 > 0 ? minutes / 60 + " год" : "")
            + (minutes % 60 > 0 ? (minutes / 60 > 0 ? " " : "") + minutes % 60 + " хв" : "");
    }
    public static Instant at(LocalDate date, int minutes) {
        if (minutes == 1440) return date.plusDays(1).atStartOfDay(KYIV).toInstant();
        return date.atTime(minutes / 60, minutes % 60).atZone(KYIV).toInstant();
    }

    public static final class Period {
        public final int number, start, end;
        Period(int number, int start, int end) { this.number = number; this.start = start; this.end = end; }
    }
    public static final class Lesson {
        public final int day, period;
        public final Set<Integer> weeks;
        public final String subject, location, teacher;
        public final Map<LocalDate, String> locationByDate;
        public final LocalDate validFrom, validUntil;
        Lesson(JSONObject item) throws JSONException {
            day = item.getInt("day"); period = item.getInt("period");
            subject = item.getString("subject"); location = item.optString("location", ""); teacher = item.optString("teacher", "");
            locationByDate = new HashMap<>();
            if (item.has("locationByDate")) {
                JSONObject overrides = item.optJSONObject("locationByDate");
                if (overrides == null) throw new JSONException("Invalid date-specific locations");
                java.util.Iterator<String> keys = overrides.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    LocalDate date;
                    try { date = LocalDate.parse(key); }
                    catch (RuntimeException invalidDate) { throw new JSONException("Invalid location date"); }
                    String room = overrides.optString(key, "").trim();
                    if (!date.toString().equals(key) || room.isEmpty()) throw new JSONException("Invalid date-specific location");
                    locationByDate.put(date, room);
                }
            }
            weeks = new HashSet<>();
            JSONArray values = item.getJSONArray("weeks");
            for (int i = 0; i < values.length(); i++) {
                int week = values.getInt(i);
                if (week != 1 && week != 2) throw new JSONException("Invalid rotation");
                weeks.add(week);
            }
            validFrom = item.has("validFrom") ? LocalDate.parse(item.getString("validFrom")) : null;
            validUntil = item.has("validUntil") ? LocalDate.parse(item.getString("validUntil")) : null;
            if (day < 1 || day > 7 || weeks.isEmpty()) throw new JSONException("Invalid lesson");
        }
    }
    public static final class Entry {
        public final LocalDate date;
        public final Lesson lesson;
        public final Period period;
        Entry(LocalDate date, Lesson lesson, Period period) { this.date = date; this.lesson = lesson; this.period = period; }
        public String location() { String override = lesson.locationByDate.get(date); return override == null ? lesson.location : override; }
        public boolean active(ZonedDateTime now) {
            int minute = minute(now);
            return date.equals(now.toLocalDate()) && minute >= period.start && minute < period.end;
        }
    }
    public static final class Timetable {
        public final LocalDate anchor;
        public final int anchorWeek;
        public final List<Period> periods = new ArrayList<>();
        public final List<Lesson> lessons = new ArrayList<>();
        Timetable(JSONObject data) throws JSONException {
            if (!"143(7)".equals(data.getString("group"))) throw new JSONException("Wrong group");
            JSONObject rotation = data.getJSONObject("rotation");
            anchor = LocalDate.parse(rotation.getString("anchorDate")); anchorWeek = rotation.getInt("anchorWeek");
            if (anchorWeek != 1 && anchorWeek != 2) throw new JSONException("Invalid anchor");
            JSONArray slots = data.getJSONArray("periods");
            Set<Integer> numbers = new HashSet<>();
            for (int i = 0; i < slots.length(); i++) {
                JSONObject slot = slots.getJSONObject(i);
                int number = slot.getInt("number"), start = minute(slot.getString("start")), end = minute(slot.getString("end"));
                if (number < 1 || !numbers.add(number) || start >= end || end > 1440) throw new JSONException("Invalid period");
                periods.add(new Period(number, start, end));
            }
            JSONArray items = data.getJSONArray("lessons");
            for (int i = 0; i < items.length(); i++) {
                Lesson lesson = new Lesson(items.getJSONObject(i));
                if (!numbers.contains(lesson.period)) throw new JSONException("Missing period");
                lessons.add(lesson);
            }
            if (periods.isEmpty()) throw new JSONException("Empty timetable");
        }
        public int week(LocalDate date) {
            LocalDate start = anchor.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
            LocalDate target = date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
            long offset = ChronoUnit.WEEKS.between(start, target);
            return 1 + (int) Math.floorMod(anchorWeek - 1L + offset, 2L);
        }
        public List<Entry> entries(LocalDate date) {
            List<Entry> result = new ArrayList<>();
            int week = week(date);
            for (Lesson lesson : lessons) {
                if (lesson.day != date.getDayOfWeek().getValue() || !lesson.weeks.contains(week)) continue;
                if (lesson.validFrom != null && date.isBefore(lesson.validFrom) || lesson.validUntil != null && date.isAfter(lesson.validUntil)) continue;
                for (Period period : periods) if (period.number == lesson.period) result.add(new Entry(date, lesson, period));
            }
            result.sort(Comparator.comparingInt(entry -> entry.period.start));
            return result;
        }
        public Entry next(ZonedDateTime now) {
            for (int offset = 0; offset < 15; offset++) for (Entry entry : entries(now.toLocalDate().plusDays(offset))) {
                if (offset > 0 || entry.period.start > minute(now)) return entry;
            }
            return null;
        }
    }
    public static final class Outage {
        public final int start, end;
        Outage(int start, int end) { this.start = start; this.end = end; }
    }
    public static final class PowerDay {
        public final LocalDate date;
        public final List<Outage> outages = new ArrayList<>();
        PowerDay(JSONObject data) throws JSONException {
            if (data.getInt("queue") != 4) throw new JSONException("Wrong queue");
            date = LocalDate.parse(data.getString("date"));
            JSONArray windows = data.getJSONArray("outages");
            int previousEnd = 0;
            for (int i = 0; i < windows.length(); i++) {
                JSONObject window = windows.getJSONObject(i);
                int start = minute(window.getString("start")), end = minute(window.getString("end"));
                if (start < previousEnd || start >= end || end > 1440) throw new JSONException("Invalid outages");
                outages.add(new Outage(start, end)); previousEnd = end;
            }
        }
        public Outage active(ZonedDateTime now) {
            if (!date.equals(now.toLocalDate())) return null;
            int time = minute(now);
            for (Outage outage : outages) if (time >= outage.start && time < outage.end) return outage;
            return null;
        }
        public Outage next(ZonedDateTime now) {
            if (!date.equals(now.toLocalDate())) return null;
            for (Outage outage : outages) if (outage.start > minute(now)) return outage;
            return null;
        }
        public int total() { int total = 0; for (Outage outage : outages) total += outage.end - outage.start; return total; }
    }
    public static final class Power {
        public final List<PowerDay> days = new ArrayList<>();
        Power(JSONObject data) throws JSONException {
            JSONArray schedules = data.optJSONArray("schedules");
            if (schedules == null) days.add(new PowerDay(data));
            else for (int i = 0; i < schedules.length(); i++) days.add(new PowerDay(schedules.getJSONObject(i)));
            if (days.isEmpty()) throw new JSONException("Empty power feed");
        }
        public PowerDay day(LocalDate date) { for (PowerDay day : days) if (day.date.equals(date)) return day; return null; }
    }
    public static Timetable timetable(String json) throws JSONException { return new Timetable(new JSONObject(json)); }
    public static Power power(String json) throws JSONException { return new Power(new JSONObject(json)); }

    /** Wall-clock transition times, including Kyiv midnight and seasonal clock changes. */
    public static Instant nextBoundary(ZonedDateTime now, Timetable timetable, Power power) {
        Instant next = now.toLocalDate().plusDays(1).atStartOfDay(KYIV).toInstant();
        java.time.zone.ZoneOffsetTransition transition = KYIV.getRules().nextTransition(now.toInstant());
        if (transition != null && transition.getInstant().isBefore(next)) next = transition.getInstant();
        if (timetable != null) for (Entry entry : timetable.entries(now.toLocalDate())) {
            for (int minute : new int[]{entry.period.start, entry.period.end}) {
                next = boundaryAfter(now, next, entry.date, minute);
            }
        }
        PowerDay day = power == null ? null : power.day(now.toLocalDate());
        if (day != null) for (Outage outage : day.outages) for (int minute : new int[]{outage.start, outage.end}) {
            next = boundaryAfter(now, next, day.date, minute);
        }
        return next;
    }
    private static Instant boundaryAfter(ZonedDateTime now, Instant next, LocalDate date, int minute) {
        Instant early = at(date, minute);
        if (early.isAfter(now.toInstant()) && early.isBefore(next)) next = early;
        if (minute != 1440) {
            Instant late = date.atTime(minute / 60, minute % 60).atZone(KYIV).withLaterOffsetAtOverlap().toInstant();
            if (late.isAfter(now.toInstant()) && late.isBefore(next)) next = late;
        }
        return next;
    }
}
