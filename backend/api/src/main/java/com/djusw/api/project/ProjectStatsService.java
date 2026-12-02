package com.djusw.api.project;

import com.djusw.api.security.CurrentUser;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class ProjectStatsService {
    private static final String COUNTS = """
            count(*) FILTER (WHERE a.kind = 'COMMIT') AS commits,
            count(*) FILTER (WHERE a.kind = 'PR') AS pull_requests,
            count(*) FILTER (WHERE a.kind = 'ISSUE') AS issues,
            count(*) FILTER (WHERE a.kind = 'REVIEW') AS reviews
            """;

    private final NamedParameterJdbcTemplate jdbc;
    private final ProjectActivityScope scope;
    private final Clock clock;

    ProjectStatsService(NamedParameterJdbcTemplate jdbc, ProjectActivityScope scope, Clock clock) {
        this.jdbc = jdbc;
        this.scope = scope;
        this.clock = clock;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Stats stats(CurrentUser user, long projectId, String from, String to) {
        scope.requireReadableProject(user, projectId);
        var dates = ProjectActivityScope.dateRange(from, to);
        var params = new MapSqlParameterSource("projectId", projectId)
                .addValue("fromInclusive", dates.fromInclusive())
                .addValue("toExclusive", dates.toExclusive());
        String occurred = scope.repoCondition() + range(dates, "a.occurred_at");
        String merged = " a.kind = 'PR' AND a.merged_at IS NOT NULL AND "
                + scope.repoCondition(":projectId", "a.merged_at") + range(dates, "a.merged_at");

        var summaryRow = jdbc.queryForMap("SELECT " + COUNTS
                + ", count(*) FILTER (WHERE a.kind = 'PR' AND a.state = 'open') AS open_pull_requests,"
                + " max(a.occurred_at) AS last_activity_at, min(a.occurred_at) AS first_activity_at"
                + scope.fromActivities() + " WHERE " + occurred, params);
        var mergedRow = jdbc.queryForMap("SELECT count(*) AS merged, min(a.merged_at) AS first_merged_at"
                + scope.fromActivities() + " WHERE " + merged, params);
        long mergedCount = number(mergedRow.get("merged"));
        var summary = new Summary(number(summaryRow.get("commits")), number(summaryRow.get("pull_requests")),
                number(summaryRow.get("issues")), number(summaryRow.get("reviews")),
                number(summaryRow.get("open_pull_requests")), mergedCount, instant(summaryRow.get("last_activity_at")));

        var weekly = weekly(dates, params, occurred, merged,
                earliest(instant(summaryRow.get("first_activity_at")), instant(mergedRow.get("first_merged_at"))));
        var byActor = jdbc.query("SELECT actor_member.user_id, actor_member.name, actor_member.login, " + COUNTS
                + scope.fromActivities() + scope.actorMemberJoin() + " WHERE " + occurred
                + " GROUP BY actor_member.user_id, actor_member.name, actor_member.login", params,
                (rs, row) -> new Member(rs.getObject("user_id", Long.class), rs.getString("name"), rs.getString("login"),
                        rs.getLong("pull_requests"), rs.getLong("reviews"), rs.getLong("issues"), rs.getLong("commits")));
        return new Stats(summary, weekly, members(params, byActor), unlinked(byActor));
    }

    private List<Week> weekly(ProjectActivityScope.DateRange dates, MapSqlParameterSource params, String occurred,
                              String merged, Instant firstActivity) {
        LocalDate thisWeek = ProjectActivityScope.currentWeek(clock);
        LocalDate first;
        if (dates.fromInclusive() != null) first = ProjectActivityScope.weekStart(seoulDate(dates.fromInclusive()));
        else if (firstActivity != null) first = ProjectActivityScope.weekStart(LocalDate.ofInstant(firstActivity, ProjectActivityScope.SEOUL));
        else return List.of();
        LocalDate last = thisWeek;
        if (dates.toExclusive() != null) {
            LocalDate toWeek = ProjectActivityScope.weekStart(seoulDate(dates.toExclusive()).minusDays(1));
            if (toWeek.isBefore(last)) last = toWeek;
        }
        if (first.isAfter(last)) return List.of();

        Map<LocalDate, long[]> counts = new LinkedHashMap<>();
        for (LocalDate week = first; !week.isAfter(last); week = week.plusWeeks(1)) counts.put(week, new long[5]);
        jdbc.query("SELECT " + week("a.occurred_at") + " AS week_start, " + COUNTS + scope.fromActivities()
                + " WHERE " + occurred + " GROUP BY 1", params, rs -> {
            long[] values = counts.get(rs.getObject("week_start", LocalDate.class));
            if (values == null) return;
            values[0] = rs.getLong("commits");
            values[1] = rs.getLong("pull_requests");
            values[3] = rs.getLong("issues");
            values[4] = rs.getLong("reviews");
        });
        jdbc.query("SELECT " + week("a.merged_at") + " AS week_start, count(*) AS merged" + scope.fromActivities()
                + " WHERE " + merged + " GROUP BY 1", params, rs -> {
            long[] values = counts.get(rs.getObject("week_start", LocalDate.class));
            if (values != null) values[2] = rs.getLong("merged");
        });
        var weeks = new ArrayList<Week>(counts.size());
        counts.forEach((week, v) -> weeks.add(new Week(week, v[0], v[1], v[2], v[3], v[4])));
        return weeks;
    }

    private List<Member> members(MapSqlParameterSource params, List<Member> byActor) {
        Map<Long, Member> members = new HashMap<>();
        for (Member m : jdbc.query(scope.currentMembers(), params, (rs, row) ->
                new Member(rs.getLong("user_id"), rs.getString("name"), rs.getString("login"), 0, 0, 0, 0))) {
            members.put(m.user_id(), m);
        }
        for (Member m : byActor) if (m.user_id() != null) members.put(m.user_id(), m);
        return members.values().stream()
                .sorted(Comparator.comparing(Member::name, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(Member::user_id))
                .toList();
    }

    private static Unlinked unlinked(List<Member> byActor) {
        return byActor.stream().filter(m -> m.user_id() == null).findFirst()
                .map(m -> new Unlinked(m.pull_requests(), m.reviews(), m.issues(), m.commits()))
                .orElse(new Unlinked(0, 0, 0, 0));
    }

    private static String range(ProjectActivityScope.DateRange dates, String column) {
        String sql = "";
        if (dates.fromInclusive() != null) sql += " AND " + column + " >= :fromInclusive";
        if (dates.toExclusive() != null) sql += " AND " + column + " < :toExclusive";
        return sql;
    }

    private static String week(String column) {
        return "CAST(date_trunc('week', " + column + " AT TIME ZONE 'Asia/Seoul') AS date)";
    }

    private static LocalDate seoulDate(OffsetDateTime at) {
        return LocalDate.ofInstant(at.toInstant(), ProjectActivityScope.SEOUL);
    }

    private static Instant earliest(Instant a, Instant b) {
        if (a == null) return b;
        if (b == null) return a;
        return a.isBefore(b) ? a : b;
    }

    private static long number(Object value) {
        return ((Number) value).longValue();
    }

    private static Instant instant(Object value) {
        if (value == null) return null;
        if (value instanceof Timestamp timestamp) return timestamp.toInstant();
        if (value instanceof OffsetDateTime offset) return offset.toInstant();
        throw new IllegalStateException("Unexpected timestamp type: " + value.getClass());
    }

    record Stats(Summary summary, List<Week> weekly, List<Member> members, Unlinked unlinked_actors) {}

    record Summary(long commits, long pull_requests, long issues, long reviews, long open_pull_requests,
                   long merged_pull_requests, Instant last_activity_at) {}

    record Week(LocalDate week_start, long commits, long pull_requests, long merged_pull_requests, long issues,
                long reviews) {}

    record Member(Long user_id, String name, String login, long pull_requests, long reviews, long issues,
                  long commits) {}

    record Unlinked(long pull_requests, long reviews, long issues, long commits) {}
}
