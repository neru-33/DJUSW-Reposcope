package com.djusw.api.project;

import com.djusw.api.error.ApiException;
import com.djusw.api.security.CurrentUser;
import java.time.Instant;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class ProjectRepoService {
    static final String COLLECT_STATUS = """
            CASE WHEN j.status = 'PENDING' THEN 'BACKFILLING'
                 WHEN r.status = 'UNLINKED' THEN 'UNLINKED'
                 ELSE 'COLLECTING' END AS collect_status""";

    private final JdbcTemplate jdbc;
    private final ProjectService projects;
    private final String projectRepos, repos, backfillJobs, activities, readmes;
    private final String candidateQuery;
    private final String installUrl;

    ProjectRepoService(JdbcTemplate jdbc, ProjectService projects,
                       @Value("${spring.flyway.default-schema}") String schema,
                       @Value("${app.ingest-schema}") String ingestSchema,
                       @Value("${app.github.install-url}") String installUrl) {
        if (ingestSchema.isBlank()) ingestSchema = "public";
        if (!schema.matches("[A-Za-z_][A-Za-z0-9_]{0,62}")
                || !ingestSchema.matches("[A-Za-z_][A-Za-z0-9_]{0,62}"))
            throw new IllegalArgumentException("Invalid database schema");
        this.jdbc = jdbc;
        this.projects = projects;
        this.installUrl = installUrl;
        String ingest = "\"" + ingestSchema + "\".";
        projectRepos = "\"" + schema + "\".project_repos";
        repos = ingest + "repos";
        backfillJobs = ingest + "backfill_jobs";
        activities = ingest + "activities";
        readmes = ingest + "repo_readmes";
        candidateQuery = " FROM " + repos + " r JOIN " + ingest + "installations i ON i.installation_id = r.installation_id"
                + " JOIN " + ingest + "user_repos ur ON ur.repo_id = r.repo_id"
                + " WHERE ur.user_id = ? AND r.status = 'LINKED' AND i.status = 'ACTIVE'";
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Items list(CurrentUser user, long projectId) {
        projects.requireReadableProject(user, projectId, false);
        var items = jdbc.query("SELECT r.repo_id, r.full_name, r.is_private, pr.is_primary, pr.linked_at, "
                        + COLLECT_STATUS + ", (SELECT max(a.occurred_at) FROM " + activities
                        + " a WHERE a.repo_id = r.repo_id) AS last_activity_at FROM " + projectRepos
                        + " pr JOIN " + repos + " r ON r.repo_id = pr.github_repo_id LEFT JOIN " + backfillJobs
                        + " j ON j.repo_id = r.repo_id WHERE pr.project_id = ? AND pr.unlinked_at IS NULL"
                        + " ORDER BY pr.linked_at, pr.id",
                (rs, row) -> {
                    var lastActivity = rs.getTimestamp("last_activity_at");
                    return new Item(rs.getLong("repo_id"), rs.getString("full_name"), rs.getBoolean("is_private"),
                            rs.getBoolean("is_primary"), rs.getString("collect_status"),
                            lastActivity == null ? null : lastActivity.toInstant(),
                            rs.getTimestamp("linked_at").toInstant());
                }, projectId);
        return new Items(items);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Candidates candidates(CurrentUser user, long projectId) {
        projects.requireProjectManager(user, projectId);
        var items = jdbc.query("SELECT r.repo_id, r.full_name, r.is_private" + candidateQuery
                        + " AND NOT EXISTS (SELECT 1 FROM " + projectRepos
                        + " WHERE github_repo_id = r.repo_id AND unlinked_at IS NULL) ORDER BY r.full_name, r.repo_id",
                (rs, row) -> new Candidate(rs.getLong("repo_id"), rs.getString("full_name"),
                        rs.getBoolean("is_private")), user.id());
        return new Candidates(installUrl, items);
    }

    @Transactional
    public void link(CurrentUser user, long projectId, long repoId) {
        projects.lockEditableProject(user, projectId);
        if (Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM " + projectRepos
                        + " WHERE github_repo_id = ? AND unlinked_at IS NULL)", Boolean.class, repoId)))
            throw alreadyLinked();

        int inserted;
        try {
            inserted = jdbc.update("INSERT INTO " + projectRepos
                            + " (project_id, github_repo_id, linked_by, linked_at, is_primary)"
                            + " SELECT ?, r.repo_id, ?, clock_timestamp(), NOT EXISTS (SELECT 1 FROM " + projectRepos
                            + " WHERE project_id = ? AND unlinked_at IS NULL)"
                            + candidateQuery + " AND r.repo_id = ?",
                    projectId, user.id(), projectId, user.id(), repoId);
        } catch (DuplicateKeyException exception) {
            throw alreadyLinked();
        }
        if (inserted == 0)
            throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "연결할 수 있는 저장소가 아닙니다.");
        audit(user, "PROJECT_REPO_LINK", projectId, repoId);
    }

    @Transactional
    public void setPrimary(CurrentUser user, long projectId, long repoId) {
        projects.lockEditableProject(user, projectId);
        if (isPrimary(projectId, repoId)) return;
        jdbc.update("UPDATE " + projectRepos + " SET is_primary = false"
                + " WHERE project_id = ? AND unlinked_at IS NULL AND is_primary", projectId);
        jdbc.update("UPDATE " + projectRepos + " SET is_primary = true"
                + " WHERE project_id = ? AND github_repo_id = ? AND unlinked_at IS NULL", projectId, repoId);
        audit(user, "PROJECT_REPO_PRIMARY", projectId, repoId);
    }

    @Transactional
    public void unlink(CurrentUser user, long projectId, long repoId) {
        projects.lockEditableProject(user, projectId);
        var removed = jdbc.query("UPDATE " + projectRepos + " SET unlinked_at = clock_timestamp()"
                        + " WHERE project_id = ? AND github_repo_id = ? AND unlinked_at IS NULL RETURNING is_primary",
                (rs, row) -> rs.getBoolean("is_primary"), projectId, repoId);
        if (removed.isEmpty()) throw repoNotFound();
        if (removed.getFirst()) {
            jdbc.update("UPDATE " + projectRepos + " SET is_primary = true WHERE id = (SELECT id FROM "
                    + projectRepos + " WHERE project_id = ? AND unlinked_at IS NULL ORDER BY linked_at, id LIMIT 1)",
                    projectId);
        }
        audit(user, "PROJECT_REPO_UNLINK", projectId, repoId);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Readme readme(CurrentUser user, long projectId) {
        projects.requireReadableProject(user, projectId, true);
        var rows = jdbc.<Readme>query("SELECT r.full_name, r.is_private, m.path, m.content FROM " + projectRepos
                        + " pr LEFT JOIN " + repos + " r ON r.repo_id = pr.github_repo_id LEFT JOIN " + readmes
                        + " m ON m.repo_id = r.repo_id WHERE pr.project_id = ? AND pr.unlinked_at IS NULL AND pr.is_primary",
                (rs, row) -> {
                    String path = rs.getString("path");
                    if (path == null) return new UnavailableReadme(false, "NOT_FOUND");
                    String name = rs.getString("full_name");
                    return new AvailableReadme(true, name, rs.getBoolean("is_private"), path,
                            "https://github.com/" + name + "#readme", rs.getString("content"));
                }, projectId);
        return rows.isEmpty() ? new UnavailableReadme(false, "NO_PRIMARY_REPO") : rows.getFirst();
    }

    private boolean isPrimary(long projectId, long repoId) {
        var rows = jdbc.query("SELECT is_primary FROM " + projectRepos
                        + " WHERE project_id = ? AND github_repo_id = ? AND unlinked_at IS NULL",
                (rs, row) -> rs.getBoolean("is_primary"), projectId, repoId);
        if (rows.isEmpty()) throw repoNotFound();
        return rows.getFirst();
    }

    private void audit(CurrentUser user, String action, long projectId, long repoId) {
        projects.auditOperator(user, action, "project:" + projectId + "/repo:" + repoId);
    }

    private static ApiException alreadyLinked() {
        return new ApiException(HttpStatus.CONFLICT, "repo_already_linked", "이미 연결된 저장소입니다.");
    }

    private static ApiException repoNotFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "not_found", "연결된 저장소를 찾을 수 없습니다.");
    }

    record Item(long repo_id, String full_name, boolean is_private, boolean is_primary, String collect_status,
                Instant last_activity_at, Instant linked_at) {}
    record Items(List<Item> items) {}
    record Candidate(long repo_id, String full_name, boolean is_private) {}
    record Candidates(String install_url, List<Candidate> items) {}
    interface Readme {}
    record AvailableReadme(boolean available, String repo_full_name, boolean is_private, String path,
                           String html_url, String markdown) implements Readme {}
    record UnavailableReadme(boolean available, String reason) implements Readme {}
}
