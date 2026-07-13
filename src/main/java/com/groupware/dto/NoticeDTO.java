package com.groupware.dto;

import lombok.Data;

@Data
public class NoticeDTO {
	// NOTICE 테이블의 공지 번호와 작성자 직원 번호다.
	private int noticeId;
	private int writerId;
	// 목록/상세에서 보여 줄 작성자 이름은 EMPLOYEE 조인 결과다.
	private String writerName;
	// 작성/수정 모달에서 전달받아 NOTICE에 저장하는 제목·본문·고정 여부다.
	private String noticeTitle;
	private String noticeContent;
	private boolean pinned;
	// 상세 진입 때 증가하는 조회수와 DB가 기록한 생성/수정 시각이다.
	private int viewCount;
	private String createdAt;
	private String updatedAt;
}
