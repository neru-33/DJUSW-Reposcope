package com.djusw.api.security;

import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/admin/operators")
class OperatorAccountController {
    private final CurrentUserService users;
    private final OperatorAccountService accounts;

    OperatorAccountController(CurrentUserService users, OperatorAccountService accounts) {
        this.users = users;
        this.accounts = accounts;
    }

    @GetMapping
    OperatorAccountService.Page list(@RequestParam(defaultValue = "1") int page,
                                     @RequestParam(defaultValue = "50") int size) {
        requireSuperAdmin();
        return accounts.list(page, size);
    }

    @PostMapping
    ResponseEntity<OperatorAccountService.TemporaryPassword> issue(@RequestBody Map<String, JsonNode> body) {
        var issued = accounts.issue(requireSuperAdmin(), body);
        return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore()).body(issued);
    }

    @PatchMapping("/{id}")
    OperatorAccountService.Operator update(@PathVariable long id, @RequestBody Map<String, JsonNode> body) {
        return accounts.update(requireSuperAdmin(), id, body);
    }

    @PostMapping("/{id}/reset-password")
    ResponseEntity<OperatorAccountService.TemporaryPassword> resetPassword(@PathVariable long id) {
        var issued = accounts.resetPassword(requireSuperAdmin(), id);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(issued);
    }

    @PostMapping("/{id}/reset-otp")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void resetOtp(@PathVariable long id) {
        accounts.resetOtp(requireSuperAdmin(), id);
    }

    private long requireSuperAdmin() {
        return users.requireRole(CurrentUser.Role.SUPER_ADMIN).id();
    }
}
