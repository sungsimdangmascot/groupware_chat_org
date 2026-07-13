package com.groupware.controller;

import java.security.Principal;

import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Controller;

import com.groupware.dto.ChatMessageDTO;
import com.groupware.security.CustomUserDetails;
import com.groupware.service.ChatService;

import lombok.RequiredArgsConstructor;

@Controller
@RequiredArgsConstructor
public class ChatWebSocketController {

    // STOMP로 들어온 텍스트를 검증·저장하는 서비스다.
    private final ChatService chatService;
    // DB 저장이 완료된 메시지를 같은 방 구독자에게 전달한다.
    private final SimpMessagingTemplate messagingTemplate;

    /**
     * 브라우저의 stompClient.publish('/app/chat/{roomId}') 요청을 받는다.
     * 클라이언트가 보낸 senderId는 신뢰하지 않고, 로그인 Principal의 사용자 ID만 사용한다.
     */
    @MessageMapping("/chat/{roomId}")
    public void sendMessage(@DestinationVariable int roomId, ChatMessageDTO request, Principal principal) {
        int employeeId = currentUser(principal).getEmployeeDTO().getEmployeeId();
        ChatMessageDTO savedMessage = chatService.saveTextMessage(roomId, employeeId, request.getContent());
        messagingTemplate.convertAndSend("/topic/room/" + roomId, savedMessage);
    }

    // WebSocket 연결에도 HTTP 로그인 세션의 Spring Security Principal이 전달된다.
    private CustomUserDetails currentUser(Principal principal) {
        if (!(principal instanceof Authentication authentication)
                || !(authentication.getPrincipal() instanceof CustomUserDetails user)) {
            throw new IllegalStateException("로그인 정보가 없습니다.");
        }
        return user;
    }
}
