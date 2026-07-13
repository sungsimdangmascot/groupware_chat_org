package com.groupware.controller;

import java.security.Principal;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import com.groupware.dto.EmployeeDTO;
import com.groupware.dto.NoticeDTO;
import com.groupware.security.CustomUserDetails;
import com.groupware.service.NoticeService;

import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/notices")
@RequiredArgsConstructor
public class NoticeApiController {

    // 공지의 권한, 입력 검증, 조회수 증가, DB 저장은 Service에서 일관되게 처리한다.
    private final NoticeService noticeService;

    /** 제목·본문 키워드 검색을 포함한 공지 목록 API다. */
    @GetMapping
    public List<NoticeDTO> notices(@RequestParam(required = false) String keyword) {
        return noticeService.getNotices(keyword);
    }

    /** 상세 조회 시 Service가 조회수를 1 증가시킨 후 최신 데이터를 반환한다. */
    @GetMapping("/{noticeId}")
    public NoticeDTO notice(@PathVariable int noticeId) {
        return noticeService.getNotice(noticeId);
    }

    /** 관리자만 JSON 본문을 NOTICE 테이블의 새 행으로 저장할 수 있다. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public NoticeDTO create(@RequestBody NoticeDTO request, Principal principal) {
        return noticeService.createNotice(request, currentEmployee(principal));
    }

    /** 관리자만 기존 공지의 제목·본문·고정 여부를 수정할 수 있다. */
    @PutMapping("/{noticeId}")
    public NoticeDTO update(@PathVariable int noticeId, @RequestBody NoticeDTO request, Principal principal) {
        return noticeService.updateNotice(noticeId, request, currentEmployee(principal));
    }

    /** 관리자만 공지 행을 삭제할 수 있으며 성공 시 본문 없이 204를 반환한다. */
    @DeleteMapping("/{noticeId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable int noticeId, Principal principal) {
        noticeService.deleteNotice(noticeId, currentEmployee(principal));
    }

    // Principal에 든 로그인 사용자 정보를 꺼낸다. 이 값으로 관리자 권한을 서버에서 판별한다.
    private EmployeeDTO currentEmployee(Principal principal) {
        if (principal instanceof Authentication authentication
                && authentication.getPrincipal() instanceof CustomUserDetails user) {
            return user.getEmployeeDTO();
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인 정보가 없습니다.");
    }
}
