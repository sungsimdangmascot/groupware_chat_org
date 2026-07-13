package com.groupware.service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import com.groupware.dto.ChatAttachmentDTO;
import com.groupware.dto.ChatMessageDTO;
import com.groupware.dto.ChatRoomDTO;
import com.groupware.dto.ChatRoomMemberDTO;
import com.groupware.dto.EmployeeDTO;
import com.groupware.mapper.ChatMapper;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class ChatService {

    // 실제 파일명 충돌을 줄이기 위해 저장 파일명 앞에 붙이는 시각 형식이다.
    private static final DateTimeFormatter FILE_TIME = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");

    // ChatMapper는 CHAT_ROOM, CHAT_ROOM_MEMBER, CHAT_MESSAGE, CHAT_ATTACHMENT SQL 실행을 맡는다.
    private final ChatMapper chatMapper;

    // application.properties에서 바꿀 수 있는 실제 파일 저장 폴더다.
    @Value("${groupware.chat.upload-dir:uploads/chat}")
    private String uploadDir;

    /** 방 목록을 조회한 후 각 방의 참여자 목록까지 채워 화면이 제목을 만들 수 있게 한다. */
    public List<ChatRoomDTO> getRooms(int employeeId) {
        List<ChatRoomDTO> rooms = chatMapper.findRoomsByEmployeeId(employeeId);
        rooms.forEach(this::fillMembers);
        return rooms;
    }

    /** 요청자가 그 방의 참여자인지 확인한 뒤 방 상세와 참여자를 반환한다. */
    public ChatRoomDTO getRoom(int roomId, int employeeId) {
        requireMember(roomId, employeeId);
        ChatRoomDTO room = chatMapper.findRoomById(roomId);
        if (room == null) {
            throw new IllegalArgumentException("존재하지 않는 채팅방입니다.");
        }
        fillMembers(room);
        return room;
    }

    /** 대화 상대 선택용 재직 중 직원 목록이다. 정지 계정은 SQL에서 제외된다. */
    public List<EmployeeDTO> getActiveEmployees() {
        return chatMapper.findActiveEmployees();
    }

    /** 메시지는 참여자만 읽을 수 있고, SQL은 각 메시지의 미열람 인원도 함께 계산한다. */
    public List<ChatMessageDTO> getMessages(int roomId, int employeeId) {
        requireMember(roomId, employeeId);
        return chatMapper.findMessagesByRoomId(roomId);
    }

    /**
     * 새 대화 생성 흐름이다.
     * 요청자 본인을 항상 포함하고, 2명이면 DM으로 만든다. 이미 존재하는 정확히 2명짜리 DM은 새로 만들지 않고 재사용한다.
     * 3명 이상은 GROUP으로 만들며 참여자 행을 모두 저장해야 하므로 하나의 트랜잭션으로 묶는다.
     */
    @Transactional
    public ChatRoomDTO createRoom(int employeeId, Collection<Integer> requestedEmployeeIds) {
        Set<Integer> memberIds = new LinkedHashSet<>();
        memberIds.add(employeeId);
        if (requestedEmployeeIds != null) {
            memberIds.addAll(requestedEmployeeIds);
        }

        if (memberIds.size() < 2) {
            throw new IllegalArgumentException("대화 상대를 한 명 이상 선택해주세요.");
        }

        List<EmployeeDTO> members = validateActiveMembers(memberIds);
        if (memberIds.size() == 2) {
            int targetEmployeeId = memberIds.stream().filter(id -> id != employeeId).findFirst().orElseThrow();
            Integer existingRoomId = chatMapper.findDirectRoomId(employeeId, targetEmployeeId);
            if (existingRoomId != null) {
                return getRoom(existingRoomId, employeeId);
            }
        }

        ChatRoomDTO room = new ChatRoomDTO();
        room.setRoomType(memberIds.size() == 2 ? "DM" : "GROUP");
        if ("GROUP".equals(room.getRoomType())) {
            room.setRoomName(makeGroupRoomName(members, employeeId));
        }
        chatMapper.insertRoom(room);

        for (Integer memberId : memberIds) {
            ChatRoomMemberDTO member = new ChatRoomMemberDTO();
            member.setRoomId(room.getRoomId());
            member.setEmployeeId(memberId);
            chatMapper.insertRoomMember(member);
        }
        return getRoom(room.getRoomId(), employeeId);
    }

    /**
     * 초대는 원본 방의 참여자를 변경하지 않는다.
     * 원본 참여자 + 새 대상자로 새 GROUP 방과 SYSTEM 안내 메시지를 만드는 트랜잭션이다.
     */
    @Transactional
    public ChatRoomDTO inviteToNewGroupRoom(int sourceRoomId, int employeeId, Collection<Integer> inviteeIds) {
        requireMember(sourceRoomId, employeeId);
        ChatRoomDTO sourceRoom = getRoom(sourceRoomId, employeeId);
        Set<Integer> memberIds = sourceRoom.getMembers().stream().map(EmployeeDTO::getEmployeeId)
                .collect(Collectors.toCollection(LinkedHashSet::new));
        if (inviteeIds != null) {
            memberIds.addAll(inviteeIds);
        }
        if (memberIds.size() == sourceRoom.getMembers().size()) {
            throw new IllegalArgumentException("초대할 사원을 한 명 이상 선택해주세요.");
        }

        List<EmployeeDTO> members = validateActiveMembers(memberIds);
        ChatRoomDTO room = new ChatRoomDTO();
        room.setRoomType("GROUP");
        room.setRoomName(makeGroupRoomName(members, employeeId));
        chatMapper.insertRoom(room);
        for (Integer memberId : memberIds) {
            ChatRoomMemberDTO member = new ChatRoomMemberDTO();
            member.setRoomId(room.getRoomId());
            member.setEmployeeId(memberId);
            chatMapper.insertRoomMember(member);
        }

        String invitedNames = members.stream().filter(member -> !sourceRoom.getMembers().stream()
                .map(EmployeeDTO::getEmployeeId).toList().contains(member.getEmployeeId())).map(EmployeeDTO::getEmployeeName)
                .collect(Collectors.joining(", "));
        ChatMessageDTO systemMessage = new ChatMessageDTO();
        systemMessage.setRoomId(room.getRoomId());
        systemMessage.setMessageType("SYSTEM");
        systemMessage.setContent(invitedNames + "님이 초대되어 대화방이 개설되었습니다.");
        chatMapper.insertMessage(systemMessage);
        return getRoom(room.getRoomId(), employeeId);
    }

    /** 텍스트 길이와 참여 권한을 확인한 뒤 CHAT_MESSAGE에 TEXT 행을 저장한다. */
    @Transactional
    public ChatMessageDTO saveTextMessage(int roomId, int employeeId, String content) {
        requireMember(roomId, employeeId);
        String trimmed = content == null ? "" : content.trim();
        if (trimmed.isEmpty() || trimmed.length() > 1000) {
            throw new IllegalArgumentException("메시지는 1자 이상 1000자 이하로 입력해주세요.");
        }
        ChatMessageDTO message = new ChatMessageDTO();
        message.setRoomId(roomId);
        message.setSenderId(employeeId);
        message.setMessageType("TEXT");
        message.setContent(trimmed);
        chatMapper.insertMessage(message);
        return chatMapper.findMessagesByRoomId(roomId).stream()
                .filter(item -> item.getMessageId() == message.getMessageId()).findFirst().orElseThrow();
    }

    /**
     * 파일 본문은 서버 파일 시스템에, 메타데이터는 CHAT_ATTACHMENT에 저장한다.
     * FILE 타입의 CHAT_MESSAGE를 먼저 만든 뒤 생성된 MESSAGE_ID를 첨부파일 FK로 사용한다.
     */
    @Transactional
    public ChatMessageDTO saveFileMessage(int roomId, int employeeId, MultipartFile file) throws IOException {
        requireMember(roomId, employeeId);
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("업로드할 파일을 선택해주세요.");
        }

        String originalName = Path.of(file.getOriginalFilename() == null ? "file" : file.getOriginalFilename())
                .getFileName().toString();
        String storedName = FILE_TIME.format(LocalDateTime.now()) + "_" + UUID.randomUUID() + "_" + originalName;
        Path directory = Path.of(uploadDir).toAbsolutePath().normalize();
        Files.createDirectories(directory);
        Files.copy(file.getInputStream(), directory.resolve(storedName), StandardCopyOption.REPLACE_EXISTING);

        ChatMessageDTO message = new ChatMessageDTO();
        message.setRoomId(roomId);
        message.setSenderId(employeeId);
        message.setMessageType("FILE");
        chatMapper.insertMessage(message);

        ChatAttachmentDTO attachment = new ChatAttachmentDTO();
        attachment.setMessageId(message.getMessageId());
        attachment.setFileName(originalName);
        attachment.setFilePath(storedName);
        attachment.setFileSize(file.getSize());
        chatMapper.insertAttachment(attachment);

        return chatMapper.findMessagesByRoomId(roomId).stream()
                .filter(item -> item.getMessageId() == message.getMessageId()).findFirst().orElseThrow();
    }

    /**
     * 방의 마지막 메시지 ID를 사용자의 LAST_READ_MESSAGE_ID에 기록한다.
     * 이후 목록/메시지 조회 SQL이 이 값을 기준으로 미읽음 수를 계산한다.
     */
    @Transactional
    public Integer markRoomAsRead(int roomId, int employeeId) {
        requireMember(roomId, employeeId);
        Integer latestMessageId = chatMapper.findLatestMessageId(roomId);
        if (latestMessageId != null) {
            chatMapper.updateLastReadMessageId(roomId, employeeId, latestMessageId);
        }
        return latestMessageId;
    }

    /** 그룹방만 이름을 저장할 수 있으며, 개인방은 상대방 이름으로 제목을 만들기 때문에 변경을 막는다. */
    @Transactional
    public ChatRoomDTO renameGroupRoom(int roomId, int employeeId, String roomName) {
        ChatRoomDTO room = getRoom(roomId, employeeId);
        if (!"GROUP".equals(room.getRoomType())) {
            throw new IllegalArgumentException("그룹 채팅방만 이름을 변경할 수 있습니다.");
        }
        String trimmed = roomName == null ? "" : roomName.trim();
        if (trimmed.isEmpty() || trimmed.length() > 100) {
            throw new IllegalArgumentException("대화방 이름은 1자 이상 100자 이하로 입력해주세요.");
        }
        chatMapper.updateRoomName(roomId, trimmed);
        return getRoom(roomId, employeeId);
    }

    /** 파일을 내려 주기 전에 그 파일이 속한 방의 참여자인지 확인한다. */
    public ChatAttachmentDTO getAttachment(int attachId, int employeeId) {
        ChatAttachmentDTO attachment = chatMapper.findAttachmentById(attachId);
        if (attachment == null) {
            throw new IllegalArgumentException("존재하지 않는 첨부파일입니다.");
        }
        requireMember(attachment.getRoomId(), employeeId);
        return attachment;
    }

    /**
     * DB에 저장된 파일명으로 절대 경로를 만들되, normalize 후 업로드 루트 밖으로 벗어나는 경로 조작을 막는다.
     */
    public Path getUploadPath(String storedName) {
        Path directory = Path.of(uploadDir).toAbsolutePath().normalize();
        Path path = directory.resolve(storedName).normalize();
        if (!path.startsWith(directory)) {
            throw new IllegalArgumentException("잘못된 파일 경로입니다.");
        }
        return path;
    }

    // 모든 방 단위 기능의 공통 권한 검사다. 0이면 방 참여자가 아니므로 접근을 중단한다.
    private void requireMember(int roomId, int employeeId) {
        if (chatMapper.isRoomMember(roomId, employeeId) == 0) {
            throw new IllegalArgumentException("채팅방 참여자만 접근할 수 있습니다.");
        }
    }

    // ChatRoomDTO에 참여자를 채워 개인방 상대 이름/그룹 인원 수를 만들 수 있게 한다.
    private void fillMembers(ChatRoomDTO room) {
        room.setMembers(chatMapper.findRoomMembers(room.getRoomId()));
    }

    // 요청받은 모든 사원이 실제로 ACTIVE 상태인지 확인한다. 하나라도 없으면 방 생성 전체를 취소한다.
    private List<EmployeeDTO> validateActiveMembers(Set<Integer> memberIds) {
        List<EmployeeDTO> activeMembers = chatMapper.findActiveEmployees();
        List<EmployeeDTO> selectedMembers = activeMembers.stream().filter(member -> memberIds.contains(member.getEmployeeId()))
                .toList();
        if (selectedMembers.size() != memberIds.size()) {
            throw new IllegalArgumentException("정상 상태의 직원만 대화에 추가할 수 있습니다.");
        }
        return selectedMembers;
    }

    // 그룹방의 기본 이름은 생성자를 제외한 앞 두 명의 이름과 추가 인원 수로 만든다.
    private String makeGroupRoomName(List<EmployeeDTO> members, int creatorId) {
        List<String> names = members.stream().filter(member -> member.getEmployeeId() != creatorId)
                .map(EmployeeDTO::getEmployeeName).collect(Collectors.toCollection(ArrayList::new));
        String firstNames = names.stream().limit(2).collect(Collectors.joining(", "));
        int additionalCount = Math.max(names.size() - 2, 0);
        return additionalCount == 0 ? firstNames : firstNames + " 외 " + additionalCount + "명 그룹";
    }
}
