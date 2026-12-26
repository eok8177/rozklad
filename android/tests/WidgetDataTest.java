package ua.rozklad.group1437;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZonedDateTime;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** JVM regression checks for dates, feed selection and the duplicated DST hour. */
public final class WidgetDataTest {
    private static int checks;
    private static void check(boolean condition, String message) {
        checks++;
        if (!condition) throw new AssertionError(message);
    }
    private static LocalDate day(String date) { return LocalDate.parse(date); }
    private static ZonedDateTime local(String date) { return ZonedDateTime.parse(date + "[Europe/Kyiv]"); }
    private static ZonedDateTime utc(String date) { return Instant.parse(date).atZone(WidgetData.KYIV); }
    private static String fixture(String root, String name) throws Exception {
        return new String(Files.readAllBytes(Paths.get(root, name + ".json")), StandardCharsets.UTF_8);
    }
    private static WidgetData.Power power(String date, String... intervals) throws Exception {
        JSONObject json = new JSONObject().put("queue", 4).put("date", date);
        JSONArray values = new JSONArray();
        for (String interval : intervals) {
            String[] times = interval.split("/");
            values.put(new JSONObject().put("start", times[0]).put("end", times[1]));
        }
        return WidgetData.power(json.put("outages", values).toString());
    }
    private static void rejects(String json, boolean timetable) {
        try {
            if (timetable) WidgetData.timetable(json); else WidgetData.power(json);
        } catch (Exception invalid) { check(true, "rejected invalid input"); return; }
        throw new AssertionError("Accepted invalid input");
    }
    public static void main(String[] args) throws Exception {
        String scheduleJson = fixture(args[0], "schedule");
        WidgetData.Timetable table = WidgetData.timetable(scheduleJson);
        check(table.lessons.size() == 21, "all live lessons parsed");
        check(table.week(day("2026-08-30")) == 2, "negative rotation offset");
        check(table.week(day("2026-08-31")) == 1, "anchor Monday");
        check(table.week(day("2026-09-06")) == 1, "Sunday stays in same week");
        check(table.week(day("2026-09-07")) == 2, "Monday changes week");
        check(table.week(day("2026-12-31")) == table.week(day("2027-01-01")), "New Year does not reset rotation");
        check(table.week(day("2027-01-04")) != table.week(day("2027-01-03")), "rotation continues after New Year");

        long before = table.entries(day("2026-09-04")).stream().filter(e -> e.lesson.subject.contains("спротиву")).count();
        long after = table.entries(day("2026-10-02")).stream().filter(e -> e.lesson.subject.contains("спротиву")).count();
        check(before == 0 && after == 1, "current lessons obey validFrom");
        WidgetData.Entry baseRoom = table.entries(day("2026-10-02")).stream()
            .filter(e -> e.lesson.subject.contains("спротиву")).findFirst().orElse(null);
        check(after == 1 && baseRoom != null && baseRoom.location().equals("військова кафедра"), "base room remains for other dates");
        String[][] roomCases = {{"2026-11-13", "25"}, {"2026-11-27", "21"}, {"2026-12-11", "35"}, {"2026-12-25", "28"}};
        for (String[] roomCase : roomCases) {
            WidgetData.Entry ons = table.entries(day(roomCase[0])).stream()
                .filter(e -> e.lesson.subject.equals("Основи національного спротиву")).findFirst().orElse(null);
            check(ons != null, "ОНС is scheduled on " + roomCase[0]);
            check(ons.location().equals(roomCase[1]), "room " + roomCase[1] + " on " + roomCase[0]);
        }
        JSONObject limited = new JSONObject(scheduleJson);
        JSONObject lesson = new JSONObject(limited.getJSONArray("lessons").getJSONObject(0).toString());
        lesson.put("day", 4).put("weeks", new JSONArray("[1,2]"));
        lesson.put("validFrom", "2026-10-01").put("validUntil", "2026-10-08");
        limited.put("lessons", new JSONArray().put(lesson));
        WidgetData.Timetable bounded = WidgetData.timetable(limited.toString());
        check(bounded.entries(day("2026-09-24")).isEmpty(), "before validity");
        check(bounded.entries(day("2026-10-01")).size() == 1, "inclusive validFrom");
        check(bounded.entries(day("2026-10-08")).size() == 1, "inclusive validUntil");
        check(bounded.entries(day("2026-10-15")).isEmpty(), "after validity");

        WidgetData.Entry entry = table.entries(day("2026-10-02")).stream()
            .filter(e -> e.lesson.subject.contains("спротиву")).findFirst().orElseThrow();
        check(entry.active(local("2026-10-02T09:50:00+03:00")), "lesson begins inclusively");
        check(!entry.active(local("2026-10-02T11:10:00+03:00")), "lesson ends exclusively");
        check(!entry.active(local("2026-10-03T08:30:00+03:00")), "lesson is date-specific");
        WidgetData.Entry next = table.next(local("2026-11-07T12:00:00+02:00"));
        check(next != null && next.date.equals(day("2026-11-09")), "weekend finds Monday lesson");

        check(utc("2026-10-24T12:00:00Z").getOffset().getTotalSeconds() == 10800, "summer Kyiv offset");
        check(utc("2026-10-26T12:00:00Z").getOffset().getTotalSeconds() == 7200, "winter Kyiv offset");
        check(utc("2026-03-29T01:05:00Z").getHour() == 4, "spring clock jump");
        check(Duration.between(WidgetData.at(day("2026-10-25"), 0), WidgetData.at(day("2026-10-25"), 1440)).toHours() == 25,
            "24:00 on winter transition is next local midnight");
        check(Duration.between(WidgetData.at(day("2026-03-29"), 0), WidgetData.at(day("2026-03-29"), 1440)).toHours() == 23,
            "24:00 on summer transition is next local midnight");

        WidgetData.Power oneDay = power("2026-11-06", "08:00/09:30", "23:00/24:00");
        WidgetData.PowerDay current = oneDay.day(day("2026-11-06"));
        check(current.active(local("2026-11-06T08:00:00+02:00")) != null, "outage begins inclusively");
        check(current.active(local("2026-11-06T09:30:00+02:00")) == null, "outage ends exclusively");
        check(current.active(local("2026-11-06T23:59:00+02:00")) != null, "24:00 interval active late evening");
        check(current.active(local("2026-11-07T00:00:00+02:00")) == null, "previous date does not leak past midnight");
        check(current.total() == 150, "total wall-clock duration");
        check(current.next(local("2026-11-06T08:30:00+02:00")).start == 1380, "next outage excludes active outage");
        check(oneDay.day(day("2026-11-07")) == null, "unpublished tomorrow is absent");

        WidgetData.Power tomorrow = power("2026-11-07", "01:00/03:00");
        check(tomorrow.day(day("2026-11-06")) == null, "future-only feed cannot supply today's state");
        check(tomorrow.days.get(0).active(local("2026-11-06T01:30:00+02:00")) == null, "future outage is not active today");
        JSONObject multi = new JSONObject().put("schedules", new JSONArray()
            .put(new JSONObject(fixture(args[0], "power")))
            .put(new JSONObject().put("queue", 4).put("date", "2026-11-07").put("outages", new JSONArray())));
        WidgetData.Power combined = WidgetData.power(multi.toString());
        check(combined.day(day("2026-11-06")) != null && combined.day(day("2026-11-07")).outages.isEmpty(), "exact date selection in multi-day feed");
        WidgetData.Power live = WidgetData.power(fixture(args[0], "power"));
        check(live.day(day("2026-11-06")) != null && live.day(day("2026-11-06")).outages.size() == 5, "live power fixture including fifth interval");

        WidgetData.Power fallback = power("2026-10-25", "03:30/03:45");
        check(WidgetData.nextBoundary(utc("2026-10-25T00:10:00Z"), null, fallback).equals(Instant.parse("2026-10-25T00:30:00Z")),
            "first occurrence of repeated boundary");
        check(WidgetData.nextBoundary(utc("2026-10-25T00:50:00Z"), null, fallback).equals(Instant.parse("2026-10-25T01:00:00Z")),
            "refresh exactly at winter clock rollback");
        check(WidgetData.nextBoundary(utc("2026-10-25T01:10:00Z"), null, fallback).equals(Instant.parse("2026-10-25T01:30:00Z")),
            "second occurrence of repeated boundary");
        check(WidgetData.nextBoundary(local("2026-11-06T08:30:00+02:00"), null, oneDay).equals(Instant.parse("2026-11-06T07:30:00Z")), "end-of-outage tick");
        check(WidgetData.nextBoundary(local("2026-11-06T23:30:00+02:00"), null, oneDay).equals(Instant.parse("2026-11-06T22:00:00Z")), "local midnight tick");
        check(WidgetData.nextBoundary(local("2026-10-02T10:30:00+03:00"), table, null).equals(Instant.parse("2026-10-02T08:10:00Z")), "end-of-class tick");

        rejects("{\"queue\":3,\"date\":\"2026-11-06\",\"outages\":[]}", false);
        rejects("{\"queue\":4,\"date\":\"2026-11-06\",\"outages\":[{\"start\":\"08:00\",\"end\":\"10:00\"},{\"start\":\"09:00\",\"end\":\"11:00\"}]}", false);
        rejects("{\"queue\":4,\"date\":\"2026-11-06\",\"outages\":[{\"start\":\"24:00\",\"end\":\"24:00\"}]}", false);
        rejects(new JSONObject(scheduleJson).put("group", "other").toString(), true);
        rejects(new JSONObject(scheduleJson).put("periods", new JSONArray()).toString(), true);
        System.out.println("PASS: " + checks + " calendar and feed checks");
    }
}
