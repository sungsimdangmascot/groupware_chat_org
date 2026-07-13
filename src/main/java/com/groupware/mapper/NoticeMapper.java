package com.groupware.mapper;

import java.util.List;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.groupware.dto.NoticeDTO;

@Mapper
public interface NoticeMapper {
    /** 제목 또는 본문 키워드로 검색하며, 고정 공지는 SQL 정렬에서 먼저 온다. */
    List<NoticeDTO> findNotices(@Param("keyword") String keyword);

    /** 작성자 이름을 조인한 공지 상세 행 하나를 조회한다. */
    NoticeDTO findNoticeById(int noticeId);

    /** 상세 진입 시 조회수만 원자적으로 1 증가시킨다. */
    int increaseViewCount(int noticeId);

    /** 생성된 NOTICE_ID는 useGeneratedKeys로 NoticeDTO.noticeId에 되돌아온다. */
    int insertNotice(NoticeDTO notice);

    /** 제목, 본문, 고정 상태와 수정 시각을 갱신한다. */
    int updateNotice(NoticeDTO notice);

    /** 공지 한 건을 삭제한다. 권한과 존재 여부는 Service에서 선검사한다. */
    int deleteNotice(int noticeId);
}
