package com.groupware.dto;

import java.util.List;

import lombok.Data;

@Data
public class ChatRoomDTO {
	// CHAT_ROOM의 기본 식별자와 방 유형(DM/GROUP)이다.
	private int roomId;
	private String roomType;
	// GROUP 방만 값이 있고 DM 방은 NULL
	private String roomName;
	// DB 조회 시 DATE_FORMAT으로 문자열로 바꿔 화면에 전달한다.
	private String createdAt;
	// 방 목록에서 마지막 대화 미리보기와 시간을 표시하기 위한 JOIN 결과다.
	private String lastMessage;
	private String lastMessageType;
	private String lastSentAt;
	// 현재 로그인 사용자가 아직 읽지 않은 상대방 메시지 수다.
	private int unreadCount;
	// 새 방/초대 요청에서만 사용하는 선택된 직원 ID 목록이다.
	private List<Integer> employeeIds;
	// Service가 별도 조회해 채우는 실제 방 참여자 목록이다.
	private List<EmployeeDTO> members;
}
