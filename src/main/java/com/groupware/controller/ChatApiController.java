package com.groupware.controller;

import java.io.IOException;
import java.net.URLConnection;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.Principal;
import java.util.List;
import java.util.Map;

import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.groupware.dto.ChatAttachmentDTO;
import com.groupware.dto.ChatMessageDTO;
import com.groupware.dto.ChatRoomDTO;
import com.groupware.dto.EmployeeDTO;
import com.groupware.security.CustomUserDetails;
import com.groupware.service.ChatService;

import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/chat")
@RequiredArgsConstructor
public class ChatApiController {

    // HTTP 요청을 실제 업무 규칙과 DB 처리로 넘기는 서비스 계층이다.
    private final ChatService chatService;
    // REST로 저장한 파일·읽음 결과도 실시간으로 알리기 위해 STOMP 브로커를 사용한다.
    private final SimpMessagingTemplate messagingTemplate;

    /** 로그인 세션의 사용자 정보를 화면 헤더와 권한 분기에 제공한다. */
    @GetMapping("/me")
    public EmployeeDTO me(Principal principal) {
        return currentUser(principal).getEmployeeDTO();
    }

    /** 새 대화/초대 모달에 표시할 재직 중인 직원 목록을 반환한다. */
    @GetMapping("/employees")
    public List<EmployeeDTO> employees() {
        return chatService.getActiveEmployees();
    }

    /** 현재 사용자가 참여한 방 목록과 마지막 메시지·미읽음 수를 조회한다. */
    @GetMapping("/rooms")
    public List<ChatRoomDTO> rooms(Principal principal) {
        return chatService.getRooms(currentEmployeeId(principal));
    }

    /** 방에 들어갈 때 방의 유형·이름·참여자 정보를 조회한다. */
    @GetMapping("/rooms/{roomId}")
    public ChatRoomDTO room(@PathVariable int roomId, Principal principal) {
        return chatService.getRoom(roomId, currentEmployeeId(principal));
    }

    /** 선택한 직원들과 개인방 또는 그룹방을 만들고, 이미 있는 1:1 방은 재사용한다. */
    @PostMapping("/rooms")
    public ChatRoomDTO createRoom(@RequestBody ChatRoomDTO request, Principal principal) {
        return chatService.createRoom(currentEmployeeId(principal), request.getEmployeeIds());
    }

    /** 참여자만 해당 방의 전체 메시지와 각 메시지의 미열람 인원 수를 조회할 수 있다. */
    @GetMapping("/rooms/{roomId}/messages")
    public List<ChatMessageDTO> messages(@PathVariable int roomId, Principal principal) {
        return chatService.getMessages(roomId, currentEmployeeId(principal));
    }

    /**
     * 현재 방의 마지막 메시지까지 읽은 것으로 DB에 기록하고,
     * 같은 방을 보고 있는 다른 사용자에게 READ_STATUS 이벤트를 방송한다.
     */
    @PostMapping("/rooms/{roomId}/read")
    public ResponseEntity<Map<String, Object>> markAsRead(@PathVariable int roomId, Principal principal) {
        Integer latestMessageId = chatService.markRoomAsRead(roomId, currentEmployeeId(principal));
        Map<String, Object> readStatus = Map.of(
                "eventType", "READ_STATUS",
                "roomId", roomId,
                "lastReadMessageId", latestMessageId == null ? 0 : latestMessageId);
        messagingTemplate.convertAndSend("/topic/room/" + roomId, (Object) readStatus);
        return ResponseEntity.ok(readStatus);
    }

    /** 그룹방 이름만 변경한다. 개인방 여부와 이름 유효성은 Service가 검증한다. */
    @PostMapping("/rooms/{roomId}/name")
    public ChatRoomDTO renameRoom(@PathVariable int roomId, @RequestBody ChatRoomDTO request, Principal principal) {
        return chatService.renameGroupRoom(roomId, currentEmployeeId(principal), request.getRoomName());
    }

    /** 기존 방은 그대로 두고 기존 참여자와 초대 대상자로 새 그룹방을 만든다. */
    @PostMapping("/rooms/{roomId}/invite")
    public ChatRoomDTO invite(@PathVariable int roomId, @RequestBody ChatRoomDTO request, Principal principal) {
        return chatService.inviteToNewGroupRoom(roomId, currentEmployeeId(principal), request.getEmployeeIds());
    }

    /** multipart 파일을 저장하고, 생성된 FILE 메시지를 방 구독자에게 즉시 방송한다. */
    @PostMapping("/rooms/{roomId}/attachments")
    public ChatMessageDTO uploadAttachment(@PathVariable int roomId, @RequestParam("file") MultipartFile file, Principal principal)
            throws IOException {
        ChatMessageDTO message = chatService.saveFileMessage(roomId, currentEmployeeId(principal), file);
        messagingTemplate.convertAndSend("/topic/room/" + roomId, message);
        return message;
    }

    /**
     * 첨부파일의 DB 메타데이터로 실제 저장 경로를 찾는다.
     * 파일이 없으면 404를 반환하고, 존재하면 다운로드 전용 Content-Disposition 헤더를 붙인다.
     */
    @GetMapping("/attachments/{attachId}")
    public ResponseEntity<Resource> downloadAttachment(@PathVariable int attachId, Principal principal) throws IOException {
        ChatAttachmentDTO attachment = chatService.getAttachment(attachId, currentEmployeeId(principal));
        Path path = chatService.getUploadPath(attachment.getFilePath());
        if (!Files.isRegularFile(path)) {
            return ResponseEntity.notFound().build();
        }
        String contentType = URLConnection.guessContentTypeFromName(attachment.getFileName());
        MediaType mediaType = contentType == null ? MediaType.APPLICATION_OCTET_STREAM : MediaType.parseMediaType(contentType);
        return ResponseEntity.ok().contentType(mediaType)
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(attachment.getFileName()).build().toString())
                .body(new FileSystemResource(path));
    }

    // Principal 안의 CustomUserDetails에서 DB 식별자인 EMPLOYEE_ID만 꺼내는 공통 처리다.
    private int currentEmployeeId(Principal principal) {
        return currentUser(principal).getEmployeeDTO().getEmployeeId();
    }

    // Spring Security 인증 객체의 타입을 확인해 비로그인/잘못된 요청을 차단한다.
    private CustomUserDetails currentUser(Principal principal) {
        if (!(principal instanceof Authentication authentication)
                || !(authentication.getPrincipal() instanceof CustomUserDetails user)) {
            throw new IllegalStateException("로그인 정보가 없습니다.");
        }
        return user;
    }
}
