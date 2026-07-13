package com.groupware.service;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.groupware.dto.EmployeeDTO;
import com.groupware.dto.NoticeDTO;
import com.groupware.mapper.NoticeMapper;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class NoticeService {

    // NOTICE 관련 SQL만 담당하는 MyBatis Mapper다.
    private final NoticeMapper noticeMapper;

    /** 검색어 앞뒤 공백을 제거하고, 빈 검색어는 전체 목록 조회로 처리한다. */
    public List<NoticeDTO> getNotices(String keyword) {
        String normalizedKeyword = keyword == null ? null : keyword.trim();
        return noticeMapper.findNotices(normalizedKeyword == null || normalizedKeyword.isEmpty() ? null : normalizedKeyword);
    }

    /** 상세 모달을 열면 조회수를 증가시키고, 증가된 최신 행을 다시 읽어 반환한다. */
    @Transactional
    public NoticeDTO getNotice(int noticeId) {
        requireNotice(noticeId);
        noticeMapper.increaseViewCount(noticeId);
        return requireNotice(noticeId);
    }

    /** 관리자 검증과 제목/본문 검증 후 로그인 사용자를 작성자로 지정해 공지를 저장한다. */
    @Transactional
    public NoticeDTO createNotice(NoticeDTO request, EmployeeDTO employee) {
        requireAdmin(employee);
        validateContent(request);
        request.setWriterId(employee.getEmployeeId());
        noticeMapper.insertNotice(request);
        return requireNotice(request.getNoticeId());
    }

    /** 존재하는 공지에 대해서만 관리자 수정과 입력값 정리를 수행한다. */
    @Transactional
    public NoticeDTO updateNotice(int noticeId, NoticeDTO request, EmployeeDTO employee) {
        requireAdmin(employee);
        validateContent(request);
        requireNotice(noticeId);
        request.setNoticeId(noticeId);
        noticeMapper.updateNotice(request);
        return requireNotice(noticeId);
    }

    /** 관리자만 삭제할 수 있으며, 없는 번호는 404로 처리한다. */
    @Transactional
    public void deleteNotice(int noticeId, EmployeeDTO employee) {
        requireAdmin(employee);
        requireNotice(noticeId);
        noticeMapper.deleteNotice(noticeId);
    }

    // 조회·수정·삭제의 공통 존재 검사다.
    private NoticeDTO requireNotice(int noticeId) {
        NoticeDTO notice = noticeMapper.findNoticeById(noticeId);
        if (notice == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "존재하지 않는 공지사항입니다.");
        }
        return notice;
    }

    // 화면에서 버튼을 숨겨도 우회 요청이 가능하므로 서버에서 ADMIN 권한을 반드시 다시 검사한다.
    private void requireAdmin(EmployeeDTO employee) {
        if (!"ADMIN".equals(employee.getEmployeeRole())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "관리자만 공지사항을 관리할 수 있습니다.");
        }
    }

    // 브라우저 required 속성만 믿지 않고 서버에서도 제목 길이와 본문 공백을 검증한다.
    private void validateContent(NoticeDTO notice) {
        String title = notice.getNoticeTitle() == null ? "" : notice.getNoticeTitle().trim();
        String content = notice.getNoticeContent() == null ? "" : notice.getNoticeContent().trim();
        if (title.isEmpty() || title.length() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "제목은 1자 이상 200자 이하로 입력해주세요.");
        }
        if (content.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "공지 내용을 입력해주세요.");
        }
        notice.setNoticeTitle(title);
        notice.setNoticeContent(content);
    }
}
