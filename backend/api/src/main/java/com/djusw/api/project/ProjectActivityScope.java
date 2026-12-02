package com.djusw.api.project;

import com.djusw.api.error.ApiException;
import com.djusw.api.security.CurrentUser;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.time.temporal.TemporalAdjusters;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
class ProjectActivityScope {
    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    private final ProjectService projects;
    private final String capstone;
    private final String ingest;

    ProjectActivityScope(ProjectService projects, @Value("${spring.flyway.default-schema}") String schema,
                         @Value("${app.ingest-schema}") String ingestSchema) {
        if (ingestSchema.isBlank()) ingestSchema = "public";
        if (!schema.matches("[A-Za-z_][A-Za-z0-9_]{0,62}")
                || !ingestSchema.matches("[A-Za-z_][A-Za-z0-9_]{0,62}"))
            throw new IllegalArgumentException("Invalid database schema");
        this.projects = projects;
        capstone = "\"" + schema + "\".";
        ingest = "\"" + ingestSchema + "\".";
    }

    void requireReadableProject(CurrentUser user, long projectId) {
        projects.requireReadableProject(user, projectId, true);
    }

    String fromActivities() {
        return " FROM " + ingest + "activities a ";
    }

    String repoJoin() {
        return " JOIN " + ingest + "repos r ON r.repo_id = a.repo_id ";
    }

    String repoCondition() {
        return repoCondition(":projectId", "a.occurred_at");
    }

    /** 프로젝트에 연결된 저장소의 활동만 남긴다. 해제한 저장소는 기준 시각이 해제 시각 이하인 활동만 남긴다. */
    String repoCondition(String projectId, String timeColumn) {
        return """
                EXISTS (SELECT 1 FROM %sproject_repos pr
                        WHERE pr.project_id = %s AND pr.github_repo_id = a.repo_id
                          AND (pr.unlinked_at IS NULL OR %s <= pr.unlinked_at))
                """.formatted(capstone, projectId, timeColumn);
    }

    static LocalDate weekStart(LocalDate date) {
        return date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
    }

    static LocalDate currentWeek(Clock clock) {
        return weekStart(LocalDate.ofInstant(clock.instant(), SEOUL));
    }

    String actorMemberJoin() {
        return """
                LEFT JOIN (
                    SELECT u.id AS user_id, u.github_id, u.name, u.login
                    FROM %sproject_members pm JOIN %susers u ON u.id = pm.user_id
                    WHERE pm.project_id = :projectId
                ) actor_member ON actor_member.github_id = a.actor_github_id
                """.formatted(capstone, ingest);
    }

    String currentMembers() {
        return """
                SELECT u.id AS user_id, u.name, u.login
                FROM %sproject_members pm JOIN %susers u ON u.id = pm.user_id
                WHERE pm.project_id = :projectId AND pm.removed_at IS NULL
                """.formatted(capstone, ingest);
    }

    static DateRange dateRange(String from, String to) {
        LocalDate start = parseDate(from);
        LocalDate end = parseDate(to);
        if (start != null && end != null && start.isAfter(end)) throw invalidDateRange();
        return new DateRange(start == null ? null : utcStartOfDay(start),
                end == null ? null : utcStartOfDay(end.plusDays(1)));
    }

    private static LocalDate parseDate(String value) {
        if (value == null) return null;
        if (!value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) throw invalidDateRange();
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException exception) {
            throw invalidDateRange();
        }
    }

    static OffsetDateTime utcStartOfDay(LocalDate date) {
        return date.atStartOfDay(SEOUL).toInstant().atOffset(ZoneOffset.UTC);
    }

    private static ApiException invalidDateRange() {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_request", "조회 기간을 확인하세요.");
    }

    record DateRange(OffsetDateTime fromInclusive, OffsetDateTime toExclusive) {}
}
