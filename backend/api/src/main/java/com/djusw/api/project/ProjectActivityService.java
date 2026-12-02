package com.djusw.api.project;

import com.djusw.api.error.ApiException;
import com.djusw.api.security.CurrentUser;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class ProjectActivityService {
    private static final Set<String> KINDS = Set.of("COMMIT", "PR", "ISSUE", "REVIEW");

    private final NamedParameterJdbcTemplate jdbc;
    private final ProjectActivityScope scope;

    ProjectActivityService(NamedParameterJdbcTemplate jdbc, ProjectActivityScope scope) {
        this.jdbc = jdbc;
        this.scope = scope;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Page list(CurrentUser user, long projectId, String from, String to, String kind, String actor, Long repoId,
                     int page, int size) {
        scope.requireReadableProject(user, projectId);
        if (page < 1 || size < 1 || size > 50 || (kind != null && !KINDS.contains(kind))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_request", "조회 조건을 확인하세요.");
        }

        var dates = ProjectActivityScope.dateRange(from, to);
        var filters = new StringBuilder(" WHERE ").append(scope.repoCondition());
        var params = new MapSqlParameterSource("projectId", projectId);
        if (dates.fromInclusive() != null) {
            filters.append(" AND a.occurred_at >= :fromInclusive");
            params.addValue("fromInclusive", dates.fromInclusive());
        }
        if (dates.toExclusive() != null) {
            filters.append(" AND a.occurred_at < :toExclusive");
            params.addValue("toExclusive", dates.toExclusive());
        }
        if (kind != null) {
            filters.append(" AND a.kind = :kind");
            params.addValue("kind", kind);
        }
        if (actor != null) {
            filters.append(" AND a.actor_login = :actor");
            params.addValue("actor", actor);
        }
        if (repoId != null) {
            filters.append(" AND a.repo_id = :repoId");
            params.addValue("repoId", repoId);
        }

        long total = jdbc.queryForObject("SELECT count(*)" + scope.fromActivities() + filters, params, Long.class);
        params.addValue("size", size).addValue("offset", (long) (page - 1) * size);
        String sql = """
                SELECT a.id, a.kind, a.ref, a.parent_ref, a.title, a.state, a.actor_login,
                       actor_member.name AS actor_name, r.full_name AS repo_full_name, a.occurred_at, a.merged_at, a.url
                """ + scope.fromActivities() + scope.repoJoin() + scope.actorMemberJoin() + filters
                + " ORDER BY a.occurred_at DESC, a.id DESC LIMIT :size OFFSET :offset";
        var items = jdbc.query(sql, params, (rs, row) -> {
            var mergedAt = rs.getTimestamp("merged_at");
            return new Item(rs.getLong("id"), rs.getString("kind"), rs.getString("ref"), rs.getString("parent_ref"),
                    rs.getString("title"), rs.getString("state"), rs.getString("actor_login"),
                    rs.getString("actor_name"), rs.getString("repo_full_name"),
                    rs.getTimestamp("occurred_at").toInstant(), mergedAt == null ? null : mergedAt.toInstant(),
                    rs.getString("url"));
        });
        return new Page(items, page, size, total);
    }

    record Page(List<Item> items, int page, int size, long total) {}

    record Item(long id, String kind, String ref, String parent_ref, String title, String state, String actor_login,
                String actor_name, String repo_full_name, Instant occurred_at, Instant merged_at, String url) {}
}
